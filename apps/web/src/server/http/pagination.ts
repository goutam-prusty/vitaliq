import 'server-only';
import { sql, and, or, lt, gt, eq, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { PageEnvelope } from '@vitaliq/contracts';
import { BadRequestError } from './errors';

export interface DecodedCursor {
  sortKey: string;
  id: string;
}

/**
 * Base64url encode an opaque cursor containing (sortKey, id).
 */
export function encodeCursor(sortKey: string | number | Date, id: string): string {
  const normalizedKey = sortKey instanceof Date ? sortKey.toISOString() : String(sortKey);
  const payload = JSON.stringify({ s: normalizedKey, id });
  return Buffer.from(payload, 'utf8')
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/**
 * Decode and validate an opaque base64url cursor.
 * Throws BadRequestError (400) if cursor is invalid or malformed.
 */
export function decodeCursor(cursor: string): DecodedCursor {
  try {
    let base64 = cursor.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const decodedStr = Buffer.from(base64, 'base64').toString('utf8');
    const parsed = JSON.parse(decodedStr);

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.s !== 'string' ||
      typeof parsed.id !== 'string' ||
      parsed.s.trim() === '' ||
      parsed.id.trim() === ''
    ) {
      throw new Error('Invalid cursor shape');
    }

    return {
      sortKey: parsed.s,
      id: parsed.id,
    };
  } catch {
    throw new BadRequestError('Invalid or malformed pagination cursor.');
  }
}

/**
 * Builds a deterministic keyset SQL condition for Drizzle ORM queries.
 * Default direction: 'desc' (newest first).
 * Condition: (sortColumn < cursorKey) OR (sortColumn = cursorKey AND idColumn < cursorId)
 */
export function buildKeysetCondition(params: {
  cursor: DecodedCursor;
  sortColumn: AnyPgColumn;
  idColumn: AnyPgColumn;
  direction?: 'desc' | 'asc';
}): SQL {
  const { cursor, sortColumn, idColumn, direction = 'desc' } = params;

  if (direction === 'desc') {
    return or(
      lt(sortColumn, cursor.sortKey),
      and(eq(sortColumn, cursor.sortKey), lt(idColumn, cursor.id)),
    )!;
  }

  return or(
    gt(sortColumn, cursor.sortKey),
    and(eq(sortColumn, cursor.sortKey), gt(idColumn, cursor.id)),
  )!;
}

export interface PaginatedResult<T> {
  data: T[];
  page: PageEnvelope;
}

/**
 * Builds a standardized paginated response envelope from a fetched rows array.
 * Assumes caller queried `limit + 1` rows to test for has_more.
 */
export function buildPaginatedResponse<T>(params: {
  rows: T[];
  limit: number;
  getSortKey: (item: T) => string | number | Date;
  getId: (item: T) => string;
}): PaginatedResult<T> {
  const { rows, limit, getSortKey, getId } = params;
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;

  let nextCursor: string | null = null;
  if (hasMore && data.length > 0) {
    const lastItem = data[data.length - 1]!;
    nextCursor = encodeCursor(getSortKey(lastItem), getId(lastItem));
  }

  return {
    data,
    page: {
      next_cursor: nextCursor,
      has_more: hasMore,
    },
  };
}
