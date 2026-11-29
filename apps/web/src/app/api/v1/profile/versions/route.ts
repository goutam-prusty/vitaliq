import { createRoute } from '@/server/http';
import { paginationQuerySchema, profileVersionCreateRequestSchema } from '@vitaliq/contracts';
import {
  listProfileVersions,
  createProfileVersion,
} from '@/server/modules/profile/profile.service';
import { db } from '@/server/db';

export const GET = createRoute({
  querySchema: paginationQuerySchema,
  handler: async (ctx) => {
    const data = await listProfileVersions(ctx.tx ?? db, ctx.workspaceId, ctx.query);
    return { status: 200, data };
  },
});

export const POST = createRoute({
  bodySchema: profileVersionCreateRequestSchema,
  idempotent: true,
  handler: async (ctx) => {
    const data = ctx.tx
      ? await createProfileVersion(ctx.tx, ctx.workspaceId, ctx.body)
      : await db.transaction(async (tx) => createProfileVersion(tx, ctx.workspaceId, ctx.body));
    return { status: 201, data };
  },
});
