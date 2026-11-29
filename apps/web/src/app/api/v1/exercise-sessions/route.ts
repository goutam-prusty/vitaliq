import { createRoute } from '@/server/http';
import { exerciseSessionListQuerySchema } from '@vitaliq/contracts';
import { listExerciseSessions } from '@/server/modules/activity/exercise.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: exerciseSessionListQuerySchema,
  handler: async (ctx) => {
    const result = await listExerciseSessions(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data: result };
  },
});
