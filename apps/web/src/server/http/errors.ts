import 'server-only';
import type { ProblemDetails, ProblemDetailsErrorItem } from '@vitaliq/contracts';
import { AuthenticationError, ForbiddenError, NotFoundError } from '../auth/workspace-guard';

export { AuthenticationError, ForbiddenError, NotFoundError };

export const PROBLEM_BASE_URI = 'https://health.goutamprusty.com/problems';

/**
 * Base HTTP problem detail exception conforming to RFC 9457.
 */
export abstract class HttpProblemError extends Error {
  abstract readonly status: number;
  abstract readonly type: string;
  abstract readonly title: string;

  constructor(
    message: string,
    public readonly errors?: ProblemDetailsErrorItem[],
    public readonly current?: Record<string, unknown>,
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class BadRequestError extends HttpProblemError {
  readonly status = 400;
  readonly type = `${PROBLEM_BASE_URI}/bad-request`;
  readonly title = 'Bad Request';

  constructor(message = 'The request could not be parsed or is malformed.') {
    super(message);
  }
}

export class ValidationError extends HttpProblemError {
  readonly status = 422;
  readonly type = `${PROBLEM_BASE_URI}/validation-error`;
  readonly title = 'Validation failed';

  constructor(message = 'One or more fields are invalid.', errors?: ProblemDetailsErrorItem[]) {
    super(message, errors);
  }
}

export class IdempotencyMismatchError extends HttpProblemError {
  readonly status = 422;
  readonly type = `${PROBLEM_BASE_URI}/idempotency-mismatch`;
  readonly title = 'Idempotency Mismatch';

  constructor(
    message = 'The provided Idempotency-Key has already been used with a different request payload.',
  ) {
    super(message);
  }
}

export class ConflictError extends HttpProblemError {
  readonly status = 409;
  readonly type = `${PROBLEM_BASE_URI}/conflict`;
  readonly title = 'Conflict';

  constructor(
    message = 'The resource version submitted does not match the current server version.',
    current?: Record<string, unknown>,
  ) {
    super(message, undefined, current);
  }
}

export class PayloadTooLargeError extends HttpProblemError {
  readonly status = 413;
  readonly type = `${PROBLEM_BASE_URI}/payload-too-large`;
  readonly title = 'Payload Too Large';

  constructor(message = 'Request payload exceeds maximum allowed size.') {
    super(message);
  }
}

export class UpgradeRequiredError extends HttpProblemError {
  readonly status = 426;
  readonly type = `${PROBLEM_BASE_URI}/upgrade-required`;
  readonly title = 'Upgrade Required';

  constructor(message = 'Client version is below the minimum supported version.') {
    super(message);
  }
}

export class RateLimitedError extends HttpProblemError {
  readonly status = 429;
  readonly type = `${PROBLEM_BASE_URI}/rate-limited`;
  readonly title = 'Too Many Requests';

  constructor(retryAfter = 60, message = 'Rate limit exceeded. Please try again later.') {
    super(message, undefined, undefined, retryAfter);
  }
}

export class InternalServerError extends HttpProblemError {
  readonly status = 500;
  readonly type = `${PROBLEM_BASE_URI}/internal`;
  readonly title = 'Internal Server Error';

  constructor(message = 'An unexpected error occurred while processing the request.') {
    super(message);
  }
}

export interface ProblemResponseOptions {
  instance?: string;
  requestId?: string;
}

/**
 * Maps any error or exception to an RFC 9457 Problem Details Response.
 * Sanitizes internal errors and never exposes stack traces, SQL errors, or sensitive values.
 */
export function toProblemResponse(error: unknown, options: ProblemResponseOptions = {}): Response {
  const { instance = '/api/v1', requestId } = options;
  const headers = new Headers({
    'Content-Type': 'application/problem+json; charset=utf-8',
    'Cache-Control': 'no-store',
  });

  if (requestId) {
    headers.set('X-Request-Id', requestId);
  }

  // 1. Handled HttpProblemError instances
  if (error instanceof HttpProblemError) {
    if (error.retryAfter) {
      headers.set('Retry-After', String(error.retryAfter));
    }

    const body: ProblemDetails = {
      type: error.type,
      title: error.title,
      status: error.status,
      detail: error.message,
      instance,
      request_id: requestId,
      errors: error.errors,
      current: error.current,
    };

    return new Response(JSON.stringify(body), {
      status: error.status,
      headers,
    });
  }

  // 2. T-004 AuthenticationError
  if (error instanceof AuthenticationError) {
    const body: ProblemDetails = {
      type: error.type,
      title: error.title,
      status: error.status,
      detail: error.message,
      instance,
      request_id: requestId,
    };
    return new Response(JSON.stringify(body), {
      status: error.status,
      headers,
    });
  }

  // 3. T-004 ForbiddenError
  if (error instanceof ForbiddenError) {
    const body: ProblemDetails = {
      type: error.type,
      title: error.title,
      status: error.status,
      detail: error.message,
      instance,
      request_id: requestId,
    };
    return new Response(JSON.stringify(body), {
      status: error.status,
      headers,
    });
  }

  // 4. T-004 NotFoundError
  if (error instanceof NotFoundError) {
    const body: ProblemDetails = {
      type: error.type,
      title: error.title,
      status: error.status,
      detail: error.message,
      instance,
      request_id: requestId,
    };
    return new Response(JSON.stringify(body), {
      status: error.status,
      headers,
    });
  }

  // 5. Unhandled / generic exceptions: map to sanitized 500 Internal Server Error
  const body: ProblemDetails = {
    type: `${PROBLEM_BASE_URI}/internal`,
    title: 'Internal Server Error',
    status: 500,
    detail: 'An unexpected internal error occurred.',
    instance,
    request_id: requestId,
  };

  return new Response(JSON.stringify(body), {
    status: 500,
    headers,
  });
}
