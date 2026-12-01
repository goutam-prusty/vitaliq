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

import {
  metricKindSchema,
  metricAggregationSchema,
  metricDefinitionResponseSchema,
  metricCatalogueResponseSchema,
} from '../domain/metrics.ts';

import {
  observationRecordingMethodSchema,
  observationItemSchema,
  observationBatchRequestSchema,
  observationBatchResultItemSchema,
  observationBatchResponseSchema,
  observationResponseSchema,
  observationGroupIntervalSchema,
  observationListQuerySchema,
  observationAggregateItemSchema,
  observationAggregateResponseSchema,
  observationCollectionResponseSchema,
} from '../domain/observations.ts';

import {
  bodyCompositionMetricCodeSchema,
  bodyCompositionValueItemSchema,
  bodyCompositionMethodSchema,
  bodyCompositionCreateRequestSchema,
  bodyCompositionResponseSchema,
  bodyCompositionListQuerySchema,
  bodyCompositionCollectionResponseSchema,
} from '../domain/bodyComposition.ts';

import {
  sleepStageEnumSchema,
  sleepStageItemSchema,
  sleepSessionCreateRequestSchema,
  sleepSessionResponseSchema,
  sleepSessionListQuerySchema,
  sleepSessionCollectionResponseSchema,
} from '../domain/sleep.ts';

import {
  exerciseSessionCreateRequestSchema,
  exerciseSessionResponseSchema,
  exerciseSessionListQuerySchema,
  exerciseSessionCollectionResponseSchema,
} from '../domain/exercise.ts';

import {
  syncPlatformSchema,
  syncRegisterRequestSchema,
  syncRegisterResponseSchema,
  syncPushOpSchema,
  syncPushRequestSchema,
  syncPushResultItemSchema,
  syncPushResponseSchema,
  syncPullQuerySchema,
  syncChangeItemSchema,
  syncPullResponseSchema,
  syncPull410ResponseSchema,
  syncSourceStateRequestSchema,
  syncSourceStateResponseSchema,
  syncClientStatusItemSchema,
  syncStatusResponseSchema,
} from '../domain/sync.ts';

