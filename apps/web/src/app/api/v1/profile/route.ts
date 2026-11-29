import { createRoute } from '@/server/http';
import { profileUpdateRequestSchema } from '@vitaliq/contracts';
import {
  getProfileWithLatestVersion,
  updateProfilePreferences,
} from '@/server/modules/profile/profile.service';
import { db } from '@/server/db';

export const GET = createRoute({
  handler: async (ctx) => {
    const data = await getProfileWithLatestVersion(ctx.tx ?? db, ctx.workspaceId);
    return { status: 200, data };
  },
});

export const PATCH = createRoute({
  bodySchema: profileUpdateRequestSchema,
  handler: async (ctx) => {
    const data = await updateProfilePreferences(ctx.tx ?? db, ctx.workspaceId, ctx.body);
    return { status: 200, data };
  },
});
