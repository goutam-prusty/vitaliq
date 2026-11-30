import { createRoute } from '@/server/http';
import { db } from '@/server/db';
import { syncSourceStateRequestSchema } from '@vitaliq/contracts';
import { updateSourceSyncState } from '@/server/modules/sync/sync.service';

export const POST = createRoute({
  bodySchema: syncSourceStateRequestSchema,
  handler: async (ctx) => {
    const result = await updateSourceSyncState(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 200, data: result };
  },
});
