import { resolveAuthContext, AuthenticationError, ForbiddenError } from '@/server/auth';

export async function GET(req: Request) {
  try {
    const authContext = await resolveAuthContext(req);

    return Response.json({
      status: 'authenticated',
      user: {
        id: authContext.user.id,
        email: authContext.user.email,
        name: authContext.user.name,
      },
      workspace: {
        id: authContext.workspace.id,
        name: authContext.workspace.name,
        role: authContext.workspace.role,
      },
      session: {
        id: authContext.session.id,
        type: authContext.session.type,
      },
    });
  } catch (err: unknown) {
    if (err instanceof AuthenticationError || err instanceof ForbiddenError) {
      return err.toResponse('/api/v1/protected-test');
    }
    return new Response(
      JSON.stringify({
        type: 'https://health.goutamprusty.com/problems/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'An unexpected authentication error occurred.',
        instance: '/api/v1/protected-test',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/problem+json; charset=utf-8' },
      },
    );
  }
}
