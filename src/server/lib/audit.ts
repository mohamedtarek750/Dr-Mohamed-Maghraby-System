import { sql } from "drizzle-orm";
import { db, schema, type DbOrTx } from "../db";

export async function audit(
  actorId: string | null | undefined,
  action: string,
  entity?: string,
  entityId?: string | null,
  data?: Record<string, unknown>,
  tx: DbOrTx = db,
) {
  await tx.insert(schema.auditLog).values({ actorId: actorId ?? null, action, entity, entityId: entityId ?? null, data: data ?? null });
}

export class RateLimitError extends Error {
  constructor() { super("rate_limited"); }
}

/** Fixed-window rate limit stored in Postgres. Throws RateLimitError when exceeded. */
export async function rateLimit(key: string, limit: number, windowSec: number) {
  const rows = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then now() else rate_limits.window_start end
    returning count`);
  const count = Number((rows as unknown as { count: number }[])[0]?.count ?? 0);
  if (count > limit) throw new RateLimitError();
}
void schema;
