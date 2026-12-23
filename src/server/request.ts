import type { Context } from 'hono';
import { z } from 'zod';
import type { User } from '../shared/types.ts';

export interface Env { Variables: { user: User } }
export class BadRequest extends Error {}
export class NotFound extends Error {}

export function check<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new BadRequest(result.error.issues[0]?.message ?? 'Request is not valid.');
}

export async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  // A form on another website can post text that happens to be JSON, but it cannot label it as JSON.
  if (!/^application\/json\b/i.test(c.req.header('content-type') ?? '')) throw new BadRequest('Expected JSON.');
  let value: unknown;
  try { value = await c.req.json(); } catch { throw new BadRequest('Expected JSON.'); }
  return check(schema, value);
}
