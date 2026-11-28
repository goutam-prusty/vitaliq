import { describe, it, expect } from 'vitest';
import { GET } from './route';

describe('GET /api/v1/health', () => {
  it('returns HTTP 200 with status "ok"', async () => {
    const response = await GET();
    expect(response.status).toBe(200);

    const body = await response.json();
    expect(body).toEqual({ status: 'ok' });
    expect(Object.keys(body)).toEqual(['status']);
  });

  it('sets Cache-Control no-store header', async () => {
    const response = await GET();
    expect(response.headers.get('Cache-Control')).toContain('no-store');
  });

  it('reveals no infrastructure, database or environment details', async () => {
    const response = await GET();
    const body = await response.json();
    expect(body).not.toHaveProperty('env');
    expect(body).not.toHaveProperty('database');
    expect(body).not.toHaveProperty('version');
    expect(body).not.toHaveProperty('uptime');
    expect(body).not.toHaveProperty('memory');
  });
});
