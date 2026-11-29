import { z } from 'zod';
import { createRoute } from '@/server/http';
import { deviceUpdateRequestSchema } from '@vitaliq/contracts';
import { updateDevice } from '@/server/modules/devices/devices.service';
import { db } from '@/server/db';

const deviceParamsSchema = z.object({
  id: z.string().uuid(),
});

export const PATCH = createRoute({
  paramsSchema: deviceParamsSchema,
  bodySchema: deviceUpdateRequestSchema,
  handler: async (ctx) => {
    const data = await updateDevice(ctx.tx ?? db, ctx.workspaceId, ctx.params.id, ctx.body);
    return { status: 200, data };
  },
});
