import { createRoute } from '@/server/http';
import { sleepSessionListQuerySchema } from '@vitaliq/contracts';
import { listSleepSessions } from '@/server/modules/activity/sleep.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: sleepSessionListQuerySchema,
  handler: async (ctx) => {
    const result = await listSleepSessions(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data: result };
  },
});
