import { createRoute } from '@/server/http';
import { observationListQuerySchema } from '@vitaliq/contracts';
import { getObservations } from '@/server/modules/observations/observations.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: observationListQuerySchema,
  handler: async (ctx) => {
    const result = await getObservations(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data: result };
  },
});
