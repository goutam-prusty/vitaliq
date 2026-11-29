import { createRoute } from '@/server/http';
import { bloodPressureListQuerySchema } from '@vitaliq/contracts';
import { listBloodPressureReadings } from '@/server/modules/blood-pressure/blood-pressure.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: bloodPressureListQuerySchema,
  handler: async (ctx) => {
    const data = await listBloodPressureReadings(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});
