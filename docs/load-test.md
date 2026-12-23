# Live timetable performance

## Repeat the workload

From the repository root, use Node 24, a C++17 compiler, and k6 on your PATH. Alternatively, set `K6_BIN` to the executable or place it at `build/k6` (`build/k6.exe` on Windows).

```sh
npm ci
npm run load:test
```

The [launcher](../scripts/load-test.ts) creates a temporary PostgreSQL database and an Express server on a random loopback port. It creates synthetic users and a matching plan with 500 scheduled students. Each virtual user gets a separate short-lived session. The runner closes the server and removes the temporary database when the test finishes.

The [k6 scenario](../load/interviews.js) runs one owner and seven viewers for 15 seconds. Each requests `GET /api/drives/{id}/interviews`, checks authorization, drive version, appointment count and the first appointment's status, then sleeps for 250 ms. The run fails on any failed check, HTTP failure or p95 request time of 250 ms or more. The delay caps the request rate, so this is a test of response time under concurrent reads. It does not measure maximum throughput, WebSocket fan-out, login speed or the time to solve the matching problem.

## Local results

MacBook Air, Apple silicon, Node 24.14.0, local PostgreSQL, k6 2.4.0. Each pair exercised the original application at `089315b` first and then the updated application, with the same launcher, dependency installation, native solver and synthetic inputs. Each run started with a fresh database. No live campus records were involved.

| Pair | Previous p95 | Updated p95 | Previous requests | Updated requests |
| --- | ---: | ---: | ---: | ---: |
| 1 | 19.42 ms | 14.92 ms | 456 | 464 |
| 2, elapsed time anomaly | 18.90 ms | 18.19 ms | 456 | 456 |
| 3 | 19.28 ms | 17.19 ms | 456 | 464 |
| 4, repeat | 19.29 ms | 15.72 ms | 456 | 464 |

All HTTP requests and response checks passed. The updated run in pair 2 reported 456 requests at 2.46 requests/s, implying roughly 185 seconds elapsed for the configured 15-second run. We repeated the entire pair and excluded pair 2 from the timing comparison. Across pairs 1, 3 and 4 the median of the per-run p95 values fell from **19.29 ms to 15.72 ms**. Each p95 is the time within which 95% of requests finished. These short local trials are sensitive to background activity and provide no production capacity guarantee.

## Query and indexes

[The live read](../backend/drives.ts) previously loaded each student and a nested list of optimized assignments. It now reads only the optimized assignments for the requested drive with one parameterized query. The same statement checks owner or membership access and reads the version. A left join gives an authorized empty drive a version and an empty list. An unauthorized request receives a 404. The existing assignment primary key begins with `driveId, strategy`, so this query needs no duplicate index.

The [migration](../prisma/migrations/202612250001_audit_and_indexes/migration.sql) adds two PostgreSQL B-tree indexes for other queries. The live endpoint timings above include the new request limits and query rewrite. They do not quantify the effect of these two indexes.

| Index | Purpose |
| --- | --- |
| `Student_linked_drive_idx` | Find students with issued logins before replacing a roster or deleting a drive. The partial index excludes all unlinked records. |
| `AuditEvent_ownerId_createdAt_id_idx` | Fetch the newest activity for an owner in descending timestamp and ID order. The ID breaks timestamp ties during pagination. |

We checked both with `EXPLAIN (ANALYZE, BUFFERS)` in the disposable PostgreSQL 17 Compose environment. PostgreSQL chose the partial index for a drive with 1,921 students and no linked accounts, and the history index for a page of 21 rows out of 5,001 events. The extra row tells the API whether another page exists. The optimizer can choose a sequential scan for smaller tables or different data distributions.
