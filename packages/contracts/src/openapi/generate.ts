import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { createOpenApiRegistry } from './registry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Generates the deterministic OpenAPI 3.1.0 document object.
 */
export function generateOpenApiDocument() {
  const registry = createOpenApiRegistry();
  const generator = new OpenApiGeneratorV31(registry.definitions);

  return generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Vitaliq API',
      version: '0.1.0',
      description:
        'Personal Health Intelligence Platform REST API contracts. Generated from Zod schemas in @vitaliq/contracts (T-002).',
    },
    servers: [
      {
        url: 'https://health.goutamprusty.com',
        description: 'Production server',
      },
      {
        url: 'http://localhost:3000',
        description: 'Local development server',
      },
    ],
  });
}

/**
 * Returns the deterministic JSON string representation of the OpenAPI document.
 */
export function getDeterministicOpenApiJson(): string {
  const document = generateOpenApiDocument();
  return JSON.stringify(document, null, 2) + '\n';
}

/**
 * Writes the generated OpenAPI document to the canonical committed openapi.json path.
 */
export function writeOpenApiFile(): string {
  const targetPath = path.resolve(__dirname, '../../openapi.json');
  const jsonContent = getDeterministicOpenApiJson();
  fs.writeFileSync(targetPath, jsonContent, 'utf8');
  return targetPath;
}

// Execute when invoked directly via CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const outputPath = writeOpenApiFile();
  console.log(`Successfully generated OpenAPI 3.1 specification at ${outputPath}`);
}
