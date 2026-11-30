import { createRoute } from '@/server/http';
import { db } from '@/server/db';
import { syncPushRequestSchema } from '@vitaliq/contracts';
import { processSyncPush } from '@/server/modules/sync/sync.service';

export const POST = createRoute({
  bodySchema: syncPushRequestSchema,
  handler: async (ctx) => {
    const result = await processSyncPush(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 200, data: result };
  },
});
