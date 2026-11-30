import { createRoute } from '@/server/http';
import { db } from '@/server/db';
import { syncRegisterRequestSchema } from '@vitaliq/contracts';
import { registerSyncClient } from '@/server/modules/sync/sync.service';

export const POST = createRoute({
  bodySchema: syncRegisterRequestSchema,
  handler: async (ctx) => {
    const result = await registerSyncClient(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 200, data: result };
  },
});
