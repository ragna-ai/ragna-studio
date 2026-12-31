---
type: reference
---

# Transactional outbox: best practices (2026-12-04)

Research note for making the knowledge outbox (#517) a shared mechanism, and input for #530. It
compares common practice with `knowledge_outbox` as built in #517. Decisions are recorded at the
end once Sven picks.

## The problem

A feature writes to Postgres and then queues a BullMQ job in Redis. The two systems share no
transaction:

- **Enqueue after commit:** a process that stops between commit and `queue.add()` loses the job.
  A test with 20 orders lost 4 jobs this way, against 0 with an outbox (dev.to/shubhradev).
- **Enqueue before commit:** the worker can pick up the job before the row is visible, or the
  transaction rolls back and the job points at nothing.
- **BullMQ 6 on its Postgres backend doesn't help:** its backend interface exposes no connection
  or transaction, so `queue.add()` still runs outside the caller's transaction.

The outbox stores the job in the caller's transaction. A relay sends it to the queue afterwards.

## Common practice

**Table.** One row per message: an id, a routing key (topic, or queue and job name), a jsonb
payload, `created_at` and `published_at`. Debezium's outbox router uses `id`, `aggregatetype`,
`aggregateid`, `type` and `payload`. A partial index on unpublished rows keeps the relay query
cheap as the table grows.

**Relay (polling publisher).**

- Claim a batch with `SELECT ... WHERE published_at IS NULL ORDER BY id LIMIT n FOR UPDATE SKIP
  LOCKED`, so several relays (API instances, worker replicas) never take the same rows.
- Publish, mark the batch published in one `UPDATE ... WHERE id = ANY(...)`, commit.
- Select unpublished rows; never read past a "last seen id". A transaction that commits late
  would be skipped.
- Retries with backoff use an `available_at` column.
- Delivery is at least once: a crash after publish and before the mark sends again.

**Idempotency.** Use a stable BullMQ `jobId` derived from the outbox row id, so a second send is
ignored. This only works while BullMQ still holds the job: `removeOnComplete: true` deletes it
at once, and a later add with the same id runs again. Prefer an age-based `removeOnComplete`
(e.g. 24 hours). Consumers stay idempotent anyway. BullMQ ids must not contain `:`.

**Latency.** Either poll, add `LISTEN`/`NOTIFY` (Postgres sends a notification only on commit),
or relay right after commit as a fast path with polling as the fallback.

**Cleanup.** Published rows are deleted by a daily job in batches, kept somewhat longer than the
BullMQ retention (e.g. seven days) so a job can be traced to its row.

**Monitoring.** One alert on the age of the oldest unpublished row.

**Poison rows.** Sources rarely cover them. A row that the queue always rejects (we hit this with
an invalid `jobId`) must not block the batch: send rows on their own after a batch failure, count
attempts, keep the last error, and stop retrying after a cap.

**Polling or CDC.** Change data capture (Debezium) removes polling but needs Kafka Connect and a
replication slot. The common advice is to start with polling.

**One table or one per module.** A modular monolith with one database often uses one shared
platform table and one worker. Per-module tables fit when modules will move to their own
databases or services. RAGNA Studio is one database and one worker app.

**Alternative.** A Postgres-backed queue that shares the caller's connection (graphile-worker,
pg-boss) enqueues inside the transaction and needs no outbox, at a lower throughput (about 500
jobs/s against about 5,000 for BullMQ in one comparison). Not considered here: the repo runs on
BullMQ.

## Compared with knowledge_outbox (#517)

| Practice                          | `knowledge_outbox`                                         |
| --------------------------------- | ---------------------------------------------------------- |
| Write in the caller's transaction | yes                                                        |
| Fast path plus polling fallback   | yes: API relays after commit, worker cron every 30 seconds |
| Claim with `SKIP LOCKED`          | no: plain select, so concurrent relays can send twice      |
| Partial index on unsent rows      | no: full index on `processed_at`                           |
| Stable `jobId` per row            | only for `remove`; `ingest` uses BullMQ deduplication      |
| Poison row isolation              | no: one bad row failed the whole `addBulk`                 |
| Attempt cap and last error        | counts attempts, no cap, no error kept                     |
| Cleanup of sent rows              | no: rows are kept forever                                  |
| Generic routing                   | no: knowledge-only columns and relay                       |

## Sources

- [microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- [Debezium: Outbox event router](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)
- [Saved to Postgres, never queued: the transactional outbox for Node](https://dev.to/quietkernel/saved-to-postgres-never-queued-the-transactional-outbox-for-node-jof)
- [Reliable background jobs in Node.js with BullMQ](https://dev.to/shubhradev/reliable-background-jobs-in-nodejs-with-bullmq-paid-twice-still-no-cake-18il)
- [The transactional outbox pattern in Postgres and NestJS](https://dev.to/ahmed_mahmoud360/the-transactional-outbox-pattern-in-postgres-and-nestjs-ending-dual-writes-between-your-database-2kkf)
- [Transactional outbox pattern in PostgreSQL](https://www.matthewswong.com/en/blog/transactional-outbox-pattern-postgres/)
- [Design a transactional outbox and relay processor](https://chiraghasija.cc/posts/design-transactional-outbox-relay-processor-system-design/)
- [Modular monolith: dependencies and communication between modules](https://binaryigor.com/modular-monolith-dependencies-and-communication.html)
- [Postgres job queue: SKIP LOCKED vs pg-boss vs BullMQ](https://fabwaseem.com/blog/postgres-job-queue-pg-boss-vs-bullmq)
- [linea-org/linea #118: transactional outbox and deterministic BullMQ dispatch](https://github.com/linea-org/linea/issues/118)

## Decided (2026-12-04, with Sven)

- One generic table, `job_outbox`, for every feature. Rows hold ready-built BullMQ jobs (queue, job
  name, data, options), not domain events.
- `enqueueInTx(tx, queueName, job)` in `@repo/queue` writes a job in the caller's transaction.
  `@repo/queue` depends on `@repo/database` for it, never the other way. `@repo/database` holds
  only the table, a plain job row type and repository functions. Repositories that run their own
  transaction take ready-built jobs as an argument, so the persistence layer never imports BullMQ.
- One relay for all queues: claim with `FOR UPDATE SKIP LOCKED`, `addBulk` per queue with a
  row-by-row fallback, attempts with backoff and `last_error`, dead after 10 attempts, a stable
  `outbox-<rowId>` job id unless the job sets its own. API fast path after commit, worker cron
  every 30 seconds.
- Sent rows are deleted after 7 days. A warning logs when the oldest unsent row is older than 10
  minutes.
- Knowledge moves onto it in #517; `knowledge_outbox` is dropped by a new migration in the same
  release. #530 can use it for the workspace cleanup.
