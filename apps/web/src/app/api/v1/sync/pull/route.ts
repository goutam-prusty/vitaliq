import { createRoute } from '@/server/http';
import { db } from '@/server/db';
import { syncPullQuerySchema } from '@vitaliq/contracts';
import { getSyncPull } from '@/server/modules/sync/sync.service';

export const GET = createRoute({
  querySchema: syncPullQuerySchema,
  handler: async (ctx) => {
    const result = await getSyncPull(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: result.status, data: result.data };
  },
});
