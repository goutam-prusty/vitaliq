import { createRoute } from '@/server/http';
import { getMetricCatalogue } from '@/server/modules/metrics/metrics.service';
import { db } from '@/server/db';

export const GET = createRoute({
  handler: async (ctx) => {
    const catalogue = await getMetricCatalogue(ctx.tx ?? db);
    return { status: 200, data: catalogue };
  },
});