import {
  dashboardMetricAvailabilitySchema,
  dashboardOverviewQuerySchema,
  dashboardOverviewResponseSchema,
} from '../domain/dashboard.ts';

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

  // Register metrics component schemas
  registry.register('MetricKind', metricKindSchema);
  registry.register('MetricAggregation', metricAggregationSchema);
  registry.register('MetricDefinitionResponse', metricDefinitionResponseSchema);
  const MetricCatalogueResponse = registry.register(
    'MetricCatalogueResponse',
    metricCatalogueResponseSchema,
  );

  // Register observations component schemas
  registry.register('ObservationRecordingMethod', observationRecordingMethodSchema);
  registry.register('ObservationItem', observationItemSchema);
  const ObservationBatchRequest = registry.register(
    'ObservationBatchRequest',
    observationBatchRequestSchema,
  );
  registry.register('ObservationBatchResultItem', observationBatchResultItemSchema);
  const ObservationBatchResponse = registry.register(
    'ObservationBatchResponse',
    observationBatchResponseSchema,
  );
  const ObservationResponse = registry.register('ObservationResponse', observationResponseSchema);
  registry.register('ObservationGroupInterval', observationGroupIntervalSchema);
  registry.register('ObservationListQuery', observationListQuerySchema);
  registry.register('ObservationAggregateItem', observationAggregateItemSchema);
  const ObservationAggregateResponse = registry.register(
    'ObservationAggregateResponse',
    observationAggregateResponseSchema,
  );
  const ObservationCollectionResponse = registry.register(
    'ObservationCollectionResponse',
    observationCollectionResponseSchema,
  );

  // Register body composition component schemas
  registry.register('BodyCompositionMetricCode', bodyCompositionMetricCodeSchema);
  registry.register('BodyCompositionValueItem', bodyCompositionValueItemSchema);
  registry.register('BodyCompositionMethod', bodyCompositionMethodSchema);
  const BodyCompositionCreateRequest = registry.register(
    'BodyCompositionCreateRequest',
    bodyCompositionCreateRequestSchema,
  );
  const BodyCompositionResponse = registry.register(
    'BodyCompositionResponse',
    bodyCompositionResponseSchema,
  );
  registry.register('BodyCompositionListQuery', bodyCompositionListQuerySchema);
  const BodyCompositionCollectionResponse = registry.register(
    'BodyCompositionCollectionResponse',
    bodyCompositionCollectionResponseSchema,
  );

  // Register sleep component schemas
  registry.register('SleepStageEnum', sleepStageEnumSchema);
  registry.register('SleepStageItem', sleepStageItemSchema);
  const SleepSessionCreateRequest = registry.register(
    'SleepSessionCreateRequest',
    sleepSessionCreateRequestSchema,
  );
  const SleepSessionResponse = registry.register(
    'SleepSessionResponse',
    sleepSessionResponseSchema,
  );
  registry.register('SleepSessionListQuery', sleepSessionListQuerySchema);
  const SleepSessionCollectionResponse = registry.register(
    'SleepSessionCollectionResponse',
    sleepSessionCollectionResponseSchema,
  );

  // Register exercise component schemas
  const ExerciseSessionCreateRequest = registry.register(
    'ExerciseSessionCreateRequest',
    exerciseSessionCreateRequestSchema,
  );
  const ExerciseSessionResponse = registry.register(
    'ExerciseSessionResponse',
    exerciseSessionResponseSchema,
  );
  registry.register('ExerciseSessionListQuery', exerciseSessionListQuerySchema);
  const ExerciseSessionCollectionResponse = registry.register(
    'ExerciseSessionCollectionResponse',
    exerciseSessionCollectionResponseSchema,
  );

  // Register sync component schemas
  registry.register('SyncPlatform', syncPlatformSchema);
  const SyncRegisterRequest = registry.register('SyncRegisterRequest', syncRegisterRequestSchema);
  const SyncRegisterResponse = registry.register(
    'SyncRegisterResponse',
    syncRegisterResponseSchema,
  );
  registry.register('SyncPushOp', syncPushOpSchema);
  const SyncPushRequest = registry.register('SyncPushRequest', syncPushRequestSchema);
  registry.register('SyncPushResultItem', syncPushResultItemSchema);
  const SyncPushResponse = registry.register('SyncPushResponse', syncPushResponseSchema);
  registry.register('SyncPullQuery', syncPullQuerySchema);
  registry.register('SyncChangeItem', syncChangeItemSchema);
  const SyncPullResponse = registry.register('SyncPullResponse', syncPullResponseSchema);
  const SyncPull410Response = registry.register('SyncPull410Response', syncPull410ResponseSchema);
  const SyncSourceStateRequest = registry.register(
    'SyncSourceStateRequest',
    syncSourceStateRequestSchema,
  );
  const SyncSourceStateResponse = registry.register(
    'SyncSourceStateResponse',
    syncSourceStateResponseSchema,
  );
  registry.register('SyncClientStatusItem', syncClientStatusItemSchema);
  const SyncStatusResponse = registry.register('SyncStatusResponse', syncStatusResponseSchema);

  // Register dashboard component schemas
  registry.register('DashboardMetricAvailability', dashboardMetricAvailabilitySchema);
  registry.register('DashboardOverviewQuery', dashboardOverviewQuerySchema);
  const DashboardOverviewResponse = registry.register(
    'DashboardOverviewResponse',
    dashboardOverviewResponseSchema,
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

  // Path parameter schemas for T-008 resources
  const bodyCompPathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Client-generated UUIDv7 identifier for the body composition measurement',
      },
    }),
  });

  const sleepPathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Client-generated UUIDv7 identifier for the sleep session',
      },
    }),
  });

  const exercisePathParams = z.object({
    id: UUIDv7.openapi({
      param: {
        name: 'id',
        in: 'path',
        required: true,
        description: 'Client-generated UUIDv7 identifier for the exercise session',
      },
    }),
  });

  // Operation 17: GET /api/v1/metrics (API_SPECIFICATION.md §6.4)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/metrics',
    operationId: 'getMetricCatalogue',
    summary: 'Retrieve seeded global metric catalogue',
    description:
      'Returns the seeded global metric catalogue including metric code, canonical unit, kind, plausible range boundaries, and default aggregation rule.',
    responses: {
      200: {
        description: 'Global metric catalogue',
        content: {
          'application/json': {
            schema: MetricCatalogueResponse,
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

  // Operation 18: POST /api/v1/observations/batch (API_SPECIFICATION.md §6.4)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/observations/batch',
    operationId: 'batchCreateObservations',
    summary: 'Batch ingest generic metric observations',
    description:
      'Ingests up to 500 observation items. Evaluates deterministic deduplication keys (external ID or SHA-256 hash) and skips duplicate records without creating duplicate rows under PostgreSQL unique partial index.',
    request: {
      body: {
        description: 'Batch of observation items (max 500 items)',
        required: true,
        content: {
          'application/json': {
            schema: ObservationBatchRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Batch ingestion summary with per-item outcomes (applied or duplicate)',
        content: {
          'application/json': {
            schema: ObservationBatchResponse,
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
        description: 'Validation failed on one or more items (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 19: GET /api/v1/observations (API_SPECIFICATION.md §6.4)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/observations',
    operationId: 'getObservations',
    summary: 'Query raw observations or aggregated time-series buckets',
    description:
      'When group=none, returns paginated observation records. When group in {hour, day, week, month}, returns aggregated time series applying the metric aggregation rule (sum, avg, latest). Missing intervals are strictly absent, never zero-filled.',
    request: {
      query: observationListQuerySchema,
    },
    responses: {
      200: {
        description: 'Observation list or aggregated time-series buckets',
        content: {
          'application/json': {
            schema: z.union([ObservationCollectionResponse, ObservationAggregateResponse]),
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
        description: 'Validation failed or invalid query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 20: GET /api/v1/body-composition-measurements (API_SPECIFICATION.md §6.5)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/body-composition-measurements',
    operationId: 'listBodyCompositionMeasurements',
    summary: 'List body composition measurements',
    description:
      'Returns a keyset-paginated list of body composition measurement events for the authenticated workspace, sorted newest first.',
    request: {
      query: bodyCompositionListQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated body composition measurements',
        content: {
          'application/json': {
            schema: BodyCompositionCollectionResponse,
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
        description: 'Invalid query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 21: GET /api/v1/body-composition-measurements/{id} (API_SPECIFICATION.md §6.5)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/body-composition-measurements/{id}',
    operationId: 'getBodyCompositionMeasurement',
    summary: 'Read a body composition measurement by ID',
    description: 'Retrieves an active body composition measurement by ID for the caller workspace.',
    request: {
      params: bodyCompPathParams,
    },
    responses: {
      200: {
        description: 'Body composition measurement details',
        content: {
          'application/json': {
            schema: BodyCompositionResponse,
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
        description: 'Body composition measurement not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 22: PUT /api/v1/body-composition-measurements/{id} (API_SPECIFICATION.md §6.5)
  registry.registerPath({
    method: 'put',
    path: '/api/v1/body-composition-measurements/{id}',
    operationId: 'putBodyCompositionMeasurement',
    summary: 'Create or idempotent replay body composition measurement',
    description:
      'Creates a new body composition measurement with client UUIDv7 or returns 200 OK on identical replay. BIA scale weigh-ins strictly require algorithm metadata and input snapshot.',
    request: {
      params: bodyCompPathParams,
      body: {
        description: 'Body composition measurement payload',
        required: true,
        content: {
          'application/json': {
            schema: BodyCompositionCreateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Idempotent replay with identical payload',
        content: {
          'application/json': {
            schema: BodyCompositionResponse,
          },
        },
      },
      201: {
        description: 'Body composition measurement created',
        content: {
          'application/json': {
            schema: BodyCompositionResponse,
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
        description: 'Not found (cross-workspace ID collision protection)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      409: {
        description: 'Conflict: ID already exists with differing payload or is deleted (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed or missing BIA requirements (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 23: DELETE /api/v1/body-composition-measurements/{id} (API_SPECIFICATION.md §6.5)
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/body-composition-measurements/{id}',
    operationId: 'deleteBodyCompositionMeasurement',
    summary: 'Soft-delete a body composition measurement',
    description:
      'Soft-deletes a body composition measurement, setting deleted_at, incrementing version, and recording a sync tombstone. Repeated DELETE is idempotent 204.',
    request: {
      params: bodyCompPathParams,
    },
    responses: {
      204: {
        description: 'Body composition measurement soft-deleted',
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
        description: 'Body composition measurement not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 24: GET /api/v1/sleep-sessions (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/sleep-sessions',
    operationId: 'listSleepSessions',
    summary: 'List sleep sessions',
    description:
      'Returns a keyset-paginated list of sleep sessions with embedded stages for the authenticated workspace, sorted newest first.',
    request: {
      query: sleepSessionListQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated sleep sessions with embedded stages',
        content: {
          'application/json': {
            schema: SleepSessionCollectionResponse,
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
        description: 'Invalid query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 25: GET /api/v1/sleep-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/sleep-sessions/{id}',
    operationId: 'getSleepSession',
    summary: 'Read a sleep session by ID',
    description: 'Retrieves an active sleep session with embedded hypnogram stages by ID.',
    request: {
      params: sleepPathParams,
    },
    responses: {
      200: {
        description: 'Sleep session representation with embedded stages',
        content: {
          'application/json': {
            schema: SleepSessionResponse,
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
        description: 'Sleep session not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 26: PUT /api/v1/sleep-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'put',
    path: '/api/v1/sleep-sessions/{id}',
    operationId: 'putSleepSession',
    summary: 'Create or idempotent replay sleep session',
    description:
      'Creates a new sleep session with embedded stages atomically, or returns 200 OK on identical replay without duplicating stage rows.',
    request: {
      params: sleepPathParams,
      body: {
        description: 'Sleep session payload with embedded stages',
        required: true,
        content: {
          'application/json': {
            schema: SleepSessionCreateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Idempotent replay with identical payload',
        content: {
          'application/json': {
            schema: SleepSessionResponse,
          },
        },
      },
      201: {
        description: 'Sleep session created',
        content: {
          'application/json': {
            schema: SleepSessionResponse,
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
        description: 'Not found (cross-workspace ID collision protection)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      409: {
        description: 'Conflict: ID already exists with differing payload or is deleted (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed on session or stage intervals (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 27: DELETE /api/v1/sleep-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/sleep-sessions/{id}',
    operationId: 'deleteSleepSession',
    summary: 'Soft-delete a sleep session',
    description:
      'Soft-deletes a sleep session, setting deleted_at, incrementing version, and recording a sync tombstone. Repeated DELETE is idempotent 204.',
    request: {
      params: sleepPathParams,
    },
    responses: {
      204: {
        description: 'Sleep session soft-deleted',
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
        description: 'Sleep session not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 28: GET /api/v1/exercise-sessions (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/exercise-sessions',
    operationId: 'listExerciseSessions',
    summary: 'List exercise sessions',
    description:
      'Returns a keyset-paginated list of exercise workout sessions for the authenticated workspace, sorted newest first.',
    request: {
      query: exerciseSessionListQuerySchema,
    },
    responses: {
      200: {
        description: 'Paginated exercise sessions',
        content: {
          'application/json': {
            schema: ExerciseSessionCollectionResponse,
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
        description: 'Invalid query parameters (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 29: GET /api/v1/exercise-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/exercise-sessions/{id}',
    operationId: 'getExerciseSession',
    summary: 'Read an exercise session by ID',
    description: 'Retrieves an active exercise session by ID.',
    request: {
      params: exercisePathParams,
    },
    responses: {
      200: {
        description: 'Exercise session representation',
        content: {
          'application/json': {
            schema: ExerciseSessionResponse,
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
        description: 'Exercise session not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 30: PUT /api/v1/exercise-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'put',
    path: '/api/v1/exercise-sessions/{id}',
    operationId: 'putExerciseSession',
    summary: 'Create or idempotent replay exercise session',
    description:
      'Creates a new exercise session with client UUIDv7 or returns 200 OK on identical replay. Preserves nullable metrics as null (never zero-filled).',
    request: {
      params: exercisePathParams,
      body: {
        description: 'Exercise session payload',
        required: true,
        content: {
          'application/json': {
            schema: ExerciseSessionCreateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Idempotent replay with identical payload',
        content: {
          'application/json': {
            schema: ExerciseSessionResponse,
          },
        },
      },
      201: {
        description: 'Exercise session created',
        content: {
          'application/json': {
            schema: ExerciseSessionResponse,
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
        description: 'Not found (cross-workspace ID collision protection)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      409: {
        description: 'Conflict: ID already exists with differing payload or is deleted (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed or duration/heart-rate mismatch (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 31: DELETE /api/v1/exercise-sessions/{id} (API_SPECIFICATION.md §6.6)
  registry.registerPath({
    method: 'delete',
    path: '/api/v1/exercise-sessions/{id}',
    operationId: 'deleteExerciseSession',
    summary: 'Soft-delete an exercise session',
    description:
      'Soft-deletes an exercise session, setting deleted_at, incrementing version, and recording a sync tombstone. Repeated DELETE is idempotent 204.',
    request: {
      params: exercisePathParams,
    },
    responses: {
      204: {
        description: 'Exercise session soft-deleted',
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
        description: 'Exercise session not found (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 32: POST /api/v1/sync/clients/register (API_SPECIFICATION.md §9.2)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/sync/clients/register',
    operationId: 'registerSyncClient',
    summary: 'Register or re-register a mobile/web sync client',
    description:
      'Registers a client installation UUID for synchronization. Idempotently updates telemetry on same-workspace re-registration. Fails closed with 409 on cross-workspace ID collisions without leaking foreign workspace existence.',
    request: {
      body: {
        description: 'Sync client registration payload',
        required: true,
        content: {
          'application/json': {
            schema: SyncRegisterRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Sync client registered successfully',
        content: {
          'application/json': {
            schema: SyncRegisterResponse,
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
        description: 'Conflict / Client ID collision (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for registration fields (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 33: POST /api/v1/sync/push (API_SPECIFICATION.md §9.3)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/sync/push',
    operationId: 'processSyncPush',
    summary: 'Process batch of mobile outbox mutations',
    description:
      'Executes up to 200 outbox operations in order within per-operation PostgreSQL savepoints. Returns per-operation outcomes (applied, duplicate, conflict, rejected). Replays cached outcomes for identical request hashes.',
    request: {
      body: {
        description: 'Sync push request batch',
        required: true,
        content: {
          'application/json': {
            schema: SyncPushRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Batch execution outcomes',
        content: {
          'application/json': {
            schema: SyncPushResponse,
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
        description: 'Client not registered in workspace (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for push request (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 34: GET /api/v1/sync/pull (API_SPECIFICATION.md §9.4, ADR-018)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/sync/pull',
    operationId: 'getSyncPull',
    summary: 'Pull delta changes from the server change log',
    description:
      'Fetches ordered changes where seq > cursor. Returns 410 Gone with {"action":"full_resync"} strictly when cursor < horizon_seq (ADR-018). Read is snapshot-consistent.',
    request: {
      query: syncPullQuerySchema,
    },
    responses: {
      200: {
        description: 'Delta changes page',
        content: {
          'application/json': {
            schema: SyncPullResponse,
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
      410: {
        description: 'Client cursor is older than the compaction horizon (full resync required)',
        content: {
          'application/json': {
            schema: SyncPull410Response,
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

  // Operation 35: GET /api/v1/sync/status (API_SPECIFICATION.md §9.9)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/sync/status',
    operationId: 'getSyncStatus',
    summary: 'Retrieve workspace sync telemetry and client diagnostics',
    description:
      'Returns sync status for all registered clients in the caller workspace, including 7-day op counts and latest push/pull cursor markers.',
    responses: {
      200: {
        description: 'Sync status summary',
        content: {
          'application/json': {
            schema: SyncStatusResponse,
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

  // Operation 36: POST /api/v1/sync/source-state (API_SPECIFICATION.md §9.8)
  registry.registerPath({
    method: 'post',
    path: '/api/v1/sync/source-state',
    operationId: 'updateSourceSyncState',
    summary: 'Update source sync telemetry and permission state',
    description:
      'Reports mobile data source status (Samsung Health, Health Connect) and permission state. Revocation updates telemetry; never deletes health data.',
    request: {
      body: {
        description: 'Source state update payload',
        required: true,
        content: {
          'application/json': {
            schema: SyncSourceStateRequest,
          },
        },
      },
    },
    responses: {
      200: {
        description: 'Source state telemetry updated',
        content: {
          'application/json': {
            schema: SyncSourceStateResponse,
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
        description: 'Client not registered in workspace (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
      422: {
        description: 'Validation failed for source state payload (RFC 9457)',
        content: {
          'application/problem+json': {
            schema: ProblemDetails,
          },
        },
      },
    },
  });

  // Operation 37: GET /api/v1/dashboard/overview (API_SPECIFICATION.md §6.9)
  registry.registerPath({
    method: 'get',
    path: '/api/v1/dashboard/overview',
    operationId: 'getDashboardOverview',
    summary: 'Dashboard overview read model',
    description:
      'Returns aggregated overview read model including latest metric values, availability states, historical BMI, period-over-period comparison, trend series with gap preservation, recent entries, and data freshness.',
    request: {
      query: dashboardOverviewQuerySchema,
    },
    responses: {
      200: {
        description: 'Dashboard overview payload',
        content: {
          'application/json': {
            schema: DashboardOverviewResponse,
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

  return registry;
}
