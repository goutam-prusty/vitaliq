import { createRoute } from '@/server/http';
import { observationBatchRequestSchema } from '@vitaliq/contracts';
import { batchCreateObservations } from '@/server/modules/observations/observations.service';
import { db } from '@/server/db';

export const POST = createRoute({
  bodySchema: observationBatchRequestSchema,
  handler: async (ctx) => {
    const result = await batchCreateObservations(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 200, data: result };
  },
});
