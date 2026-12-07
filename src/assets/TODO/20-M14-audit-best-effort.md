# M14 · `audit_logs` are best-effort, and the dashboard reads them back as truth

| Meter | Value |
|---|---|
| Impact | 3 |
| Likelihood | 3 |
| **Risk Score** | **9 — P3 border** |
| Source | `Brainstorming/edge-case-report-crafti-nagma.md` |

## Problem

Every route wraps `auditLog.log` in `try {} catch {}` ("audit must never break the response"). Good for uptime, bad for compliance: a role change with no audit row is indistinguishable from no role change.

The dashboard and `/admin/audit-logs` present the gap as fact.

## Files of record

- `auditLog` service
- `/admin/audit-logs` page

## Fix

On audit failure, surface an explicit gap (counter / "N events unrecorded") instead of a silently complete log; consider a durable queue for security-relevant events (role, settings, deletion).
