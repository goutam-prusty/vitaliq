import { createRoute } from '@/server/http';
import { glucoseListQuerySchema } from '@vitaliq/contracts';
import { listGlucoseReadings } from '@/server/modules/glucose/glucose.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: glucoseListQuerySchema,
  handler: async (ctx) => {
    const data = await listGlucoseReadings(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});
