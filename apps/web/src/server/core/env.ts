import 'server-only';
import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    APP_BASE_URL: z.string().url().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL must not be empty').optional(),
    DATABASE_URL_UNPOOLED: z.string().min(1, 'DATABASE_URL_UNPOOLED must not be empty').optional(),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters')
      .default('development_vitaliq_better_auth_secret_min_32_chars'),
    BETTER_AUTH_URL: z.string().url().optional(),
    ALLOW_SIGNUP: z.enum(['true', 'false']).default('false'),
  })
  .superRefine((data, ctx) => {
    const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';
    if (
      data.NODE_ENV === 'production' &&
      !isBuildPhase &&
      (!data.BETTER_AUTH_SECRET ||
        data.BETTER_AUTH_SECRET === 'development_vitaliq_better_auth_secret_min_32_chars')
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'BETTER_AUTH_SECRET is required and must not use the development placeholder in production.',
        path: ['BETTER_AUTH_SECRET'],
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(rawEnv: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const errorDetails = result.error.issues
      .map((e) => `  - ${e.path.join('.')}: ${e.message}`)
      .join('\n');
    throw new Error(
      `[CRITICAL] Server environment variable validation failed:\n${errorDetails}\nCheck your .env or environment configuration.`,
    );
  }
  return result.data;
}

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = validateEnv(process.env);
  }
  return cachedEnv;
}
