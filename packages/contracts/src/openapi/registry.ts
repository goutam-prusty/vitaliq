import { OpenAPIRegistry, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

extendZodWithOpenApi(z);

import {
  uuidv7Schema,
  smallintSchema,
  utcTimestampSchema,
  tzOffsetMinutesSchema,
  tzIdSchema,
  localDateSchema,
  dataSourceTypeSchema,
  sourceReferenceSchema,
  recordStatusSchema,
} from '../common/primitives.ts';

import { paginationQuerySchema, pageEnvelopeSchema } from '../common/pagination.ts';

import { problemDetailsErrorItemSchema, problemDetailsSchema } from '../common/errors.ts';

import {
  bloodPressureArmSchema,
  bloodPressurePositionSchema,
  bloodPressureCreateRequestSchema,
  bloodPressureResponseSchema,
} from '../domain/bloodPressure.ts';

import {
  glucoseUnitSchema,
  glucoseContextSchema,
  glucoseCreateRequestSchema,
  glucoseResponseSchema,
} from '../domain/glucose.ts';

/**
 * Creates and configures the OpenAPIRegistry with shared components
 * and the documented PUT /api/v1/.../{id} routes.
 */
export function createOpenApiRegistry(): OpenAPIRegistry {
  const registry = new OpenAPIRegistry();

  // Register shared primitive component schemas
  const UUIDv7 = registry.register('UUIDv7', uuidv7Schema);
  registry.register('SmallInt', smallintSchema);
  registry.register('UtcTimestamp', utcTimestampSchema);
  registry.register('TzOffsetMinutes', tzOffsetMinutesSchema);
  registry.register('TzId', tzIdSchema);
  registry.register('LocalDate', localDateSchema);
  registry.register('DataSourceType', dataSourceTypeSchema);
  registry.register('SourceReference', sourceReferenceSchema);
  registry.register('RecordStatus', recordStatusSchema);

  // Register pagination component schemas
  registry.register('PaginationQuery', paginationQuerySchema);
  registry.register('PageEnvelope', pageEnvelopeSchema);

  // Register problem details component schemas
  registry.register('ProblemDetailsErrorItem', problemDetailsErrorItemSchema);
  const ProblemDetails = registry.register('ProblemDetails', problemDetailsSchema);

  // Register blood pressure component schemas
  registry.register('BloodPressureArm', bloodPressureArmSchema);
  registry.register('BloodPressurePosition', bloodPressurePositionSchema);
  const BloodPressureCreateRequest = registry.register(
    'BloodPressureCreateRequest',
    bloodPressureCreateRequestSchema,
  );
  const BloodPressureResponse = registry.register(
    'BloodPressureResponse',
    bloodPressureResponseSchema,
  );

  // Register glucose component schemas
  registry.register('GlucoseUnit', glucoseUnitSchema);
  registry.register('GlucoseContext', glucoseContextSchema);
  const GlucoseCreateRequest = registry.register(
    'GlucoseCreateRequest',
    glucoseCreateRequestSchema,
  );
  const GlucoseResponse = registry.register('GlucoseResponse', glucoseResponseSchema);

  // Path parameter schema for PUT /api/v1/blood-pressure-readings/{id}
  const bpPathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Client-generated UUIDv7 identifier for the blood pressure reading',
      },
    }),
  });

  // Operation 1: PUT /api/v1/blood-pressure-readings/{id} (API_SPECIFICATION.md §6.2)
  registry.registerPath({
    method: 'put',
    path: '/api/v1/blood-pressure-readings/{id}',
    operationId: 'putBloodPressureReading',
    summary: 'Create or update a blood pressure reading by client ID',
    description:
      'Idempotently creates or updates a blood pressure reading with client-supplied UUIDv7 ID. Systolic must exceed diastolic, and local_date must equal (measured_at + tz_offset_minutes)::date. Device is always present and nullable in responses.',
    request: {
      params: bpPathParams,
      body: {
        description: 'Blood pressure reading payload',
        required: true,
        content: {
          'application/json': {
            schema: BloodPressureCreateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Blood pressure reading updated or idempotent replay',
        content: {
          'application/json': {
            schema: BloodPressureResponse,
          },
        },
      },
      201: {
        description: 'Blood pressure reading created',
        content: {
          'application/json': {
            schema: BloodPressureResponse,
          },
        },
      },
      409: {
        description: 'Optimistic concurrency version conflict (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed or local_date consistency mismatch (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Path parameter schema for PUT /api/v1/glucose-readings/{id}
  const glucosePathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Client-generated UUIDv7 identifier for the glucose reading',
      },
    }),
  });

  // Operation 2: PUT /api/v1/glucose-readings/{id} (API_SPECIFICATION.md §6.3)
  registry.registerPath({
    method: 'put',
    path: '/api/v1/glucose-readings/{id}',
    operationId: 'putGlucoseReading',
    summary: 'Create or update a glucose reading by client ID',
    description:
      'Idempotently creates or updates a glucose reading with client-supplied UUIDv7 ID. Computes canonical value_mg_dl (10-1500) and conversion_factor. local_date must equal (measured_at + tz_offset_minutes)::date. Device is always present and nullable in responses.',
    request: {
      params: glucosePathParams,
      body: {
        description: 'Glucose reading payload',
        required: true,
        content: {
          'application/json': {
            schema: GlucoseCreateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Glucose reading updated or idempotent replay',
        content: {
          'application/json': {
            schema: GlucoseResponse,
          },
        },
      },
      201: {
        description: 'Glucose reading created',
        content: {
          'application/json': {
            schema: GlucoseResponse,
          },
        },
      },
      409: {
        description: 'Optimistic concurrency version conflict (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed or context/minutes_after_meal rule violation (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  return registry;
}
