import { z } from 'zod';
import { createRoute } from '@/server/http';
import { uuidv7Schema, sleepSessionCreateRequestSchema } from '@vitaliq/contracts';
import {
  getSleepSessionById,
  putSleepSession,
  deleteSleepSession,
} from '@/server/modules/activity/sleep.service';
import { db } from '@/server/db';

const idParamSchema = z.object({
  id: uuidv7Schema,
});

export const GET = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    const data = await getSleepSessionById(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 200, data };
  },
});

export const PUT = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: sleepSessionCreateRequestSchema,
  handler: async (ctx) => {
    const result = await putSleepSession(ctx.tx ?? db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: result.status, data: result.data };
  },
});

export const DELETE = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    await deleteSleepSession(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 204 };
  },
});
