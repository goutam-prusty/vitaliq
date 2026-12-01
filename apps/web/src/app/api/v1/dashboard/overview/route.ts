import { createRoute } from '@/server/http';
import { dashboardOverviewQuerySchema } from '@vitaliq/contracts';
import { getDashboardOverview } from '@/server/modules/dashboard/dashboard.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: dashboardOverviewQuerySchema,
  handler: async (ctx) => {
    const data = await getDashboardOverview(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});
