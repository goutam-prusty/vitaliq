import { describe, it, expect } from 'vitest';
import {
  paginationQuerySchema,
  pageEnvelopeSchema,
  createPaginatedResponseSchema,
} from './pagination.ts';
import { z } from 'zod';
import validPagination from '../../fixtures/pagination/valid-pagination.json';
import invalidPagination from '../../fixtures/pagination/invalid-pagination.json';

describe('Pagination Contracts', () => {
  describe('paginationQuerySchema', () => {
    it('parses valid pagination query fixture', () => {
      const result = paginationQuerySchema.safeParse(validPagination.query);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(100);
        expect(result.data.cursor).toBe('0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0050');
      }
    });

    it('applies default limit of 50 when omitted', () => {
      const result = paginationQuerySchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.limit).toBe(50);
        expect(result.data.cursor).toBeUndefined();
      }
    });

    it('rejects limit exceeding maximum 200', () => {
      const result = paginationQuerySchema.safeParse(invalidPagination.query_exceeds_max);
      expect(result.success).toBe(false);
    });

    it('accepts boundary limits 1 and 200', () => {
      const minResult = paginationQuerySchema.safeParse({ limit: 1 });
      expect(minResult.success).toBe(true);
      if (minResult.success) {
        expect(minResult.data.limit).toBe(1);
      }

      const maxResult = paginationQuerySchema.safeParse({ limit: 200 });
      expect(maxResult.success).toBe(true);
      if (maxResult.success) {
        expect(maxResult.data.limit).toBe(200);
      }
    });

    it('rejects limit less than 1', () => {
      const result = paginationQuerySchema.safeParse(invalidPagination.query_zero_limit);
      expect(result.success).toBe(false);
    });
  });

  describe('pageEnvelopeSchema and createPaginatedResponseSchema', () => {
    const itemSchema = z.object({
      id: z.string(),
      value: z.string(),
    });
    const paginatedSchema = createPaginatedResponseSchema(itemSchema);

    it('parses valid collection response fixture', () => {
      const result = paginatedSchema.safeParse(validPagination.response);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.data).toHaveLength(1);
        expect(result.data.page.has_more).toBe(true);
        expect(result.data.page.next_cursor).toBe('0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0100');
      }
    });

    it('accepts null next_cursor when has_more is false', () => {
      const payload = {
        data: [{ id: '1', value: 'a' }],
        page: {
          next_cursor: null,
          has_more: false,
        },
      };
      const result = paginatedSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });
  });
});
