/**
 * Audit gap regression check.
 *
 * Routes swallow an audit failure on purpose ("audit must never break the
 * response"), which used to make a missing row indistinguishable from nothing
 * happening. Pins that a swallowed write is counted, appears in the snapshot,
 * keeps its id, and that a `throwOnError` call still throws.
 *
 * Run: `npm run test:audit`.
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { loadServerModule } from "./lib/loadServerModule.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const servicePath = path.join(here, "..", "src", "services", "AuditLog.service.ts");

const { auditLog, AuditGap } = (await loadServerModule(servicePath)).module;

let failures = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`  FAIL ${name}\n       ${error.message}`);
  }
}

/** A db whose execute always fails, the way a dead connection would. */
const brokenDb = {
  execute: async () => {
    const error = new Error("connect ECONNREFUSED 127.0.0.1:3306");
    error.code = "ECONNREFUSED";
    throw error;
  },
};

/** A db whose insert lands. */
const healthyDb = { execute: async () => [{ affectedRows: 1 }] };

const entry = {
  userId: "usr_test",
  action: "ROLE_CHANGED",
  entityType: "USER",
  entityId: "usr_target",
  description: "Changed role to admin",
};

AuditGap.reset();

const ok = await auditLog.log(healthyDb, entry);
check("a delivered audit row returns its id and is not a gap", () => {
  assert.equal(typeof ok, "string");
  assert.equal(AuditGap.snapshot().total, 0);
});

const lostId = await auditLog.log(brokenDb, entry);
check("a swallowed failure returns null", () => {
  assert.equal(lostId, null);
});

check("but the gap now says one write was lost", () => {
  const gap = AuditGap.snapshot();
  assert.equal(gap.total, 1);
  assert.equal(gap.recent.length, 1);
});

check("the recent entry describes what was not recorded", () => {
  const [failure] = AuditGap.snapshot().recent;
  assert.equal(failure.action, "ROLE_CHANGED");
  assert.equal(failure.entityType, "USER");
  assert.equal(failure.entityId, "usr_target");
  assert.equal(failure.userId, "usr_test");
  assert.equal(failure.reason, "ECONNREFUSED");
  assert.match(failure.occurredAt, /^\d{4}-\d{2}-\d{2}T/);
});

check("the reason never leaks the driver message", () => {
  const [failure] = AuditGap.snapshot().recent;
  assert.doesNotMatch(failure.reason, /ECONNREFUSED 127\.0\.0\.1/);
});

let threw = false;
try {
  await auditLog.log(brokenDb, entry, { throwOnError: true });
} catch {
  threw = true;
}
check("`throwOnError` still throws instead of recording", () => {
  assert.equal(threw, true);
  assert.equal(AuditGap.snapshot().total, 1);
});

for (let i = 0; i < 5; i += 1) await auditLog.log(brokenDb, entry);
check("newest failure is listed first", () => {
  const gap = AuditGap.snapshot();
  assert.equal(gap.total, 6);
  assert.equal(gap.recent.length, 6);
  assert.ok(
    new Date(gap.recent[0].occurredAt) >= new Date(gap.recent[5].occurredAt),
  );
});

AuditGap.reset();
check("a reset clears the counter (what a restart does)", () => {
  assert.equal(AuditGap.snapshot().total, 0);
  assert.equal(AuditGap.snapshot().lastFailureAt, null);
});

if (failures > 0) {
  console.error(`✗ audit gap check failed — ${failures} problem(s)`);
  process.exit(1);
}
console.log("✓ audit gap check OK");