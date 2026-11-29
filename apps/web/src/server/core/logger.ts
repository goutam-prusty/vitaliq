import 'server-only';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogMetadata {
  requestId?: string;
  workspaceId?: string;
  userId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  errorType?: string;
  ipHash?: string;
  userAgentHash?: string;
  [key: string]: unknown;
}

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  requestId?: string;
  workspaceId?: string;
  userId?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  errorType?: string;
  ipHash?: string;
  userAgentHash?: string;
}

const ALLOWED_METADATA_KEYS = new Set<keyof LogMetadata>([
  'requestId',
  'workspaceId',
  'userId',
  'method',
  'path',
  'status',
  'durationMs',
  'errorType',
  'ipHash',
  'userAgentHash',
]);

const SENSITIVE_KEY_PATTERN =
  /password|token|secret|authorization|cookie|session|body|payload|systolic|diastolic|glucose|heart|pulse|database_url/i;

export type LogSink = (entry: StructuredLogEntry) => void;

let activeSink: LogSink = (entry: StructuredLogEntry) => {
  const line = JSON.stringify(entry);
  if (entry.level === 'error') {
    console.error(line);
  } else if (entry.level === 'warn') {
    console.warn(line);
  } else if (entry.level === 'debug') {
    console.debug(line);
  } else {
    console.log(line);
  }
};

/**
 * Configure a custom log sink (e.g. for testing or external monitoring).
 */
export function setLogSink(sink: LogSink): void {
  activeSink = sink;
}

export function resetLogSink(): void {
  activeSink = (entry: StructuredLogEntry) => {
    const line = JSON.stringify(entry);
    if (entry.level === 'error') {
      console.error(line);
    } else if (entry.level === 'warn') {
      console.warn(line);
    } else if (entry.level === 'debug') {
      console.debug(line);
    } else {
      console.log(line);
    }
  };
}

/**
 * Sanitize and filter metadata to only explicitly allow-listed, non-sensitive fields.
 */
export function sanitizeLogMetadata(metadata: LogMetadata = {}): Partial<StructuredLogEntry> {
  const sanitized: Partial<StructuredLogEntry> = {};

  for (const [key, value] of Object.entries(metadata)) {
    // Drop any key that matches sensitive patterns
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }

    // Only allow explicitly permitted operational keys
    if (ALLOWED_METADATA_KEYS.has(key as keyof LogMetadata)) {
      // If the string value looks like a secret or credential URL, drop it
      if (
        typeof value === 'string' &&
        (value.includes('postgres://') || value.includes('Bearer '))
      ) {
        continue;
      }
      (sanitized as Record<string, unknown>)[key] = value;
    }
  }

  return sanitized;
}

export const logger = {
  log(level: LogLevel, message: string, metadata: LogMetadata = {}): StructuredLogEntry {
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...sanitizeLogMetadata(metadata),
    };

    activeSink(entry);
    return entry;
  },

  info(message: string, metadata: LogMetadata = {}): StructuredLogEntry {
    return this.log('info', message, metadata);
  },

  warn(message: string, metadata: LogMetadata = {}): StructuredLogEntry {
    return this.log('warn', message, metadata);
  },

  error(message: string, metadata: LogMetadata = {}): StructuredLogEntry {
    return this.log('error', message, metadata);
  },

  debug(message: string, metadata: LogMetadata = {}): StructuredLogEntry {
    return this.log('debug', message, metadata);
  },
};
