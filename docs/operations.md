# How Courtyard runs

## Request path

The browser loads local fonts and icons and imports the current screen on demand. Fastify serves the static files and same-origin JSON endpoints. A request resolves an opaque cookie to a user, membership, unit and site. The server checks that membership on each authenticated request. A role belongs to a membership, so switching homes rotates the session and can change privileges. Revoking a membership cascades to its sessions. The server stores digests of random invitation codes and cookie tokens. Passwords use scrypt with a random salt.

A building-wide notice inserts one alert for the site. A guest arrival inserts an alert for a single unit. Each membership stores a read position. An open browser subscribes to `/api/alerts/live`. Each web process listens for committed changes over a dedicated PostgreSQL connection, or the equivalent embedded database listener. The stream sends refresh signals scoped to the site, home or gate team. The browser loads content through its authenticated session. Revoking or rotating a session closes its stream. Reconnecting clients fetch current alerts again. Visible tabs fall back to polling every 30 seconds when the stream is unavailable.

Allow streaming through the reverse proxy. Disable response buffering on that route, set the idle timeout above the 20-second heartbeat, and use HTTP/2 for browsers with multiple tabs. Keep the PostgreSQL listener on a dedicated session if using a pooler. Losing the listener interrupts the stream and triggers a reconnect. Alert rows survive a restart. A closed app cannot receive these events.

A sweep runs on startup and every 15 minutes. It reminds residents of bills due within three days, announces events within 24 hours, and advances up to 100 unresolved tickets to the next escalation level per sweep. Defaults are 48, 96 and 168 hours from creation or reopening. Administrators can define one to three steps per category and urgent tickets use half the time. Repeated sweeps use unique source keys or conditional updates. Browser alerts are unsuitable as a sole emergency channel.

The same SQL domain modules run against local PGlite or a PostgreSQL connection pool. Local PGlite is for one process. With PostgreSQL, the browser session and durable records are in the database, allowing multiple web processes to use the same data. A booking locks its facility, checks every requested time range and inserts all weekly occurrences in one transaction. A meter reading locks the unit and uses the previous reading for that kind. A gate check locks its pass and validates the prior state. A billing retry either reuses a pending checkout or conditionally records a single payment. These checks run at the database boundary even if two browsers act simultaneously.

## Configuration

Use process environment variables. The application does not read a dotenv file. Never commit credentials.

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | Dedicated PostgreSQL connection string for normal mode. Configure verified TLS for remote connections. Locally omitted for embedded storage. |
| PGPOOL_MAX | Maximum connections per process, default 12. Reserve one additional session per web process for LISTEN. Budget the sum across all replicas and workers below the database limit. |
| HOST and PORT | Defaults are 127.0.0.1 and 3000. External binding requires PostgreSQL and an HTTPS public URL. Demo binds only to loopback and ignores DATABASE_URL. |
| PUBLIC_URL | Browser-facing origin, for example `https://residents.example.org`, without a trailing slash. HTTPS enables secure cookies. Terminate TLS upstream. |
| TRUST_PROXY | IP address or CIDR of the HTTPS proxy, comma separated for several. Required for external binding, default `loopback`. Login limits use the client address this proxy reports in `X-Forwarded-For`. List only proxies you control, and make sure they append to or replace that header. |
| STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET | Set both in a secret manager alongside PUBLIC_URL to enable hosted card checkout in normal mode. Keep test and live environments separate. |
| BENCH_DATABASE_URL | Disposable PostgreSQL test database with permission to create temporary schemas. Used only by the benchmark. |

Start with one process on a blank database to create tables. Provision each site once. Do not provision again on restart. Startup creates missing tables, adds missing columns and refreshes notification triggers. Run one updated process first, then roll the rest. An upgrade from the first demo schema retained the example accounts, invoices, reservations and tickets. There is no versioned rollback tool. Keep demo and normal storage separate. Back up the database before an upgrade and test restores using a separate instance.

For payment testing, configure the Stripe test webhook at `/api/bills/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.expired`. Preserve the exact body and signature through the proxy. A hosted session is never created in demo mode. The webhook checks the signed event, pending reference, paid state, currency, amount and bill. Test the return path, webhook retry, processor outage and reconciliation before live use. An existing paid invoice cannot be self-cancelled. Refunds, disputes and chargebacks require an external operator workflow.

## Reproducing the measurements

A Windows host ran Node 24.19.0 and a separate PostgreSQL 18.7 process on loopback. `npm run bench` creates a random schema in the disposable database and drops that schema in a finally block. The data includes 200,000 synthetic resident accounts across 200 sites with 1,000 units each, a membership, session, invoice and alert per resident, and a notice per site. Five additional demo accounts support the booking test. A warm-up precedes 4,000 checked HTTP requests split evenly across session, bills, alerts and notices with 40 concurrent clients.

| Run | Requests/s | Median | p95 | p99 | Failed reads |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial | 2,934 | 13 ms | 20 ms | 25 ms | 0 |
| Repeat | 2,629 | 14 ms | 24 ms | 28 ms | 0 |
| Live updates enabled | 2,867 | 12 ms | 24 ms | 27 ms | 0 |

The live-update run also started a second Node process on the same database. It recognized a cookie issued by the first process and received a notification committed by the first process. Across both HTTP servers, 24 requests for overlapping two-hour reservations on three consecutive weeks produced one complete series of three rows, 23 conflicts and zero partial series. The worker and test schema were then closed and removed.

All three runs submitted 32 competing booking requests through Fastify injection with the PostgreSQL pool. Each produced one success and 31 conflicts. The read measurements include local HTTP and JSON processing. The separate race uses in-process requests. Neither test establishes a production SLA or 200,000 concurrent users. The workload excludes WAN latency, TLS, concurrent password hashing, payment providers, large photos, long histories and sustained mixed writes.

## Before a large residential rollout

1. Run a controlled pilot with test identities. Validate membership approval, account recovery, move-out revocation, gate procedures and privacy requirements. A QR lookup still requires a guard to verify the visitor. Obtain independent security and privacy review before real resident data.
2. Put an HTTPS proxy in front of the service. Configure distributed rate limits and request-size controls at the trusted edge. The built-in login and registration limits are process-local. Add MFA for privileged users and manage credentials outside Git.
3. Add versioned migrations, automated backups, restore drills, audit retention and monitoring for pool wait time, slow queries, failed events and payment discrepancies. Verify day boundaries for UTC reservation times and the configured database timezone.
4. Most lists show only recent records. Add cursor pagination and searchable historical exports before large communities rely on complete statements or archives. PDF and image uploads have size and file-type checks only. Scan files for malware and move photos and documents from database fields to access-controlled object storage with content processing and retention rules. Validate every read against the active membership.
5. Avoid running identical large sweeps on every replica at scale. Use scheduled workers, durable queues, retry limits and an outbox for externally delivered alerts. Add redundant notification channels and confirm delivery before using emergency workflows.
6. Replay a realistic workload at planned peak concurrency and during restarts. Test socket capacity, memory per connection, building-wide notification bursts and reconnect storms. If streaming fails for 100,000 visible tabs, fallback polling alone averages about 3,333 requests per second. Scale the web tier, database and notification delivery separately.
