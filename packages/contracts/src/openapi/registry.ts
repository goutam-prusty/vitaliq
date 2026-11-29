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
  bloodPressureUpdateRequestSchema,
  bloodPressureResponseSchema,
  bloodPressureListQuerySchema,
  bloodPressureCollectionResponseSchema,
  bloodPressureSummaryQuerySchema,
  bloodPressureSummaryResponseSchema,
} from '../domain/bloodPressure.ts';

import {
  glucoseUnitSchema,
  glucoseContextSchema,
  glucoseCreateRequestSchema,
  glucoseUpdateRequestSchema,
  glucoseResponseSchema,
  glucoseListQuerySchema,
  glucoseCollectionResponseSchema,
} from '../domain/glucose.ts';

import {
  profileSexSchema,
  profileGoalsSchema,
  profileResponseSchema,
  profileUpdateRequestSchema,
  profileVersionResponseSchema,
  profileVersionCreateRequestSchema,
  profileVersionCollectionResponseSchema,
} from '../domain/profile.ts';

import {
  deviceKindSchema,
  deviceResponseSchema,
  deviceCreateRequestSchema,
  deviceUpdateRequestSchema,
  deviceCollectionResponseSchema,
} from '../domain/devices.ts';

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
  const BloodPressureUpdateRequest = registry.register(
    'BloodPressureUpdateRequest',
    bloodPressureUpdateRequestSchema,
  );
  const BloodPressureResponse = registry.register(
    'BloodPressureResponse',
    bloodPressureResponseSchema,
  );
  registry.register('BloodPressureListQuery', bloodPressureListQuerySchema);
  const BloodPressureCollectionResponse = registry.register(
    'BloodPressureCollectionResponse',
    bloodPressureCollectionResponseSchema,
  );
  registry.register('BloodPressureSummaryQuery', bloodPressureSummaryQuerySchema);
  const BloodPressureSummaryResponse = registry.register(
    'BloodPressureSummaryResponse',
    bloodPressureSummaryResponseSchema,
  );

  // Register glucose component schemas
  registry.register('GlucoseUnit', glucoseUnitSchema);
  registry.register('GlucoseContext', glucoseContextSchema);
  const GlucoseCreateRequest = registry.register(
    'GlucoseCreateRequest',
    glucoseCreateRequestSchema,
  );
  const GlucoseUpdateRequest = registry.register(
    'GlucoseUpdateRequest',
    glucoseUpdateRequestSchema,
  );
  const GlucoseResponse = registry.register('GlucoseResponse', glucoseResponseSchema);
  registry.register('GlucoseListQuery', glucoseListQuerySchema);
  const GlucoseCollectionResponse = registry.register(
    'GlucoseCollectionResponse',
    glucoseCollectionResponseSchema,
  );

  // Register profile component schemas
  registry.register('ProfileSex', profileSexSchema);
  registry.register('ProfileGoals', profileGoalsSchema);
  const ProfileResponse = registry.register('ProfileResponse', profileResponseSchema);
  const ProfileUpdateRequest = registry.register(
    'ProfileUpdateRequest',
    profileUpdateRequestSchema,
  );
  const ProfileVersionResponse = registry.register(
    'ProfileVersionResponse',
    profileVersionResponseSchema,
  );
  const ProfileVersionCreateRequest = registry.register(
    'ProfileVersionCreateRequest',
    profileVersionCreateRequestSchema,
  );
  const ProfileVersionCollectionResponse = registry.register(
    'ProfileVersionCollectionResponse',
    profileVersionCollectionResponseSchema,
  );

  // Register device component schemas
  registry.register('DeviceKind', deviceKindSchema);
  const DeviceResponse = registry.register('DeviceResponse', deviceResponseSchema);
  const DeviceCreateRequest = registry.register('DeviceCreateRequest', deviceCreateRequestSchema);
  const DeviceUpdateRequest = registry.register('DeviceUpdateRequest', deviceUpdateRequestSchema);
  const DeviceCollectionResponse = registry.register(
    'DeviceCollectionResponse',
    deviceCollectionResponseSchema,
  );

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

  // Operation 3: GET /api/v1/profile (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/profile',
    operationId: 'getProfile',
    summary: 'Get current user profile preferences and latest version',
    description:
      'Retrieves the authenticated workspace profile preferences along with its latest profile version (or null if none recorded).',
    responses: {
      200: {
        description: 'Current profile preferences and latest version',
        content: {
          'application/json': {
            schema: ProfileResponse,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 4: PATCH /api/v1/profile (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'patch',
    path: '/api/v1/profile',
    operationId: 'patchProfile',
    summary: 'Update profile preferences',
    description:
      'Updates mutable profile preferences (timezone, display_glucose_unit, dietary_preferences, goals). Rejects unknown fields and attempts to mutate version fields.',
    request: {
      body: {
        description: 'Profile preferences update payload',
        required: true,
        content: {
          'application/json': {
            schema: ProfileUpdateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Profile preferences updated',
        content: {
          'application/json': {
            schema: ProfileResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 5: GET /api/v1/profile/versions (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/profile/versions',
    operationId: 'listProfileVersions',
    summary: 'List profile version history',
    description: 'Lists paginated profile version history sorted by effective_from DESC, id DESC.',
    request: {
      query: paginationQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated profile version history',
        content: {
          'application/json': {
            schema: ProfileVersionCollectionResponse,
          },
        },
      },
      400: {
        description: 'Bad Request (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 6: POST /api/v1/profile/versions (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/profile/versions',
    operationId: 'createProfileVersion',
    summary: 'Create append-only profile version',
    description:
      'Creates a new immutable profile version (effective_from, date_of_birth, sex, height_cm). Enforces exactly one version per workspace per effective_from date, returning 409 Conflict on collision.',
    request: {
      body: {
        description: 'Profile version payload',
        required: true,
        content: {
          'application/json': {
            schema: ProfileVersionCreateRequest,
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Profile version created',
        content: {
          'application/json': {
            schema: ProfileVersionResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      409: {
        description: 'Duplicate effective_from date conflict (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 7: GET /api/v1/devices (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/devices',
    operationId: 'listDevices',
    summary: 'List devices for authenticated workspace',
    description:
      'Lists paginated devices registered to the authenticated workspace sorted by created_at DESC, id DESC.',
    request: {
      query: paginationQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated devices list',
        content: {
          'application/json': {
            schema: DeviceCollectionResponse,
          },
        },
      },
      400: {
        description: 'Bad Request (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 8: POST /api/v1/devices (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/devices',
    operationId: 'createDevice',
    summary: 'Create a new device',
    description:
      'Creates a new device registered to the authenticated workspace. Kind must be a valid DeviceKind.',
    request: {
      body: {
        description: 'Device creation payload',
        required: true,
        content: {
          'application/json': {
            schema: DeviceCreateRequest,
          },
        },
      },
    },
    responses: {
      201: {
        description: 'Device created',
        content: {
          'application/json': {
            schema: DeviceResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Path parameter schema for PATCH /api/v1/devices/{id}
  const devicePathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Unique device UUIDv7 identifier',
      },
    }),
  });

  // Operation 9: PATCH /api/v1/devices/{id} (API_SPECIFICATION.md §6.1)
  registry.registerPath({
    method: 'patch',
    path: '/api/v1/devices/{id}',
    operationId: 'patchDevice',
    summary: 'Update an existing device',
    description:
      'Updates editable fields of a device (manufacturer, model, serial_hint, notes, retired_at). Cross-workspace access returns 404 Not Found to prevent identifier enumeration.',
    request: {
      params: devicePathParams,
      body: {
        description: 'Device update payload',
        required: true,
        content: {
          'application/json': {
            schema: DeviceUpdateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Device updated',
        content: {
          'application/json': {
            schema: DeviceResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      404: {
        description: 'Device not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 10: GET /api/v1/blood-pressure-readings (API_SPECIFICATION.md §6.2)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/blood-pressure-readings',
    operationId: 'listBloodPressureReadings',
    summary: 'List blood pressure readings for authenticated workspace',
    description:
      'Retrieves keyset-paginated blood pressure readings sorted newest first (measured_at DESC, id DESC). Supports range filters (from, to), session_id filter, and optional inclusion of soft-deleted tombstones.',
    request: {
      query: bloodPressureListQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated collection of blood pressure readings',
        content: {
          'application/json': {
            schema: BloodPressureCollectionResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid query or cursor (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 11: PATCH /api/v1/blood-pressure-readings/{id} (API_SPECIFICATION.md §6.2)
  registry.registerPath({
    method: 'patch',
    path: '/api/v1/blood-pressure-readings/{id}',
    operationId: 'patchBloodPressureReading',
    summary: 'Update an existing blood pressure reading',
    description:
      'Partially updates an existing blood pressure reading with optimistic concurrency control. Requires base_version matching current server version. Preserves prior state in revisions and appends to sync change log.',
    request: {
      params: bpPathParams,
      body: {
        description: 'Blood pressure update payload',
        required: true,
        content: {
          'application/json': {
            schema: BloodPressureUpdateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Blood pressure reading updated',
        content: {
          'application/json': {
            schema: BloodPressureResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      404: {
        description: 'Blood pressure reading not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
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
        description: 'Validation failed or time consistency mismatch (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 12: DELETE /api/v1/blood-pressure-readings/{id} (API_SPECIFICATION.md §6.2)
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/blood-pressure-readings/{id}',
    operationId: 'deleteBloodPressureReading',
    summary: 'Soft-delete a blood pressure reading',
    description:
      'Soft-deletes a blood pressure reading by ID, setting deleted_at timestamp, incrementing version, and recording a sync tombstone in the change log. Subsequent deletes return 204 idempotently.',
    request: {
      params: bpPathParams,
    },
    responses: {
      204: {
        description: 'Blood pressure reading soft-deleted',
      },
      400: {
        description: 'Bad Request / Invalid path parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      404: {
        description: 'Blood pressure reading not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 13: GET /api/v1/blood-pressure-readings/summary (API_SPECIFICATION.md §6.2)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/blood-pressure-readings/summary',
    operationId: 'getBloodPressureSummary',
    summary: 'Compute blood pressure summary aggregations',
    description:
      'Computes read-time arithmetic averages for systolic, diastolic, and pulse grouped by calendar day (local_date) or session_id across an inclusive from / exclusive to window. Excludes soft-deleted and non-active records.',
    request: {
      query: bloodPressureSummaryQuerySchema,
    },
    responses: {
      200: {
        description: 'Blood pressure summary aggregations',
        content: {
          'application/json': {
            schema: BloodPressureSummaryResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid query (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 14: GET /api/v1/glucose-readings (API_SPECIFICATION.md §6.3)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/glucose-readings',
    operationId: 'listGlucoseReadings',
    summary: 'List glucose readings for authenticated workspace',
    description:
      'Retrieves keyset-paginated glucose readings sorted newest first (measured_at DESC, id DESC). Supports range filters (from, to), context filter, and optional inclusion of soft-deleted tombstones.',
    request: {
      query: glucoseListQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated collection of glucose readings',
        content: {
          'application/json': {
            schema: GlucoseCollectionResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid query or cursor (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 15: PATCH /api/v1/glucose-readings/{id} (API_SPECIFICATION.md §6.3)
  registry.registerPath({
    method: 'patch',
    path: '/api/v1/glucose-readings/{id}',
    operationId: 'patchGlucoseReading',
    summary: 'Update an existing glucose reading',
    description:
      'Partially updates an existing glucose reading with optimistic concurrency control. Requires base_version matching current server version. Re-computes canonical value_mg_dl when original value/unit changes. Preserves prior state in revisions and appends to sync change log.',
    request: {
      params: glucosePathParams,
      body: {
        description: 'Glucose update payload',
        required: true,
        content: {
          'application/json': {
            schema: GlucoseUpdateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Glucose reading updated',
        content: {
          'application/json': {
            schema: GlucoseResponse,
          },
        },
      },
      400: {
        description: 'Bad Request / Invalid JSON (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      404: {
        description: 'Glucose reading not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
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
        description: 'Validation failed or time/context/conversion mismatch (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 16: DELETE /api/v1/glucose-readings/{id} (API_SPECIFICATION.md §6.3)
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/glucose-readings/{id}',
    operationId: 'deleteGlucoseReading',
    summary: 'Soft-delete a glucose reading',
    description:
      'Soft-deletes a glucose reading by ID, setting deleted_at timestamp, incrementing version, and recording a sync tombstone in the change log. Subsequent deletes return 204 idempotently.',
    request: {
      params: glucosePathParams,
    },
    responses: {
      204: {
        description: 'Glucose reading soft-deleted',
      },
      400: {
        description: 'Bad Request / Invalid path parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      401: {
        description: 'Unauthorized (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      404: {
        description: 'Glucose reading not found (RFC 9457)',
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
