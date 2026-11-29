import 'server-only';
import crypto from 'node:crypto';

export const REQUEST_ID_HEADER = 'x-request-id';
const MAX_REQUEST_ID_LENGTH = 128;
const SAFE_REQUEST_ID_REGEX = /^[a-zA-Z0-9_\-.:]+$/;

/**
 * Validates an incoming request ID or generates a secure random UUIDv7/hex identifier.
 * Client-supplied IDs are only accepted if non-empty, <= 128 chars, and match safe characters.
 */
export function resolveRequestId(request: Request | Headers): string {
  const headers = request instanceof Headers ? request : request.headers;
  const rawId = headers.get(REQUEST_ID_HEADER) || headers.get('X-Request-Id');

  if (rawId) {
    const trimmed = rawId.trim();
    if (
      trimmed.length > 0 &&
      trimmed.length <= MAX_REQUEST_ID_LENGTH &&
      SAFE_REQUEST_ID_REGEX.test(trimmed)
    ) {
      return trimmed;
    }
  }

  // Generate a safe unique request ID (UUIDv4)
  return crypto.randomUUID();
}
