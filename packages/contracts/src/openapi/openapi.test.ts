import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { generateOpenApiDocument, getDeterministicOpenApiJson } from './generate.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const openApiPath = path.resolve(__dirname, '../../openapi.json');

describe('OpenAPI 3.1 Specification Generation', () => {
  it('generates an OpenAPI 3.1.0 specification with documented metadata', () => {
    const doc = generateOpenApiDocument();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.info.title).toBe('Vitaliq API');
    expect(doc.info.version).toBe('0.1.0');
    expect(doc.servers).toHaveLength(2);
  });

  it('declares the documented PUT endpoints with UUIDv7 path parameters', () => {
    const doc = generateOpenApiDocument();
    expect(doc.paths).toBeDefined();

    const bpPath = doc.paths?.['/api/v1/blood-pressure-readings/{id}'];
    expect(bpPath?.put).toBeDefined();
    expect(bpPath?.put?.operationId).toBe('putBloodPressureReading');

    const bpParam = bpPath?.put?.parameters?.find(
      (p: any) => p && 'in' in p && p.in === 'path' && p.name === 'id',
    );
    expect(bpParam).toBeDefined();

    const glucosePath = doc.paths?.['/api/v1/glucose-readings/{id}'];
    expect(glucosePath?.put).toBeDefined();
    expect(glucosePath?.put?.operationId).toBe('putGlucoseReading');

    const glucoseParam = glucosePath?.put?.parameters?.find(
      (p: any) => p && 'in' in p && p.in === 'path' && p.name === 'id',
    );
    expect(glucoseParam).toBeDefined();
  });

  it('registers all required domain and primitive component schemas', () => {
    const doc = generateOpenApiDocument();
    const schemas = doc.components?.schemas;
    expect(schemas).toBeDefined();

    expect(schemas?.BloodPressureCreateRequest).toBeDefined();
    expect(schemas?.BloodPressureResponse).toBeDefined();
    expect(schemas?.GlucoseCreateRequest).toBeDefined();
    expect(schemas?.GlucoseResponse).toBeDefined();
    expect(schemas?.ProblemDetails).toBeDefined();
    expect(schemas?.UUIDv7).toBeDefined();
    expect(schemas?.UtcTimestamp).toBeDefined();
    expect(schemas?.LocalDate).toBeDefined();
    expect(schemas?.DataSourceType).toBeDefined();
    expect(schemas?.SourceReference).toBeDefined();
  });

  it('produces deterministic output across consecutive generations', () => {
    const run1 = getDeterministicOpenApiJson();
    const run2 = getDeterministicOpenApiJson();
    expect(run1).toBe(run2);
  });

  it('matches the committed openapi.json file on disk (Freshness check)', () => {
    expect(fs.existsSync(openApiPath), 'packages/contracts/openapi.json must exist on disk').toBe(
      true,
    );

    const diskContent = fs.readFileSync(openApiPath, 'utf8');
    const generatedContent = getDeterministicOpenApiJson();

    expect(
      diskContent,
      'Committed openapi.json is stale or modified. Run `pnpm openapi:generate` to update.',
    ).toBe(generatedContent);
  });
});
