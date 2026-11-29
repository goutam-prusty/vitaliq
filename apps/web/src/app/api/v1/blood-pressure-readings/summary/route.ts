import { createRoute } from '@/server/http';
import { bloodPressureSummaryQuerySchema } from '@vitaliq/contracts';
import { getBloodPressureSummary } from '@/server/modules/blood-pressure/blood-pressure.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: bloodPressureSummaryQuerySchema,
  handler: async (ctx) => {
    const data = await getBloodPressureSummary(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});
