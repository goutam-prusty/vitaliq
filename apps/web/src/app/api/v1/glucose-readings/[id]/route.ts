import { z } from 'zod';
import { createRoute } from '@/server/http';
import {
  uuidv7Schema,
  glucoseCreateRequestSchema,
  glucoseUpdateRequestSchema,
} from '@vitaliq/contracts';
import {
  getGlucoseReadingById,
  putGlucoseReading,
  patchGlucoseReading,
  deleteGlucoseReading,
} from '@/server/modules/glucose/glucose.service';
import { db } from '@/server/db';

const idParamSchema = z.object({
  id: uuidv7Schema,
});

export const GET = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    const data = await getGlucoseReadingById(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 200, data };
  },
});

export const PUT = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: glucoseCreateRequestSchema,
  handler: async (ctx) => {
    const result = await putGlucoseReading(db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: result.status, data: result.data };
  },
});

export const PATCH = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: glucoseUpdateRequestSchema,
  handler: async (ctx) => {
    const data = await patchGlucoseReading(db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: 200, data };
  },
});

export const DELETE = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    await deleteGlucoseReading(db, ctx.workspaceId, ctx.params.id);
    return { status: 204 };
  },
});
