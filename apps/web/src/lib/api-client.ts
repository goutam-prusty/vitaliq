import { z, type ZodType } from 'zod';
import { problemDetailsSchema, type ProblemDetails } from '@vitaliq/contracts';

export class ApiClientError extends Error {
  readonly status: number;
  readonly requestId?: string;

  constructor(message: string, status: number, requestId?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.requestId = requestId;
  }
}

export class ProblemDetailsError extends ApiClientError {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails, requestId?: string) {
    super(problem.detail || problem.title, problem.status, requestId);
    this.name = 'ProblemDetailsError';
    this.problem = problem;
  }
}

export class ApiValidationError extends ApiClientError {
  readonly issues: z.ZodIssue[];

  constructor(message: string, issues: z.ZodIssue[], status: number, requestId?: string) {
    super(message, status, requestId);
    this.name = 'ApiValidationError';
    this.issues = issues;
  }
}

export interface RequestOptions<TBody = unknown, TResponse = unknown> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: TBody;
  schema?: ZodType<TResponse>;
  signal?: AbortSignal;
}

/**
 * Universal typed API client for Vitaliq web application.
 * Strictly uses fetch and validates contract responses with shared Zod schemas.
 * Surfaces RFC 9457 Problem Details and typed validation errors.
 */
export async function apiClient<TResponse = unknown>(
  endpoint: string,
  options: RequestOptions<unknown, TResponse> = {},
): Promise<TResponse> {
  const { method = 'GET', headers: customHeaders = {}, body, schema, signal } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json, application/problem+json',
    ...customHeaders,
  };

  let serializedBody: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }

  const response = await fetch(endpoint, {
    method,
    headers,
    body: serializedBody,
    signal,
    cache: 'no-store',
  });

  const requestId = response.headers.get('x-request-id') || undefined;
  const contentType = response.headers.get('content-type') || '';

  if (!response.ok) {
    if (
      contentType.includes('application/problem+json') ||
      contentType.includes('application/json')
    ) {
      try {
        const data = await response.json();
        const parsedProblem = problemDetailsSchema.safeParse(data);
        if (parsedProblem.success) {
          throw new ProblemDetailsError(parsedProblem.data, requestId);
        }
      } catch (err) {
        if (err instanceof ProblemDetailsError) {
          throw err;
        }
      }
    }

    const errorText = await response.text().catch(() => '');
    throw new ApiClientError(
      errorText || `HTTP request failed with status ${response.status}`,
      response.status,
      requestId,
    );
  }

  if (response.status === 204) {
    return undefined as unknown as TResponse;
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiClientError(
      'Invalid JSON response returned by server',
      response.status,
      requestId,
    );
  }

  if (schema) {
    const parseResult = schema.safeParse(json);
    if (!parseResult.success) {
      throw new ApiValidationError(
        'Response failed contract schema validation',
        parseResult.error.issues,
        response.status,
        requestId,
      );
    }
    return parseResult.data;
  }

  return json as TResponse;
}

apiClient.get = function get<TResponse>(
  endpoint: string,
  schema?: ZodType<TResponse>,
  options: Omit<RequestOptions<never, TResponse>, 'method' | 'body' | 'schema'> = {},
) {
  return apiClient<TResponse>(endpoint, { ...options, method: 'GET', schema });
};

apiClient.post = function post<TBody, TResponse>(
  endpoint: string,
  body: TBody,
  schema?: ZodType<TResponse>,
  options: Omit<RequestOptions<TBody, TResponse>, 'method' | 'body' | 'schema'> = {},
) {
  return apiClient<TResponse>(endpoint, { ...options, method: 'POST', body, schema });
};

apiClient.put = function put<TBody, TResponse>(
  endpoint: string,
  body: TBody,
  schema?: ZodType<TResponse>,
  options: Omit<RequestOptions<TBody, TResponse>, 'method' | 'body' | 'schema'> = {},
) {
  return apiClient<TResponse>(endpoint, { ...options, method: 'PUT', body, schema });
};

apiClient.patch = function patch<TBody, TResponse>(
  endpoint: string,
  body: TBody,
  schema?: ZodType<TResponse>,
  options: Omit<RequestOptions<TBody, TResponse>, 'method' | 'body' | 'schema'> = {},
) {
  return apiClient<TResponse>(endpoint, { ...options, method: 'PATCH', body, schema });
};

apiClient.delete = function del<TResponse>(
  endpoint: string,
  schema?: ZodType<TResponse>,
  options: Omit<RequestOptions<never, TResponse>, 'method' | 'body' | 'schema'> = {},
) {
  return apiClient<TResponse>(endpoint, { ...options, method: 'DELETE', schema });
};
