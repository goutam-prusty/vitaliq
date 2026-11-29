import { z } from 'zod';
import { createRoute } from '@/server/http';
import { uuidv7Schema, exerciseSessionCreateRequestSchema } from '@vitaliq/contracts';
import {
  getExerciseSessionById,
  putExerciseSession,
  deleteExerciseSession,
} from '@/server/modules/activity/exercise.service';
import { db } from '@/server/db';

const idParamSchema = z.object({
  id: uuidv7Schema,
});

export const GET = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    const data = await getExerciseSessionById(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 200, data };
  },
});

export const PUT = createRoute({
  paramsSchema: idParamSchema,
  bodySchema: exerciseSessionCreateRequestSchema,
  handler: async (ctx) => {
    const result = await putExerciseSession(ctx.tx ?? db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: result.status, data: result.data };
  },
});

export const DELETE = createRoute({
  paramsSchema: idParamSchema,
  handler: async (ctx) => {
    await deleteExerciseSession(ctx.tx ?? db, ctx.workspaceId, ctx.params.id);
    return { status: 204 };
  },
});
