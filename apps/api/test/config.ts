// Author: Brijesh Dave <https://github.com/brijeshdave>
// Connection strings for integration tests. Uses dedicated databases on the dev
// Postgres so tests never touch the app database.
const base = process.env.TEST_PG_BASE ?? "postgres://reportly:reportly@localhost:5432";

/**
 * Set to run several slices of the suite at once, each with everything it resets to
 * itself: `TEST_SHARD=2 vitest run --shard=2/4`. Every test truncates every table,
 * so two slices sharing a database would wipe each other's rows mid-test.
 */
const shard = Number(process.env.TEST_SHARD ?? 0);
if (!Number.isInteger(shard) || shard < 0 || shard > 8) {
  throw new Error("TEST_SHARD must be a whole number from 1 to 8");
}
const suffix = shard ? `_s${shard}` : "";

export const TEST_APP_DB = `reportly_test${suffix}`;
export const TEST_LOG_DB = `reportly_test_logs${suffix}`;
export const TEST_LOG_DIR = `./.tmp-logs${suffix}`;
/** Undefined outside a shard, which leaves the upload directory at its default. */
export const TEST_UPLOAD_DIR = shard ? `./.tmp-logs${suffix}/uploads` : undefined;

export const ADMIN_URL = `${base}/postgres`;
export const TEST_DATABASE_URL = `${base}/${TEST_APP_DB}`;
export const TEST_LOG_DATABASE_URL = `${base}/${TEST_LOG_DB}`;
// A dedicated Redis database so tests can flush caches without touching dev data.
export const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL ?? `redis://localhost:6379/${shard ? 7 + shard : 1}`;
