import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

/**
 * Standard cursor-based pagination query parameters (API_SPECIFICATION.md §5.2).
 */
export const paginationQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int('limit must be an integer')
      .min(1, 'limit must be >= 1')
      .max(200, 'limit cannot exceed 200')
      .default(50)
      .optional()
      .openapi({
        description: 'Maximum number of items to return (1-200, default 50)',
        default: 50,
        example: 50,
      }),
    cursor: z.string().min(1).optional().openapi({
      description: 'Opaque pagination cursor encoding (sort_key, id)',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0001',
    }),
  })
  .openapi({
    description: 'Cursor-based pagination query parameters',
  });

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

/**
 * Standard page metadata envelope for collections (API_SPECIFICATION.md §5.1).
 */
export const pageEnvelopeSchema = z
  .object({
    next_cursor: z.string().nullable().openapi({
      description: 'Opaque cursor for fetching next page, or null if no further items',
      example: '0193f0c2-7b1e-7cc0-9a1e-4d2f2c5a0050',
    }),
    has_more: z.boolean().openapi({
      description: 'Indicates whether additional items exist beyond this page',
      example: true,
    }),
  })
  .openapi({
    description: 'Pagination metadata envelope',
  });

export type PageEnvelope = z.infer<typeof pageEnvelopeSchema>;

/**
 * Factory creating standard paginated collection response envelope: { data, page }.
 */
export function createPaginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z
    .object({
      data: z.array(itemSchema).openapi({
        description: 'Collection items for current page',
      }),
      page: pageEnvelopeSchema,
    })
    .openapi({
      description: 'Paginated collection envelope',
    });
}
