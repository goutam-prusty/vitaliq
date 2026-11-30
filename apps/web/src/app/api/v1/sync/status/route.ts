import { createRoute } from '@/server/http';
import { db } from '@/server/db';
import { getSyncStatus } from '@/server/modules/sync/sync.service';

export const GET = createRoute({
  handler: async (ctx) => {
    const result = await getSyncStatus(ctx.tx ?? db, ctx.workspaceId);
    return { status: 200, data: result };
  },
});
