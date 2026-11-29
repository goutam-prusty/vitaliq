import { createRoute } from '@/server/http';
import { paginationQuerySchema, deviceCreateRequestSchema } from '@vitaliq/contracts';
import { listDevices, createDevice } from '@/server/modules/devices/devices.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: paginationQuerySchema,
  handler: async (ctx) => {
    const data = await listDevices(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});

export const POST = createRoute({
  bodySchema: deviceCreateRequestSchema,
  idempotent: true,
  handler: async (ctx) => {
    const data = await createDevice(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 201, data };
  },
});
