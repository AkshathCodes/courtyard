# Courtyard

A self-hosted, MIT-licensed web app for homeowners, apartment associations, gate teams and maintenance staff. Residents can see who is arriving, pay dues, book shared spaces, report repairs and talk to neighbors. The same installation handles the guard, office and helpdesk sides of those requests.

![Courtyard resident dashboard with example data](docs/dashboard.png)

## Run the demo

Install Node.js 24 or later. No external service, database account or card is needed.

```sh
git clone https://github.com/AkshathCodes/courtyard.git
cd courtyard
npm ci
npm run demo
```

Open [Courtyard on localhost](http://127.0.0.1:3000). The first visit opens Mira's fictional home. Use the account menu to switch roles or residences. The demo listens on loopback, uses a separate embedded database under `.data/demo` and only simulates payments. Use synthetic data.

**Cost and privacy.** After package installation, the demo uses this computer for the web server, database, QR codes, fonts, icons, photo storage and live alerts. It needs no API keys, subscription, hosted database, payment processor or cloud account. The Chrome test rejects external browser requests. To operate locally with real accounts, use the empty installation below and leave Stripe credentials unset. Bank transfers happen outside Courtyard. The app records claims and approvals only. Hosting, hardware, network access and real payment processing can have separate costs. The local benchmark is no estimate of free hosting capacity.

**Try one complete visit.** As a resident, open Gate and create a preapproval for a guest arriving now. Switch to the guard in the account menu, find the guest and check them in. Switch back to Mira and open the bell to see the arrival. The guard can check the guest out later. To test a walk-in live, open a second browser profile as the guard and register a visitor for A-402. With Gate open in both profiles, approve the request as Mira and record the arrival as the guard.

## What works

| Area | Resident actions | Other roles |
| --- | --- | --- |
| [Gate](docs/gate.md) | Approve live arrivals, cancel visitor QR passes, collect parcels, review attendance and authorize material releases | Record walk-ins, inspect passes, log entry, exit and attendance |
| [Vehicles and facilities](docs/amenities.md) | Lock vehicle access, inspect movements, book up to six hours at a time for up to twelve weeks | Log vehicle movement and school bus alerts, configure fees, approve requests and vehicles |
| [Bills](docs/bills.md) | Review usage and invoices, report bank transfers, use demo payments or configured Stripe Checkout and print receipts | Set meter rates, review the ledger, verify transfers and issue charges |
| [Help](docs/help.md) | Open a request from a facility QR, mark it urgent, attach photos, comment, rate a fix or request a local service | Assign and resolve tickets, set category escalation schedules, manage providers and service orders |
| [Community](docs/community.md) | Share photos with neighbors or group members, reply, vote, RSVP, download PDFs and browse classifieds | Post notices and urgent updates, manage events and committee tasks |
| [Household](docs/core.md) | Switch homes, invite household members, opt into the directory | Add units, invite role-specific accounts and revoke memberships |

See the [research and feature comparison](docs/research.md) for original product links, six open-source references and the differences from ANACITY. Courtyard is independent and unaffiliated. It is a working web implementation with a local demo. Physical access control, native push/SMS, regional banking and ERP integrations remain outside this release.

## Start an empty installation

Run these commands in the same project directory. The first command provisions a **new community** and prints its private single-use admin code. Use a real address you control in place of the example.

```sh
node server.js provision "Juniper Court" "Office" admin@example.org
npm start
```

Open the site and choose **Join your residence**. Enter the code, the same email and a password of 12–128 characters. Codes expire after 48 hours. Create units and issue invitations from Household. An existing account can accept another invitation using its existing password after signing out. Never publish invitation codes.

Without `DATABASE_URL`, this installation persists under `.data/local`. For a shared environment, set `DATABASE_URL` to a dedicated PostgreSQL database before provisioning and starting. See [architecture, configuration and validation](docs/operations.md) before connecting real users or a merchant account.

## Verify

```sh
npm test
npx playwright install chromium
npm run browser
```

The browser test uses installed Chrome on Windows if available, otherwise Playwright Chromium. Both test commands use temporary local databases. The [PostgreSQL benchmark](scripts/bench.js) requires a separate disposable database. With `BENCH_DATABASE_URL` set, run `npm run bench`.

[MIT license](LICENSE). Third-party packages, fonts and icons retain their own licenses.
