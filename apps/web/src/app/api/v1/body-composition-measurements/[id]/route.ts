import { z } from 'zod';
import { createRoute } from '@/server/http';
import { uuidv7Schema, bodyCompositionCreateRequestSchema } from '@vitaliq/contracts';
import {
  getBodyCompositionMeasurementById,
  putBodyCompositionMeasurement,
  deleteBodyCompositionMeasurement,
} from '@/server/modules/body-composition/body-composition.service';
import { db } from '@/server/db';

const idParamSchema = z.object({
  id: uuidv7Schema,
});

export const GET = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    const data = await getBodyCompositionMeasurementById(
      ctx.tx ?? db,
      ctx.workspaceId,
      ctx.params.id,
    );
    return { status: 200, data };
  },
});

export const PUT = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: bodyCompositionCreateRequestSchema,
  handler: async (ctx) => {
    const result = await putBodyCompositionMeasurement(
      ctx.tx ?? db,
      ctx.workspaceId,
      ctx.params.id,
      ctx.body,
    );
    return { status: result.status, data: result.data };
  },
});

export const DELETE = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    await deleteBodyCompositionMeasurement(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 204 };
  },
});
