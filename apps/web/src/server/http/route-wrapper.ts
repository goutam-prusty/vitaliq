import 'server-only';
import { z } from 'zod';
import type { AppDatabase, DatabaseOrTransaction } from '../db/client';
import { db as defaultDb } from '../db';
import {
  resolveAuthContext,
  type AuthContext,
  type AuthenticatedUser,
  type AuthenticatedSession,
  type AuthenticatedWorkspace,
} from '../auth/workspace-guard';
import { resolveRequestId, REQUEST_ID_HEADER } from './request-id';
import { parseJsonBody, parseQueryParams, parsePathParams } from './parse';
import { toProblemResponse } from './errors';
import { withIdempotency, IDEMPOTENCY_KEY_HEADER } from './idempotency';
import { logger } from '../core/logger';

export interface RouteHandlerContext<TBody = unknown, TQuery = unknown, TParams = unknown> {
  workspaceId: string;
  user: AuthenticatedUser;
  session: AuthenticatedSession;
  workspace: AuthenticatedWorkspace;
  body: TBody;
  query: TQuery;
  params: TParams;
  requestId: string;
  request: Request;
  tx?: DatabaseOrTransaction;
}

export interface RouteServiceResult<TData = unknown> {
  status?: number;
  data?: TData;
  headers?: Record<string, string>;
}

export interface RouteDefinition<
  TBodySchema extends z.ZodTypeAny = z.ZodTypeAny,
  TQuerySchema extends z.ZodTypeAny = z.ZodTypeAny,
  TParamsSchema extends z.ZodTypeAny = z.ZodTypeAny,
  TData = unknown,
> {
  bodySchema?: TBodySchema;
  querySchema?: TQuerySchema;
  paramsSchema?: TParamsSchema;
  idempotent?: boolean;
  dbInstance?: AppDatabase;
  handler: (
    ctx: RouteHandlerContext<z.infer<TBodySchema>, z.infer<TQuerySchema>, z.infer<TParamsSchema>>,
  ) => Promise<RouteServiceResult<TData> | Response>;
}

/**
 * Creates an HTTP Route Handler wrapping the complete Vitaliq API request lifecycle.
 * Enforces:
 * 1. Request ID assignment & propagation
 * 2. Server-side auth & workspace resolution (rejects client-supplied workspaceId)
 * 3. Zod validation of body, query, and path parameters
 * 4. Transactional non-sync idempotency when configured
 * 5. Structured logging with redaction
 * 6. Central RFC 9457 Problem Details error mapping
 */
export function createRoute<
  TBodySchema extends z.ZodTypeAny = z.ZodTypeAny,
  TQuerySchema extends z.ZodTypeAny = z.ZodTypeAny,
  TParamsSchema extends z.ZodTypeAny = z.ZodTypeAny,
  TData = unknown,
