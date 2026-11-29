import 'server-only';
import { eq, and } from 'drizzle-orm';
import { db as defaultDb } from '../db';
import type { AppDatabase } from '../db/client';
import { users, workspaceMembers, workspaces } from '../db/schema';
import { verifyAndroidAccessToken, isAndroidTokenActive } from './android-token';
import { auth } from './index';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
}

export interface AuthenticatedSession {
  id: string;
  expiresAt: Date;
  token: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  type: 'cookie' | 'better_auth_bearer' | 'android_bearer';
}

export interface AuthenticatedWorkspace {
  id: string;
  name: string;
  role: 'owner';
}

export interface AuthContext {
  user: AuthenticatedUser;
  session: AuthenticatedSession;
  workspace: AuthenticatedWorkspace;
}

export class AuthenticationError extends Error {
  readonly status = 401;
  readonly type = 'https://health.goutamprusty.com/problems/unauthenticated';
  readonly title = 'Unauthenticated';

  constructor(message = 'Authentication required. Valid session or bearer token missing.') {
    super(message);
    this.name = 'AuthenticationError';
  }

  toResponse(instancePath = '/api/v1'): Response {
    return new Response(
      JSON.stringify({
        type: this.type,
        title: this.title,
        status: this.status,
        detail: this.message,
        instance: instancePath,
      }),
      {
        status: this.status,
        headers: {
          'Content-Type': 'application/problem+json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }
}

export class ForbiddenError extends Error {
  readonly status = 403;
  readonly type = 'https://health.goutamprusty.com/problems/forbidden';
  readonly title = 'Forbidden';

  constructor(message = 'User has no active workspace membership.') {
    super(message);
    this.name = 'ForbiddenError';
  }

  toResponse(instancePath = '/api/v1'): Response {
    return new Response(
      JSON.stringify({
        type: this.type,
        title: this.title,
        status: this.status,
        detail: this.message,
        instance: instancePath,
      }),
      {
        status: this.status,
        headers: {
          'Content-Type': 'application/problem+json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }
}

export class NotFoundError extends Error {
  readonly status = 404;
  readonly type = 'https://health.goutamprusty.com/problems/not-found';
  readonly title = 'Not Found';

  constructor(message = 'The requested resource was not found.') {
    super(message);
    this.name = 'NotFoundError';
  }

  toResponse(instancePath = '/api/v1'): Response {
    return new Response(
      JSON.stringify({
        type: this.type,
        title: this.title,
        status: this.status,
        detail: this.message,
        instance: instancePath,
      }),
      {
        status: this.status,
        headers: {
          'Content-Type': 'application/problem+json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      },
    );
  }
}

/**
 * Resolves session → user → workspace → membership from request context.
 * Strictly verifies server-side context; never accepts workspace_id from client.
 */
export async function resolveAuthContext(
  requestOrHeaders: Request | Headers,
  dbInstance: AppDatabase = defaultDb,
  authInstance: { api: { getSession: (opts: { headers: Headers }) => Promise<any> } } = auth,
): Promise<AuthContext> {
  const headers = requestOrHeaders instanceof Headers ? requestOrHeaders : requestOrHeaders.headers;

  const authHeader = headers.get('authorization') || headers.get('Authorization');

  // 1. Check for Android Bearer token
  if (authHeader && authHeader.slice(0, 7).toLowerCase() === 'bearer ') {
    const token = authHeader.slice(7).trim();
    const androidPayload = verifyAndroidAccessToken(token);

    if (androidPayload) {
      // Check server-side revocation: verify family is still active
      const isActive = await isAndroidTokenActive(androidPayload.familyId, dbInstance);
      if (!isActive) {
        throw new AuthenticationError('Android bearer token has been revoked or expired.');
      }

      // Load user
      const userRow = await dbInstance
        .select()
        .from(users)
        .where(eq(users.id, androidPayload.sub))
        .limit(1);

      if (!userRow[0]) {
        throw new AuthenticationError('Authenticated user no longer exists.');
      }

      // Load workspace membership
      const membership = await dbInstance
        .select({
          workspaceId: workspaces.id,
          workspaceName: workspaces.name,
          role: workspaceMembers.role,
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
        .where(
          and(
            eq(workspaceMembers.userId, userRow[0].id),
            eq(workspaces.id, androidPayload.workspaceId),
          ),
        )
        .limit(1);

      if (!membership[0]) {
        throw new ForbiddenError('User has no active membership in the target workspace.');
      }

      return {
        user: {
          id: userRow[0].id,
          name: userRow[0].name,
          email: userRow[0].email,
          emailVerified: userRow[0].emailVerified,
          image: userRow[0].image,
        },
        session: {
          id: androidPayload.familyId,
          expiresAt: new Date(androidPayload.exp * 1000),
          token: '[REDACTED]',
          type: 'android_bearer',
        },
        workspace: {
          id: membership[0].workspaceId,
          name: membership[0].workspaceName,
          role: membership[0].role as 'owner',
        },
      };
    }
  }

  // 2. Check Better Auth session (via Cookie or Better Auth Bearer session token)
  let baSession = null;
  try {
    baSession = await authInstance.api.getSession({
      headers,
    });
  } catch {
    baSession = null;
  }

  if (!baSession?.user || !baSession?.session) {
    throw new AuthenticationError();
  }

  // 3. Resolve Workspace Membership for Better Auth user
  const membership = await dbInstance
    .select({
      workspaceId: workspaces.id,
      workspaceName: workspaces.name,
      role: workspaceMembers.role,
    })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
    .where(eq(workspaceMembers.userId, baSession.user.id))
    .limit(1);

  if (!membership[0]) {
    throw new ForbiddenError('User has no active workspace membership.');
  }

  const isBearerHeader = Boolean(authHeader && authHeader.slice(0, 7).toLowerCase() === 'bearer ');

  return {
    user: {
      id: baSession.user.id,
      name: baSession.user.name,
      email: baSession.user.email,
      emailVerified: baSession.user.emailVerified,
      image: baSession.user.image,
    },
    session: {
      id: baSession.session.id,
      expiresAt: new Date(baSession.session.expiresAt),
      token: '[REDACTED]',
      ipAddress: baSession.session.ipAddress,
      userAgent: baSession.session.userAgent,
      type: isBearerHeader ? 'better_auth_bearer' : 'cookie',
    },
    workspace: {
      id: membership[0].workspaceId,
      name: membership[0].workspaceName,
      role: membership[0].role as 'owner',
    },
  };
}

/**
 * Cross-workspace resource access isolation assertion.
 * Per SECURITY_AND_PRIVACY §2, §4 & API_SPECIFICATION §4:
 * When a resource exists in another workspace, return 404 Not Found (NEVER 403 or disclosure).
 */
export function assertResourceInWorkspace(
  resourceWorkspaceId: string,
  authWorkspaceId: string,
): void {
  if (resourceWorkspaceId !== authWorkspaceId) {
    throw new NotFoundError('The requested resource was not found.');
  }
}
