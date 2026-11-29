import 'server-only';
import { z } from 'zod';
import type { ProblemDetailsErrorItem } from '@vitaliq/contracts';
import { BadRequestError, ValidationError } from './errors';

/**
 * Transforms Zod issues into RFC 9457 structured field errors.
 */
export function formatZodIssues(issues: z.ZodIssue[]): ProblemDetailsErrorItem[] {
  return issues.map((issue) => {
    const path = issue.path.join('.') || 'root';
    return {
      path,
      code: issue.code,
      message: issue.message,
    };
  });
}

/**
 * Parses and validates a JSON request body using the provided Zod schema.
 * Rejects malformed JSON with BadRequestError (400) and schema violations with ValidationError (422).
 */
export async function parseJsonBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let rawBody: unknown;

  try {
    const text = await request.text();
    if (!text || text.trim() === '') {
      rawBody = {};
    } else {
      rawBody = JSON.parse(text);
    }
  } catch {
    throw new BadRequestError('Request body contains invalid or malformed JSON.');
  }

  const result = schema.safeParse(rawBody);
  if (!result.success) {
    const fieldErrors = formatZodIssues(result.error.issues);
    throw new ValidationError('Validation failed for request body.', fieldErrors);
  }

  return result.data;
}

/**
 * Parses and validates URL query search parameters against a Zod schema.
 */
export function parseQueryParams<T>(requestOrUrl: Request | URL | string, schema: z.ZodType<T>): T {
  let url: URL;
  if (typeof requestOrUrl === 'string') {
    url = new URL(requestOrUrl, 'http://localhost');
  } else if (requestOrUrl instanceof Request) {
    url = new URL(requestOrUrl.url);
  } else {
    url = requestOrUrl;
  }

  const queryObj: Record<string, unknown> = {};
  for (const [key, value] of url.searchParams.entries()) {
    queryObj[key] = value;
  }

  const result = schema.safeParse(queryObj);
  if (!result.success) {
    const fieldErrors = formatZodIssues(result.error.issues);
    throw new ValidationError('Validation failed for query parameters.', fieldErrors);
  }

  return result.data;
}

/**
 * Validates path parameters against a Zod schema.
 */
export function parsePathParams<T>(
  params: Record<string, string | string[] | undefined> | undefined,
  schema: z.ZodType<T>,
): T {
  const result = schema.safeParse(params ?? {});
  if (!result.success) {
    const fieldErrors = formatZodIssues(result.error.issues);
    throw new ValidationError('Validation failed for route path parameters.', fieldErrors);
  }

  return result.data;
}