>(
  definition: RouteDefinition<TBodySchema, TQuerySchema, TParamsSchema, TData>,
): (
  request: Request,
  routeContext?: {
    params?:
      | Promise<Record<string, string | string[] | undefined>>
      | Record<string, string | string[] | undefined>;
  },
) => Promise<Response> {
  return async (
    request: Request,
    routeContext?: {
      params?:
        | Promise<Record<string, string | string[] | undefined>>
        | Record<string, string | string[] | undefined>;
    },
  ): Promise<Response> => {
    const startTime = Date.now();
    const requestId = resolveRequestId(request);
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const dbInstance = definition.dbInstance ?? defaultDb;

    let authContext: AuthContext | null = null;

    try {
      // 1. Resolve Server-Side Auth and Workspace Context
      authContext = await resolveAuthContext(request, dbInstance);
      const workspaceId = authContext.workspace.id;

      // 2. Parse and Validate Path Parameters (await if promise, e.g. Next.js 15 App Router)
      let rawParams: Record<string, string | string[] | undefined> | undefined;
      if (routeContext?.params) {
        rawParams =
          typeof (routeContext.params as Promise<unknown>).then === 'function'
            ? await (routeContext.params as Promise<Record<string, string | string[] | undefined>>)
            : (routeContext.params as Record<string, string | string[] | undefined>);
      }

      const params = (
        definition.paramsSchema
          ? parsePathParams(rawParams, definition.paramsSchema)
          : (rawParams as unknown)
      ) as z.infer<TParamsSchema>;

      // 3. Parse and Validate Query Parameters
      const query = (
        definition.querySchema ? parseQueryParams(request, definition.querySchema) : ({} as unknown)
      ) as z.infer<TQuerySchema>;

      // 4. Parse and Validate Request Body (for state-changing methods)
      let body: z.infer<TBodySchema> = undefined as unknown as z.infer<TBodySchema>;
      if (definition.bodySchema && method !== 'GET' && method !== 'HEAD') {
        body = (await parseJsonBody(request, definition.bodySchema)) as z.infer<TBodySchema>;
      }

      // 5. Execute Handler (with optional non-sync idempotency coordination)
      let response: Response;

      if (definition.idempotent && method === 'POST') {
        const idempotencyKey =
          request.headers.get(IDEMPOTENCY_KEY_HEADER) || request.headers.get('Idempotency-Key');

        const idempotencyResult = await withIdempotency({
          dbInstance,
          workspaceId,
          key: idempotencyKey,
          method,
          path,
          body,
          action: async (tx) => {
            const result = await definition.handler({
              workspaceId,
              user: authContext!.user,
              session: authContext!.session,
              workspace: authContext!.workspace,
              body,
              query,
              params,
              requestId,
              request,
              tx,
            });

            if (result instanceof Response) {
              const resStatus = result.status;
              const resBody = result.headers.get('content-type')?.includes('application/json')
                ? await result.json()
                : null;
              return { status: resStatus, body: resBody };
            }

            return {
              status: result.status ?? (result.data !== undefined ? 200 : 204),
              body: result.data,
            };
          },
        });

        const isNoBodyStatus =
          idempotencyResult.status === 204 ||
          idempotencyResult.status === 205 ||
          idempotencyResult.status === 304;

        const resHeaders = new Headers({
          [REQUEST_ID_HEADER]: requestId,
          'Cache-Control': 'no-store',
        });

        if (idempotencyResult.cached) {
          resHeaders.set('X-Idempotent-Replay', 'true');
        }

        if (isNoBodyStatus || idempotencyResult.body === undefined) {
          response = new Response(null, {
            status: idempotencyResult.status,
            headers: resHeaders,
          });
        } else {
          resHeaders.set('Content-Type', 'application/json; charset=utf-8');
          response = new Response(JSON.stringify(idempotencyResult.body), {
            status: idempotencyResult.status,
            headers: resHeaders,
          });
        }
      } else {
        const result = await definition.handler({
          workspaceId,
          user: authContext.user,
          session: authContext.session,
          workspace: authContext.workspace,
          body,
          query,
          params,
          requestId,
          request,
        });

        if (result instanceof Response) {
          result.headers.set(REQUEST_ID_HEADER, requestId);
          if (!result.headers.has('Cache-Control')) {
            result.headers.set('Cache-Control', 'no-store');
          }
          response = result;
        } else {
          const status = result.status ?? (result.data !== undefined ? 200 : 204);
          const isNoBodyStatus = status === 204 || status === 205 || status === 304;
          const resHeaders = new Headers({
            [REQUEST_ID_HEADER]: requestId,
            'Cache-Control': 'no-store',
            ...(result.headers || {}),
          });

          if (!isNoBodyStatus && result.data !== undefined) {
            resHeaders.set('Content-Type', 'application/json; charset=utf-8');
            response = new Response(JSON.stringify(result.data), {
              status,
              headers: resHeaders,
            });
          } else {
            response = new Response(null, { status, headers: resHeaders });
          }
        }
      }

      // 6. Log successful execution
      const durationMs = Date.now() - startTime;
      logger.info('HTTP request completed', {
        requestId,
        workspaceId,
        userId: authContext.user.id,
        method,
        path,
        status: response.status,
        durationMs,
      });

      return response;
    } catch (error) {
      const durationMs = Date.now() - startTime;
      const problemRes = toProblemResponse(error, {
        instance: path,
        requestId,
      });

      logger.warn('HTTP request failed with problem response', {
        requestId,
        workspaceId: authContext?.workspace.id,
        userId: authContext?.user.id,
        method,
        path,
        status: problemRes.status,
        durationMs,
        errorType: error instanceof Error ? error.constructor.name : 'UnknownError',
      });

      return problemRes;
    }
  };
}
