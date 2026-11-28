import { describe, it, expect } from 'vitest';
import { problemDetailsSchema } from './errors.ts';
import validationErrorFixture from '../../fixtures/errors/problem-details-validation-error.json';
import conflictFixture from '../../fixtures/errors/problem-details-conflict.json';

describe('RFC 9457 Problem Details Contracts', () => {
  it('parses valid validation error problem details fixture', () => {
    const result = problemDetailsSchema.safeParse(validationErrorFixture);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe(422);
      expect(result.data.errors).toHaveLength(1);
      expect(result.data.errors?.[0]?.path).toBe('systolic_mmhg');
    }
  });

  it('parses valid conflict problem details fixture with current representation', () => {
    const result = problemDetailsSchema.safeParse(conflictFixture);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.status).toBe(409);
      expect(result.data.current).toBeDefined();
      expect(result.data.current?.version).toBe(2);
    }
  });

  it('accepts relative URI and URN for type member', () => {
    const relativeType = {
      type: '/problems/validation-error',
      title: 'Validation failed',
      status: 422,
    };
    expect(problemDetailsSchema.safeParse(relativeType).success).toBe(true);

    const urnType = {
      type: 'urn:vitaliq:problem:not-found',
      title: 'Not Found',
      status: 404,
    };
    expect(problemDetailsSchema.safeParse(urnType).success).toBe(true);
  });

  it('rejects missing required RFC 9457 members', () => {
    expect(problemDetailsSchema.safeParse({ title: 'Error', status: 500 }).success).toBe(false);
    expect(problemDetailsSchema.safeParse({ type: '/err', status: 500 }).success).toBe(false);
    expect(problemDetailsSchema.safeParse({ type: '/err', title: 'Error' }).success).toBe(false);
  });
});
