import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

export const metricKindSchema = z.enum(['point', 'interval', 'daily_total']).openapi({
  description: 'Metric measurement timing classification',
  example: 'daily_total',
});

export type MetricKind = z.infer<typeof metricKindSchema>;

export const metricAggregationSchema = z.enum(['sum', 'avg', 'latest']).openapi({
  description: 'Metric aggregation rule for time-series rollup',
  example: 'sum',
});

export type MetricAggregation = z.infer<typeof metricAggregationSchema>;

export const metricDefinitionResponseSchema = z
  .object({
    code: z.string().min(1).openapi({
      description: 'Canonical unique identifier code for the metric',
      example: 'steps',
    }),
    canonical_unit: z.string().min(1).openapi({
      description: 'Canonical unit of measure used for storage and arithmetic',
      example: 'count',
    }),
    kind: metricKindSchema,
    min_plausible: z.number().nullable().openapi({
      description: 'Lower boundary of plausible clinical/physical values',
      example: 0,
    }),
    max_plausible: z.number().nullable().openapi({
      description: 'Upper boundary of plausible clinical/physical values',
      example: 200000,
    }),
    aggregation: metricAggregationSchema,
  })
  .openapi({
    description: 'Global metric definition metadata',
  });

export type MetricDefinitionResponse = z.infer<typeof metricDefinitionResponseSchema>;

export const metricCatalogueResponseSchema = z
  .object({
    data: z.array(metricDefinitionResponseSchema).openapi({
      description: 'Array of global metric definitions',
    }),
  })
  .openapi({
    description: 'Global metric catalogue response envelope',
  });

export type MetricCatalogueResponse = z.infer<typeof metricCatalogueResponseSchema>;
