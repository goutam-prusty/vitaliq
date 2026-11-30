import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import { apiClient, ApiClientError, ProblemDetailsError, ApiValidationError } from './api-client';

describe('Typed API Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const testSchema = z.object({
    id: z.string(),
    value: z.number(),
  });

  it('parses valid JSON response against schema successfully', async () => {
    const mockData = { id: 'test-123', value: 42 };
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockData), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Request-Id': 'req-abc-123',
          },
        }),
      ),
    );

    const result = await apiClient.get('/api/v1/test', testSchema);
    expect(result).toEqual(mockData);
  });

  it('handles 204 No Content without error', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(null, {
          status: 204,
          headers: { 'X-Request-Id': 'req-del-456' },
        }),
      ),
    );

    const result = await apiClient.delete('/api/v1/test/123');
    expect(result).toBeUndefined();
  });

  it('throws ApiValidationError when server response fails schema parsing', async () => {
    const invalidData = { id: 'test-123', value: 'not-a-number' };
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(invalidData), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Request-Id': 'req-val-fail',
          },
        }),
      ),
    );

    await expect(apiClient.get('/api/v1/test', testSchema)).rejects.toThrow(ApiValidationError);

    try {
      await apiClient.get('/api/v1/test', testSchema);
    } catch (err) {
      expect(err).toBeInstanceOf(ApiValidationError);
      const valErr = err as ApiValidationError;
      expect(valErr.status).toBe(200);
      expect(valErr.requestId).toBe('req-val-fail');
      expect(valErr.issues.length).toBeGreaterThan(0);
    }
  });

  it('parses RFC 9457 Problem Details into ProblemDetailsError', async () => {
    const problemPayload = {
      type: 'https://health.goutamprusty.com/problems/not-found',
      title: 'Not Found',
      status: 404,
      detail: 'The requested observation was not found.',
      instance: '/api/v1/observations/obs-123',
    };

    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(problemPayload), {
          status: 404,
          headers: {
            'Content-Type': 'application/problem+json; charset=utf-8',
            'X-Request-Id': 'req-prob-404',
          },
        }),
      ),
    );

    try {
      await apiClient.get('/api/v1/observations/obs-123');
      expect.fail('Should have thrown ProblemDetailsError');
    } catch (err) {
      expect(err).toBeInstanceOf(ProblemDetailsError);
      const probErr = err as ProblemDetailsError;
      expect(probErr.status).toBe(404);
      expect(probErr.requestId).toBe('req-prob-404');
      expect(probErr.problem.title).toBe('Not Found');
      expect(probErr.problem.detail).toBe('The requested observation was not found.');
    }
  });

  it('handles unexpected non-JSON HTTP errors as ApiClientError', async () => {
    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response('Gateway Timeout (Bad Gateway HTML)', {
          status: 504,
          headers: {
            'Content-Type': 'text/html',
            'X-Request-Id': 'req-gw-504',
          },
        }),
      ),
    );

    try {
      await apiClient.get('/api/v1/health');
      expect.fail('Should have thrown ApiClientError');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.status).toBe(504);
      expect(apiErr.requestId).toBe('req-gw-504');
      expect(apiErr.message).toContain('Gateway Timeout');
    }
  });

  it('serializes JSON body for POST/PUT requests', async () => {
    const requestBody = { name: 'Blood Pressure Monitor', kind: 'manual' };
    const mockResponse = { id: 'dev-1', ...requestBody };

    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(mockResponse), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    await apiClient.post('/api/v1/devices', requestBody);

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/v1/devices',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Content-Type': 'application/json',
          Accept: 'application/json, application/problem+json',
        }),
        body: JSON.stringify(requestBody),
      }),
    );
  });
});
