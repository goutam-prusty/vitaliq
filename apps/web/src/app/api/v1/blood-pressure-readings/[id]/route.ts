import { z } from 'zod';
import { createRoute } from '@/server/http';
import {
  uuidv7Schema,
  bloodPressureCreateRequestSchema,
  bloodPressureUpdateRequestSchema,
} from '@vitaliq/contracts';
import {
  getBloodPressureReadingById,
  putBloodPressureReading,
  patchBloodPressureReading,
  deleteBloodPressureReading,
} from '@/server/modules/blood-pressure/blood-pressure.service';
import { db } from '@/server/db';

const idParamSchema = z.object({
  id: uuidv7Schema,
});

export const GET = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    const data = await getBloodPressureReadingById(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 200, data };
  },
});

export const PUT = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: bloodPressureCreateRequestSchema,
  handler: async (ctx) => {
    const result = await putBloodPressureReading(db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: result.status, data: result.data };
  },
});

export const PATCH = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: bloodPressureUpdateRequestSchema,
  handler: async (ctx) => {
    const data = await patchBloodPressureReading(db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: 200, data };
  },
});

export const DELETE = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    await deleteBloodPressureReading(db, ctx.workspaceId, ctx.params.id);
    return { status: 204 };
  },
});
