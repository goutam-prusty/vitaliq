import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { z } from 'zod';
import { resolveRequestId, REQUEST_ID_HEADER } from './request-id';
import {
  toProblemResponse,
  BadRequestError,
  ValidationError,
  ConflictError,
  IdempotencyMismatchError,
  RateLimitedError,
  UpgradeRequiredError,
  PayloadTooLargeError,
  InternalServerError,
} from './errors';
import { parseJsonBody, parseQueryParams, parsePathParams, formatZodIssues } from './parse';
import { encodeCursor, decodeCursor, buildPaginatedResponse } from './pagination';
import { logger, setLogSink, resetLogSink, type StructuredLogEntry } from '../core/logger';

describe('HTTP Foundations Unit Tests', () => {
  describe('Request ID Helper', () => {
    it('generates a valid UUID when no request ID header is present', () => {
      const req = new Request('http://localhost:3000/api/v1/test');
      const id = resolveRequestId(req);
      expect(id).toBeDefined();
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThanOrEqual(16);
    });

    it('accepts a valid client-supplied request ID within length bounds', () => {
      const validCustomId = 'client-req-01JXYZ-123456';
      const req = new Request('http://localhost:3000/api/v1/test', {
        headers: { [REQUEST_ID_HEADER]: validCustomId },
      });
      const id = resolveRequestId(req);
      expect(id).toBe(validCustomId);
    });

    it('rejects an empty or whitespace-only client request ID and generates a new one', () => {
      const req = new Request('http://localhost:3000/api/v1/test', {
        headers: { [REQUEST_ID_HEADER]: '   ' },
      });
      const id = resolveRequestId(req);
      expect(id).not.toBe('   ');
      expect(id.length).toBeGreaterThan(10);
    });

    it('rejects client request ID containing dangerous characters and generates a safe one', () => {
      const unsafeId = '<script>alert(1)</script>';
      const req = new Request('http://localhost:3000/api/v1/test', {
        headers: { [REQUEST_ID_HEADER]: unsafeId },
      });
      const id = resolveRequestId(req);
      expect(id).not.toBe(unsafeId);
      expect(id).toMatch(/^[a-zA-Z0-9_-]+$/);
    });

    it('rejects client request ID exceeding 128 characters', () => {
      const longId = 'a'.repeat(200);
      const req = new Request('http://localhost:3000/api/v1/test', {
        headers: { [REQUEST_ID_HEADER]: longId },
      });
      const id = resolveRequestId(req);
      expect(id).not.toBe(longId);
      expect(id.length).toBeLessThanOrEqual(128);
    });
  });

  describe('RFC 9457 Problem Details Mapper', () => {
    it('maps BadRequestError to HTTP 400 problem response', async () => {
      const error = new BadRequestError('Malformed JSON payload.');
      const res = toProblemResponse(error, { instance: '/api/v1/readings', requestId: 'req-1' });

      expect(res.status).toBe(400);
      expect(res.headers.get('Content-Type')).toContain('application/problem+json');
      expect(res.headers.get('X-Request-Id')).toBe('req-1');

      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/bad-request');
      expect(body.title).toBe('Bad Request');
      expect(body.status).toBe(400);
      expect(body.detail).toBe('Malformed JSON payload.');
      expect(body.instance).toBe('/api/v1/readings');
      expect(body.request_id).toBe('req-1');
    });

    it('maps ValidationError to HTTP 422 with structured field errors', async () => {
      const fieldErrors = [
        { path: 'systolic_mmhg', code: 'too_small', message: 'Systolic must be >= 70' },
      ];
      const error = new ValidationError('Validation failed.', fieldErrors);
      const res = toProblemResponse(error, { instance: '/api/v1/bp' });

      expect(res.status).toBe(422);
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/validation-error');
      expect(body.errors).toEqual(fieldErrors);
    });

    it('maps IdempotencyMismatchError to HTTP 422', async () => {
      const error = new IdempotencyMismatchError();
      const res = toProblemResponse(error);
      expect(res.status).toBe(422);
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/idempotency-mismatch');
      expect(body.title).toBe('Idempotency Mismatch');
    });

    it('maps ConflictError to HTTP 409 and includes current representation', async () => {
      const current = { version: 2, systolic_mmhg: 130 };
      const error = new ConflictError('Version mismatch.', current);
      const res = toProblemResponse(error);
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/conflict');
      expect(body.current).toEqual(current);
    });

    it('maps RateLimitedError to HTTP 429 and preserves Retry-After header', async () => {
      const error = new RateLimitedError(45, 'Too many attempts.');
      const res = toProblemResponse(error);
      expect(res.status).toBe(429);
      expect(res.headers.get('Retry-After')).toBe('45');
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/rate-limited');
    });

    it('sanitizes unexpected internal exceptions and never exposes stack traces or SQL details', async () => {
      const internalError = new Error(
        'FATAL: connection to server at 10.0.0.1 failed, password=secret',
      );
      const res = toProblemResponse(internalError, {
        instance: '/api/v1/test',
        requestId: 'req-int',
      });

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.type).toBe('https://health.goutamprusty.com/problems/internal');
      expect(body.detail).toBe('An unexpected internal error occurred.');
      expect(body.detail).not.toContain('secret');
      expect(body.detail).not.toContain('FATAL');
      expect(body.stack).toBeUndefined();
    });
  });

  describe('Zod Request Parsing', () => {
    const testWriteSchema = z
      .object({
        name: z.string().min(1),
        count: z.number().int().min(0),
        notes: z.string().nullable().optional(),
      })
      .strict();

    it('parses valid JSON body matching schema', async () => {
      const req = new Request('http://localhost:3000/api/v1/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Valid Item', count: 5, notes: null }),
      });

      const parsed = await parseJsonBody(req, testWriteSchema);
      expect(parsed).toEqual({ name: 'Valid Item', count: 5, notes: null });
    });

    it('rejects malformed non-JSON body with BadRequestError (400)', async () => {
      const req = new Request('http://localhost:3000/api/v1/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{ malformed json: not valid',
      });

      await expect(parseJsonBody(req, testWriteSchema)).rejects.toThrow(BadRequestError);
    });

    it('rejects unknown fields on strict write schemas with ValidationError (422)', async () => {
      const req = new Request('http://localhost:3000/api/v1/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Item', count: 1, hackerField: 'injected' }),
      });

      try {
        await parseJsonBody(req, testWriteSchema);
        expect.unreachable('Should have thrown ValidationError');
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        const validationErr = err as ValidationError;
        expect(validationErr.errors).toBeDefined();
        expect(validationErr.errors![0]!.code).toBe('unrecognized_keys');
      }
    });

    it('parses and validates query parameters', () => {
      const querySchema = z.object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        context: z.enum(['fasting', 'after_meal']).optional(),
      });

      const parsed = parseQueryParams(
        'http://localhost:3000/api/v1/readings?limit=25&context=fasting',
        querySchema,
      );
      expect(parsed).toEqual({ limit: 25, context: 'fasting' });
    });

    it('rejects invalid query parameters with ValidationError (422)', () => {
      const querySchema = z.object({
        limit: z.coerce.number().int().min(1).max(200),
      });

      expect(() =>
        parseQueryParams('http://localhost:3000/api/v1/readings?limit=999', querySchema),
      ).toThrow(ValidationError);
    });
  });

  describe('Keyset Cursor Pagination Helper', () => {
    it('encodes and decodes opaque cursor correctly', () => {
      const sortKey = '2026-11-29T08:00:00.000Z';
      const id = '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001';

      const cursor = encodeCursor(sortKey, id);
      expect(typeof cursor).toBe('string');
      expect(cursor).not.toContain(sortKey); // Opaque base64url

      const decoded = decodeCursor(cursor);
      expect(decoded.sortKey).toBe(sortKey);
      expect(decoded.id).toBe(id);
    });

    it('throws BadRequestError on malformed or corrupted cursor', () => {
      expect(() => decodeCursor('not_valid_base64_json!@#$')).toThrow(BadRequestError);
      expect(() => decodeCursor('')).toThrow(BadRequestError);
    });

    it('builds paginated response envelope when has_more is true', () => {
      const items = [
        { id: '1', date: '2026-11-29T10:00:00Z', val: 100 },
        { id: '2', date: '2026-11-29T09:00:00Z', val: 90 },
        { id: '3', date: '2026-11-29T08:00:00Z', val: 80 },
      ];

      // Limit 2 requested, queried 3 to check hasMore
      const paginated = buildPaginatedResponse({
        rows: items,
        limit: 2,
        getSortKey: (it) => it.date,
        getId: (it) => it.id,
      });

      expect(paginated.data).toHaveLength(2);
      expect(paginated.data[0]!.id).toBe('1');
      expect(paginated.data[1]!.id).toBe('2');
      expect(paginated.page.has_more).toBe(true);
      expect(paginated.page.next_cursor).not.toBeNull();

      const decodedNext = decodeCursor(paginated.page.next_cursor!);
      expect(decodedNext.id).toBe('2');
      expect(decodedNext.sortKey).toBe('2026-11-29T09:00:00Z');
    });

    it('builds paginated response envelope when has_more is false', () => {
      const items = [{ id: '1', date: '2026-11-29T10:00:00Z', val: 100 }];

      const paginated = buildPaginatedResponse({
        rows: items,
        limit: 2,
        getSortKey: (it) => it.date,
        getId: (it) => it.id,
      });

      expect(paginated.data).toHaveLength(1);
      expect(paginated.page.has_more).toBe(false);
      expect(paginated.page.next_cursor).toBeNull();
    });
  });

  describe('Structured Logger with Redaction', () => {
    let capturedLogs: StructuredLogEntry[] = [];

    beforeEach(() => {
      capturedLogs = [];
      setLogSink((entry) => {
        capturedLogs.push(entry);
      });
    });

    afterEach(() => {
      resetLogSink();
    });

    it('emits allow-listed metadata fields correctly', () => {
      logger.info('Test log message', {
        requestId: 'req-123',
        workspaceId: 'ws-456',
        userId: 'usr-789',
        method: 'POST',
        path: '/api/v1/readings',
        status: 201,
        durationMs: 42,
      });

      expect(capturedLogs).toHaveLength(1);
      const entry = capturedLogs[0]!;
      expect(entry.message).toBe('Test log message');
      expect(entry.requestId).toBe('req-123');
      expect(entry.workspaceId).toBe('ws-456');
      expect(entry.userId).toBe('usr-789');
      expect(entry.method).toBe('POST');
      expect(entry.status).toBe(201);
      expect(entry.durationMs).toBe(42);
    });

    it('redacts sensitive payload fields and never logs bodies or health values', () => {
      logger.info('Potentially sensitive event', {
        requestId: 'req-safe',
        password: 'SuperSecretPassword!',
        body: { systolic: 120, diastolic: 80 },
        payload: { token: 'secret-token' },
        authorization: 'Bearer secret-jwt',
        cookie: 'session=secret-cookie',
        systolic_mmhg: 120,
        glucose_mg_dl: 95,
        database_url: 'postgres://user:pass@localhost/db',
      });

      expect(capturedLogs).toHaveLength(1);
      const entry = capturedLogs[0]!;
      const json = JSON.stringify(entry);

      expect(json).not.toContain('SuperSecretPassword');
      expect(json).not.toContain('120');
      expect(json).not.toContain('secret-token');
      expect(json).not.toContain('secret-jwt');
      expect(json).not.toContain('secret-cookie');
      expect(json).not.toContain('postgres://');
    });
  });
});
