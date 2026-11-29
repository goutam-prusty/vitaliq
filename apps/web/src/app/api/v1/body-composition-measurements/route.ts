import { createRoute } from '@/server/http';
import { bodyCompositionListQuerySchema } from '@vitaliq/contracts';
import { listBodyCompositionMeasurements } from '@/server/modules/body-composition/body-composition.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: bodyCompositionListQuerySchema,
  handler: async (ctx) => {
    const result = await listBodyCompositionMeasurements(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data: result };
  },
});
