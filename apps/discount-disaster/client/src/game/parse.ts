import { z } from 'zod';
import type { BaselineRow } from './types';

/** Runtime schema for the holiday_baseline query result. Coerces DECIMAL/BIGINT
 *  columns (which can arrive as strings) into numbers, independent of whatever
 *  compile-time type the query registry currently reports. */
const RowSchema = z.object({
  category: z.string(),
  phase: z.enum(['black_friday', 'christmas_rush', 'last_minute']),
  units_sold: z.coerce.number(),
  list_price: z.coerce.number(),
  unit_cost: z.coerce.number(),
  avg_sale_price: z.coerce.number(),
  revenue: z.coerce.number(),
  net_profit: z.coerce.number(),
  promos_run: z.coerce.number(),
});

export function parseBaselineRows(data: unknown): BaselineRow[] {
  const result = z.array(RowSchema).safeParse(data);
  return result.success ? result.data : [];
}
