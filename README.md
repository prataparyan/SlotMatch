# SlotMatch

**[Try the demo without signing in](https://slotmatch-demo.fancyrobin8192.chatgpt.site)** · **[Open the live app](https://slotmatch-u7ax.onrender.com)** · [API docs](https://slotmatch-u7ax.onrender.com/api/docs) · [Run locally](#run-locally)

SlotMatch helps college placement teams schedule interviews across companies. Import a shortlist and interviewer availability from Excel or CSV, preview the timetable and publish it. Students can register later and see their own interviews across companies.

**How much does matching matter?** On a [synthetic benchmark](scripts/benchmark.ts) with 1,000 students and 1,000 slots, Hopcroft–Karp scheduled **971 students** versus **827** for greedy first-fit. That's **144 more interviews** at the median across 15 seeded student orders. Run `npm run benchmark` to reproduce the comparison.

## Try it in one minute

1. In the [interactive demo](https://slotmatch-demo.fancyrobin8192.chatgpt.site), select **Gain over greedy**. With the same slots, first-fit schedules 15 of 21 students and maximum matching schedules 19.
2. Close the comparison and choose **Simulate changes**. Preview the two extra slots, then **Apply changes** to schedule all 21. Open **Analytics** to check the updated coverage.
3. In **Algorithm Lab**, select **Greedy trap**. Choose **Hopcroft–Karp → Show reroute** to see how moving one student frees the only slot another student can attend.

The demo runs in one browser tab. **Reset demo** restores the sample. The live app uses persistent campus databases. Only use an account or roster entry assigned to you.

**Use synthetic data only.** In the full app, student registration checks a name and enrollment ID. Anyone who knows both could claim an unregistered record. Verify identity through a college-controlled channel and restrict organizer registration before using real records. Email and OTP verification are disabled.

## Light and dark mode

Open the [live app](https://slotmatch-u7ax.onrender.com) and select the **moon** in the top-right corner to try dark mode before signing in. Select the **sun** to switch back. The same button works on the student dashboard, staff pages, placement analytics and Algorithm Lab. Switching themes keeps your current page and any unfinished form entries.

SlotMatch starts in light mode. Your browser remembers the [theme preference](src/ThemeToggle.tsx) in `localStorage` and syncs it across tabs on the same site. If browser storage is blocked, the switch still works until you reload.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/preview-dark.png">
  <img src="docs/preview.png" alt="Sample timetable with 19 of 21 students scheduled and two recommended slots that would clear the waitlist.">
</picture>

View the timetable in [light mode](docs/preview.png) or [dark mode](docs/preview-dark.png).

## What placement teams can do

| Task | How SlotMatch handles it |
| --- | --- |
| [Prevent double bookings](#cross-company-scheduling) | Check each student's interviews across companies and dates, including a configurable break. A stale preview must be refreshed before saving. |
| [Handle a cancellation](#preview-a-schedule-change) | Maximize the number of interviews, then preserve as many existing appointments as possible. Review who moves or joins the waitlist before confirming. |
| [Reduce the waitlist](#plan-extra-interview-slots) | Identify bottlenecks by topic and time. Simulate extra slots to see exactly how many more students can attend. |
| [Run interviews live](#run-interviews-live) | Students check in, staff report delays and mark interviews complete, and affected dashboards refresh through Socket.IO. |
| [Compare drives](#placement-analytics) | Track shortlisting, completion, utilization, cancellations and peak hours. Compare two saved drives or export the report as CSV. |
| [Explain a match](#algorithm-lab) | Step through breadth-first and depth-first searches to see how an augmenting path lets one more student attend. |
| [Keep campuses separate](#hosted-campuses) | Each college has its own PostgreSQL database, role, accounts, sessions and audit history. |

## Architecture

The live deployment serves the React app, Express API and Socket.IO from one HTTPS origin on Render. The server selects a campus at sign-in and checks the session in that campus's database on subsequent requests.

```mermaid
flowchart TD
    UI["React + TypeScript<br/>Staff and student views"]
    API["Render · Docker<br/>Node.js + Express"]
    Match["Scheduler<br/>Availability and conflicts"]
    Solver["C++17 solver<br/>Hopcroft–Karp<br/>Min-cost max-flow"]
    DB["Prisma<br/>One client per campus"]
    Live["Socket.IO"]
    N[("JIIT Noida<br/>Neon Postgres")]
    S[("JUIT Solan<br/>Neon Postgres")]
    G[("JUIT Guna<br/>Neon Postgres")]

    UI <-->|"HTTPS"| API
    API <-->|"Preview or confirm"| Match
    Match -->|"Graph"| Solver
    Solver -->|"Two plans"| Match
    API <-->|"Transactions"| DB
    DB <--> N
    DB <--> S
    DB <--> G
    API -->|"After commit"| Live
    Live -.->|"Refresh signal"| UI
```

1. **Preview.** The [scheduler](schedule.ts) filters candidate pairs against [existing company interviews](backend/calendar.ts) and the required break. The [C++ solver](cpp/solver.cpp) maximizes bookings. On edits it also minimizes disruption. A preview leaves the saved timetable unchanged.
2. **Confirm.** The [API](backend/api.ts) checks the saved versions and commits the timetable and audit event together. A stale edit returns HTTP 409. The [hosted database checks](backend/hostedCampuses.ts) reject a campus role that can connect to another campus database.
3. **Refresh.** [Socket.IO](backend/realtime.ts) signals affected clients after commit. Clients fetch their authorized view over HTTP. The signal contains no student records.

### How the public demo works

The public demo is a separate static site. After a UI change, rebuild and publish `build/demo/` separately from the Render deployment.

The [demo](src/demo) runs the same C++ solver in the browser via WebAssembly. Analytics compares the editable drive with a fixed synthetic drive. For sign-in, spreadsheet uploads, persistent storage and live updates across devices, use the [full app](https://slotmatch-u7ax.onrender.com) or [run a local copy](#run-locally).

To rebuild the static site, run `npm ci`, put [Emscripten](https://emscripten.org/docs/getting_started/downloads.html) on your path (`em++`, tested with 7.0.5), then run `npm run build:demo`. Serve only `build/demo/` at the site root over HTTPS or localhost. The browser build needs no database connection.

## Run locally

Use Node.js 24, npm and a C++17 compiler. Use Apple's command line tools on macOS, g++ on Linux or MinGW-w64 on Windows. The compiler command defaults to `c++`. Set `CXX` to the compiler executable if needed. Run as a regular user with npm install scripts enabled.

```sh
npm ci
npm start
```

Open [localhost:4210](http://localhost:4210) and select **Create an account**. Pick a username with 3–32 letters, digits or underscores and a password with 10–128 characters. Your first drive contains sample data. There is no email or password recovery flow.

By default, the app starts a local PostgreSQL server on loopback, applies [migrations](prisma/migrations) and stores data in `.slotmatch/pgdata`. No separate database installation is needed. Keep the entire `.slotmatch/` directory private. It holds the database and its generated password. Deleting it removes local accounts and schedules. Export your student and slot CSVs to keep a portable copy of a roster.

**Upgrading from the browser-only version?** Stop the old server, run the commands above and sign in using the same browser profile, hostname and port. If an edited drive is available, choose **Review import** → **Import browser drive**. This creates a separate drive under your account and preserves the original browser copy.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Compile C++ and serve with Vite for frontend editing |
| `npm run typecheck` | Generate the Prisma client and check the frontend, backend and scripts with strict TypeScript |
| `npm test` | Check types and run the solver, import and API tests with temporary PostgreSQL databases |
| `npm run benchmark` | Compare algorithms across reproducible student orders |
| `npm run load:test` | Run a k6 test with eight authenticated users against a disposable PostgreSQL database |
| `npm run build` | Check types, compile C++ and build the production UI |
| `npm run serve` | Run an existing build |
| `npm run start:neon` | Build and run against the three hosted databases in a private [campus configuration](#hosted-campuses) |

Vite builds the React components from `.tsx`. Node runs the server and scripts directly from `.ts` using type stripping. Run `npm run typecheck` to check types without rebuilding the UI. The JavaScript integration tests exercise these same modules, including requests with intentionally invalid input.

Restart after editing C++ or server files. The server binds to loopback by default. If port 4210 is busy, stop the previous process in its terminal or set `PORT` to a free port.

## Run with Docker Compose

With Docker and Compose installed, generate two private passwords **once** in the project folder. The following command leaves an existing `.env.docker` file untouched. Keep this ignored file for future restarts.

```sh
(
  umask 077
  if [ ! -e .env.docker ]; then
    {
      echo "POSTGRES_ADMIN_PASSWORD=$(openssl rand -hex 24)"
      echo "SLOTMATCH_DB_PASSWORD=$(openssl rand -hex 24)"
    } > .env.docker
  fi
)
docker compose --env-file .env.docker up --build --wait
```

Open [SlotMatch on port 4211](http://127.0.0.1:4211) and create a **new test account**. Compose runs one standalone database in a named volume. The local campus databases, logins and files stay separate. Use a different browser profile if you already have a session on the same hostname, since cookies span ports.

The [multi-stage image](Dockerfile) builds the React app and C++17 solver, then runs Node as a non-root user. PostgreSQL stays on the internal network. The app uses its own database role, runs migrations and checks database connectivity at [the health endpoint](http://127.0.0.1:4211/api/health). Set `SLOTMATCH_PORT` to choose another port. Stop the stack with `docker compose --env-file .env.docker down`. Keep the volume to retain data. Avoid `down --volumes` unless you intend to erase that deployment.

## Try a college placement drive

Use a fresh local or Docker Compose database for this walkthrough. The hosted app already has one college per database and disables college creation.

1. Sign in as an organizer. Open **College → Try 100 students**. The app creates a sample college with a unique code and two companies. Note the college code.
2. In **Company A**, select the counts to filter 100 records down to 90 eligible students, 50 applicants and 45 shortlisted students. All 45 have a slot in this example. Open the timetable to inspect the matching.
3. In a private browser window choose **Register as a student**. Select the same college, enter enrollment ID `20` and name `Aryan Singh`, then choose **Check my details** and create a password. Company A and Company B already have interviews for this student.
4. On return, use **Student sign in** with the college, full name and password. If names are duplicated, select **Use enrollment ID instead**. Keep the dashboard open to receive live updates to applications and assignments.

![College placements and roster](docs/college.png)

### Placement analytics

As the college owner, open **College → Analytics**. Select a company or individual drive to narrow the charts and **Export CSV**. Eligibility always refers to the current campus roster. An applicant who applies to three drives contributes three applications. The charts combine counts before calculating percentages, so large and small drives have the correct weight.

![Placement analytics with synthetic applications, interview hours and capacity recommendations](docs/analytics.png)

| Metric | Calculation |
| --- | --- |
| Shortlisting rate | Shortlisted applications divided by all applications |
| Scheduling efficiency | Scheduled interviews divided by shortlisted applications |
| Interview completion | Interviews marked completed divided by scheduled interviews |
| Interviewer utilization | Booked slots divided by active slots, with individual results per drive |
| Cancellation rate | Currently inactive slots divided by all saved slots. Restoring a slot clears its cancellation |
| Peak hours | Number of published bookings by start hour across all selected interview days. Ties are shown together |

A dash indicates that the denominator is zero. Only the optimized timetable counts toward bookings. For **Additional slots required**, select a waitlisted drive to run the existing capacity planner. It separates extra staffing from rematching opportunities, availability conflicts and scheduling limits. Open the timetable to simulate and confirm changes.

Use **Compare drives** to compare any two saved company drives, ordered by interview date. Changes in rates are in percentage points. Each drive contributes its latest saved state. Previous sheet revisions and deleted drives are excluded. Keep past drives if you need them for comparisons.

The [analytics endpoint](backend/analytics.ts) checks ownership and reads roster, application and interview counts in one PostgreSQL snapshot. The report excludes student identities. [Tests](test/analytics.test.mjs) cover repeated applicants, multiday interviews, tied peaks, conflicting availability, cancelled slots and live completions.

### Three independent demo colleges

Student registration uses college rosters. Importing a standalone timetable does not create a college. To install the three examples on a new demo database, create an organizer account, stop the local server, then run `npm run setup:colleges -- your_username` and `npm start`. Use your existing organizer username. Setup adds missing campuses in one transaction and preserves existing rosters and claimed accounts.

| College | College code | Demo student | Enrollment ID |
| --- | --- | --- | --- |
| JIIT Noida | JIIT-NOIDA | Aryan Singh | 20 |
| JUIT Solan | JUIT-SOLAN | Aditi Verma | 120 |
| JUIT Guna | JUIT-GUNA | Naman Joshi | 220 |

Each [example workbook](examples/colleges) belongs to one campus and has a separate interview slot file. Under **College**, switch to the intended campus before choosing **Update roster** or **Add company**. Use the campus-specific download beside each file picker. Each file must contain one worksheet and a matching `college_code` on every row, including application and slot rows. Wrong or mixed codes reject the entire upload. Eligibility, student accounts, employers and schedules stay scoped to the selected college. The setup uses synthetic data and email verification remains off.

### Separate local databases and owners

For the three-campus demo, create the three rosters above and stop the local server. Run `npm run split:colleges -- your_username /absolute/path/to/new-private-folder` once, then `npm start`. The migration requires the existing owner of all three colleges, no extra organizers and no shared drives. It preserves student logins and verifies the copied data before switching databases. Everyone signs in again after the switch.

| Campus | Owner username | PostgreSQL database |
| --- | --- | --- |
| JIIT Noida | `noida_owner` | `slotmatch_noida` |
| JUIT Guna | `guna_owner` | `slotmatch_guna` |
| JUIT Solan | `solan_owner` | `slotmatch_solan` |

Username sign-in, student sign-in and student registration all show **JIIT Noida**. The [display label](src/collegeDirectory.ts) preserves the college's full name and the `JIIT-NOIDA` code used in imports.

Noida keeps the original organizer password and standalone drives. Guna and Solan get independent random passwords saved in separate files in the new private folder. Move those credentials to a password manager and remove the files. Never commit credentials or database files.

Each database has its own PostgreSQL role, users, sessions, students, drives and assignments. They run on one local PostgreSQL instance. The shared entry page lists the three campus names. After sign-in, the selected database verifies the session on every request. College management is limited to that campus, and sharing is local to its own accounts.

The active cluster is in `.slotmatch/campuses/`. Keep `.slotmatch/campuses.enabled` with it. The previous `.slotmatch/pgdata/` is an offline snapshot and receives no further changes. The split command migrates local data only. See [hosted campuses](#hosted-campuses) for separate remote databases.

### Import your own sheets

**College → Add a college** accepts a CSV or the first worksheet in an XLSX file. Each upload supports up to 2,000 rows and 1 MB per file. Download examples next to each file chooser. Use one record per enrollment ID, text cells for IDs with leading zeroes, and half-hour times such as `09:00` and `09:30`.

| Sheet | Columns |
| --- | --- |
| Master roster | `enrollment_id`, `name`, `eligible` (Yes or No), optional `email` |
| Applications for auto-match | `enrollment_id`, `status`, `topic`, `available_times` (separate times with a vertical bar) |
| Slots for auto-match | `slot_id`, `mentor_id`, `topic`, `start_time`, optional `interview_date` and `active` |
| Applications with fixed allocations | `enrollment_id`, `status`, `topic`, `mentor_id`, `start_time`, optional `interview_date` |

- Choose **Add company**. Use **Auto-match** for a shortlist plus mentor slots, or **Already allocated** to keep a company's exact mentor and time for each shortlisted ID. Preview the calendar check before confirming.
- One application row represents one applicant. Use **Applied**, **Shortlisted** or **Not shortlisted**. A blank status means Shortlisted. Only shortlisted rows need an interview topic and scheduling fields. Ineligible or unknown IDs reject the whole application upload. Eligible students omitted from a company sheet see **Not applied**.
- **Update roster** adds new IDs and updates eligibility and email. Omitting a student keeps their record. Existing IDs cannot be reassigned to different names. Remove a student's applications before marking them ineligible.
- **Update sheet** replaces the selected drive's applications and timetable after confirmation. Only the college owner can manage these sheets. Drive coordinators can adjust availability in auto-matched timetables. Fixed assignments change only through sheet replacement.
- Enrollment IDs are scoped to a college. Matching ignores case and normalizes surrounding and repeated spaces. The server checks the roster again when setting the password. A conditional database update lets only one concurrent signup claim an enrollment. The [college tests](test/college.test.mjs) exercise these checks.

### Cross-company scheduling

In **College → Cross-company scheduling**, the owner can set a minimum break of 0 to 180 minutes. The default is zero. Each interview lasts 30 minutes, with starts on the hour or half hour in campus local time. Breaks also apply across midnight. SlotMatch rejects a longer break if it would put existing bookings in conflict.

1. Set a **Default interview date** under **Add company** or **Update sheet**. For a multi-day drive, use `interview_date` (YYYY-MM-DD) on slot rows or fixed allocations. Row dates override the default. You may omit the default when all slots have dates. Give every slot a unique ID across the drive.
2. In `available_times`, use `10:00|11:00` for every interview day or `2027-03-12 10:00|2027-03-13 11:00` for specific dates. You can combine both formats.
3. Review the preview. If enrollment 20 has an interview at 10:00 and the break is 30 minutes, the next possible start that day is 11:00. Auto-match excludes conflicting options and shows the selected alternative or waitlists the student. A clashing fixed allocation blocks saving. A suggested calendar opening still needs the student and interviewer to confirm availability.
4. To retry after another company releases a slot, open the auto-matched drive and choose **Review matches**. Other companies' published interviews stay in place.

Existing undated company bookings reserve their time every day until dated. For a single-day drive, choose **Update sheet**, pick the date and select **Use the saved applications and slots on this date**. Check date-specific availability in the preview. Existing conflicts appear in **College** for review. Standalone drives and other colleges have separate schedules.

The [calendar](backend/calendar.ts) groups published assignments by enrollment ID and searches sorted start times before either matching algorithm runs. A sweep checks existing bookings. Each timetable save checks the college version inside a PostgreSQL transaction. Concurrent changes invalidate the older preview with HTTP 409. Refresh and preview again.

## Saving and sharing drives

Use **My drives** to switch drives, create a blank drive or sign out. To try sharing, have a second user register on the same app instance in a separate browser profile. Choose **Share** and enter their username.

| Role | View and export | Edit and rematch | Manage access |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Coordinator | Yes | Yes | No |
| Viewer | Yes | No | No |

The [schema](prisma/schema.prisma) connects users to drives through ownership or membership. Each drive has its own students, mentors and slots. Unique constraints prevent assigning a student or slot twice within a matching strategy. Each edit saves the roster and both plans in one transaction. If two editors submit the same drive version, one succeeds and the other receives an HTTP 409. Select **Reload latest** before applying the second edit again.

Passwords are hashed with scrypt. Sessions use a seven-day HttpOnly cookie and a token digest in PostgreSQL. For demos, use synthetic student data.

### Preview a schedule change

Owners and coordinators can edit student availability, add or remove slots, or cancel and restore a mentor's sessions. Select **Preview changes** or **Preview cancellation** to see how the proposed timetable compares with the optimized schedule students currently see. The preview lists current and proposed appointments, including newly waitlisted students and anyone leaving the roster. **Back** returns to the edit without saving. **Confirm changes** recomputes the schedule against the same drive version and saves it atomically. If another editor saved first, reload and review again.

To try it on the original sample, open **Mentors → Kabir Sethi → DSA · 9:30 AM → Preview cancellation**. Coverage drops from 19 to 18. Vikram moves to the waitlist and all 18 remaining appointments stay in place. You can also preview an undo, a standalone sheet import or a company sheet replacement. A fixed company sheet always uses its supplied allocations. A change of interview date counts as a move for every continuing appointment.

### Plan extra interview slots

Open an auto-matched drive as its owner. **Schedule → Optimized** shows **Scheduling recommendations** when students are waiting. For a quick demo, choose **My drives → Create sample drive**.

1. Expand **Why these slots?** to see which students compete for the same limited times. In the sample, three DSA students can use only two existing slots at 10:00 and 10:30 AM. Web has the same shortage.
2. Select **Simulate changes**. Change times, switch between the drive's dates or uncheck individual slots. The preview reruns the scheduler and shows the affected students. **Back** discards the simulation.
3. Confirm availability with the interviewers and enter their names. Each selected slot must increase coverage. A single interviewer can cover different times within a drive. **Apply changes** rechecks the plan and saves it. Use **Undo last edit** to preview a reversal.

| Extra slots on the sample drive | Scheduled | Waiting |
| --- | ---: | ---: |
| None | 19/21 | 2 |
| DSA at 9 AM | 19/21 | 2 |
| DSA at 10 AM | 20/21 | 1 |
| DSA and Web at 10 AM | 21/21 | 0 |

The [planner](backend/capacity.ts) starts with a maximum matching. It follows alternating paths from waitlisted students through compatible slots to their assigned students to explain each shortage. One extra 30-minute slot can schedule at most one more student. Each recommended slot has a distinct waiting student who can use it directly, so the projected gains also hold for a subset of the original recommendations. The planner spreads slots across times when possible. It does not optimize interviewer headcount.

For a company drive, the planner checks the current college calendar and minimum break before recommending capacity. It identifies gains from rematching alone and flags students who need different availability. A changed drive or calendar invalidates the preview. The planner uses existing interview days and respects the 2,000-slot and 500,000-pair limits. Fixed allocations stay under **College → Update sheet**.

### Run interviews live

1. As an owner or coordinator, open **Schedule → Optimized**. For a college drive, select the company under **College** and click **Open timetable**. The bar above the timetable counts students checked in, interviews in progress and completed interviews. Viewers can follow the status.
2. In a separate browser profile or private window, sign in as a scheduled student. Choose **Check in** beside the appointment when ready. The organizer sees **Checked in** on that student's card. Check-in is available for any scheduled appointment, including a future date.
3. Open the booked slot as the organizer. Enter 1–180 minutes and select **Report delay**. The student sees the delay alongside the original booking. Use **Clear delay** to withdraw the notice. A delay leaves the timetable and cross-company constraints unchanged.
4. Choose **Start interview**, then **Mark completed**. Starting clears a delay. A running or completed appointment stays assigned during edits and imports. Use **Reset status** to correct a mistake before moving the appointment. This also clears check-in and delay.

When you confirm a new or restored slot, the scheduler automatically promotes compatible waitlisted students. Affected students see their bookings and an in-app notice. Previews stay private. Completing an interview keeps its time occupied. Reimporting an unchanged appointment preserves its status, even if its slot ID changed. A new appointment starts with a fresh check-in.

To try a promotion, issue a standalone login for Kunal Das (ST-106) on the original sample. Sign in as Kunal in a private window. As the owner, simulate the extra DSA slot at 10 AM, deselect the Web slot, enter the interviewer's name and click **Apply changes**. Kunal's waitlist screen should switch to his appointment without refreshing.

### Delete a drive

Open **My drives** and choose **Delete** beside a drive you own. Check the drive name, then choose **Cancel** or **Delete permanently**. Export any records you need first. Deletion cannot be undone. If someone edits the drive during confirmation, reopen **My drives** to review the new version.

Deleting a drive removes its applications, timetable, interview slots, assignments and shared access. College enrollments, registered student accounts and other drives remain intact. Logins issued exclusively for a standalone drive stop working. If you delete your last drive, you can still create a drive or open **College**.

### Change your password

Organizers can open **My drives → Change password**. Students with a college account or an issued login can choose **Change password** beside **Sign out**. Enter the current password, type a different password of 10–128 characters twice, and choose **Save password**. This keeps the current browser signed in and ends other sessions for that account. An issued password or a saved setup password stops working after you change it.

The authenticated endpoint `POST /api/change-password` accepts `currentPassword` and `newPassword`. The session identifies the user and college. The server updates the password hash, replaces the current session cookie and invalidates other sessions in one transaction.

### Issued logins for standalone drives

College drives use student self-registration. On a standalone drive, as the owner, open **Students**, click the key beside a student and choose **Create student login**. Give that student the generated username and password privately. The password appears once. Use **Revoke student login** to invalidate it and any active sessions. You can then issue a replacement.

Students use the usual sign-in page. They see only their own topic, mentor and 30-minute session in the optimized schedule, or their waitlist status. The greedy comparison is for organizers only.

Each student login is tied to one drive and roster entry. Rematching keeps it active. Removing the entry or changing its ID or name revokes the login, including during a spreadsheet import. Issue a fresh login after a name correction.

### Using an existing PostgreSQL database

Copy [`.env.example`](.env.example) to `.env` and set `DATABASE_URL` to a dedicated PostgreSQL database. The user must be able to apply migrations. Restart the app. Changing the URL selects a different database and does not copy existing data. Keep credentials out of Git and maintain separate database backups.

Production mode (`NODE_ENV=production`) requires either `DATABASE_URL` or the three campus URLs below. For an HTTPS reverse proxy, set `APP_ORIGIN` to the exact public origin without a trailing slash and `COOKIE_SECURE=true`. Account registration is open, so restrict access to the app before using it for a private event.

### Hosted campuses

The [live app](https://slotmatch-u7ax.onrender.com) uses three PostgreSQL databases in one Neon project. Each database has its own login role and one college with its designated owner. The [campus tests](test/hosted-campuses.test.mjs) check that the server refuses to start with a missing URL, a swapped campus role or permission to connect to another campus database.

| Secret | Database and runtime role |
| --- | --- |
| `NOIDA_DATABASE_URL` | `slotmatch_noida` |
| `SOLAN_DATABASE_URL` | `slotmatch_solan` |
| `GUNA_DATABASE_URL` | `slotmatch_guna` |

Use the pooled URLs for these roles in the server's environment. Leave `DATABASE_URL` and `DATABASE_URL_UNPOOLED` unset in this mode. Keep the admin connection from Neon CLI in the ignored `.env.local` file. Never put admin credentials in the frontend or the hosted app.

**Where edits are saved.** The live app and any local process using the same Neon connections share the same records. A default local installation and Docker Compose each have their own data. Pushing code to GitHub does not copy records between databases.

#### Render deployment

1. Connect the GitHub repository to a Render **Web Service**. Select `main`, **Docker** and the region closest to the database. This deployment uses Singapore for both Render and Neon. Leave the root directory and Docker command blank so Render uses the [Dockerfile](Dockerfile) at the repository root.
2. Add the three campus secrets above and set `COOKIE_SECURE=true`. Set the health check path to [`/api/health`](https://slotmatch-u7ax.onrender.com/api/health). The endpoint queries all three databases before returning `{"ok":true}`.
3. Set `APP_ORIGIN` to the service's exact HTTPS origin, without a trailing slash. For this deployment it is `https://slotmatch-u7ax.onrender.com`. If Render assigns the URL during the first deploy, use **Environment → Edit → Save and deploy** after adding it. Both browser writes and live connections check this origin.
4. Select [**After CI Checks Pass**](https://render.com/docs/deploys) for automatic deployments. GitHub Actions runs the [test suite and production build](.github/workflows/check.yml) and a [Docker Compose smoke test](.github/workflows/compose.yml) on each push. A successful deployment serves the updated UI and API together.

#### Migrations and local testing

Before each schema update, back up the databases. Apply `npm run db:migrate` separately to each campus with `DATABASE_URL` set to its direct admin connection in a private shell. The runtime roles need connection access only to their own campus, usage on the public schema, read/write access to application tables and read-only access to `_prisma_migrations`. The server checks the campus, owner, permissions and applied migrations before serving traffic.

For local testing of these hosted databases, put the three secrets in a private `.env.campuses` file and run `npm run start:neon`. Set `PORT=4211` if the local app already uses 4210. If the system resolver fails to find the Neon hosts, `npm run start:neon -- --public-dns` opts into Cloudflare DNS over HTTPS for just the Neon hostnames at startup. TLS still verifies the original hostname. Restart the process to resolve fresh addresses. The regular `npm start` command does not load `.env.campuses`.

### Load testing and query plans

Install k6 on your PATH, set `K6_BIN` to its executable or put it in `build/k6`. Run `npm run load:test` from the project folder. The [launcher](scripts/load-test.ts) uses a temporary PostgreSQL database and an ephemeral loopback port. It ignores the app's database URL, seeds 500 synthetic bookings, runs the [k6 workload](load/interviews.js) and cleans up on completion. See [measurements and index choices](docs/load-test.md) for the before and after results.

### Owner activity log

Open **My drives → Activity log** to see who saved a change, when, and the affected drive or college version. The newest 20 entries appear first. **Show older changes** loads the next page. A coordinator's edits appear in the owner's history. Each organizer can read only their own resources' history. Students cannot access the log.

The [audit writer](backend/audit.ts) runs inside the same PostgreSQL transaction as drive creation, updates and deletion, sharing, student login issue or revocation, college and roster changes, break changes, company sheets and live interview actions. Previews and rolled-back writes leave no entries. History begins after migration and survives drive deletion. Events keep resource IDs and titles, actor ID and label, version, timestamp and a short description. Student check-ins display **Student**. The log omits passwords, session tokens and spreadsheet contents. It currently has no automatic expiry.

### HTTP request limits

The [rate limits](backend/limits.ts) use one-minute windows in a single Node process. A process restart resets the counters. The shared address limit runs before request body parsing. Account limits use the authenticated campus and user ID. Heavy operations count toward both their normal read or write limit and the compute limit.

| Scope | Requests per minute |
| --- | ---: |
| All API requests from one network address | 3,600 |
| Sign-in, registration, student verification and password changes combined per network address | 20 |
| Authenticated reads per account | 600 |
| Authenticated writes per account | 120 |
| Scheduling, previews, capacity, Algorithm Lab, drive creation, company imports and issued logins per account | 60 |

Clients should respect the `RateLimit` and `Retry-After` headers on HTTP 429 responses. Express uses the connecting address by default. If a reverse proxy fronts the app, configure only trusted proxy addresses for your deployment before relying on client-specific IP limits. Multiple replicas would require a shared counter store.

### Live connections

Forward WebSocket upgrades for `/api/live/` to the same Node server as the API. [Socket.IO](backend/realtime.ts) checks the request origin and the existing session cookie. Each campus database has a separate connection registry. After a successful write, the server sends a signal (`schedule:changed` or `interview:changed`) without student details. The [client](src/live.ts) then requests its authorized view. It also refreshes on reconnection and when the window regains focus. While disconnected, a visible dashboard falls back to a check every 15 seconds.

Notifications appear inside the open app. The registry runs in one Node process. Multiple replicas would need a shared event bus to deliver changes from each writer to connections on every replica.

## Algorithm Lab

Sign in as an organizer and choose **Algorithm Lab** in the top navigation. You can also open it from **Matching comparison**. The lab runs on editable examples with up to six students and six slots. It never reads or writes a drive.

![The augmenting path moves Aryan to 09:30 so Rahul can take 09:00](docs/algorithm-lab.png)

### Show why greedy misses a student

1. Keep **Greedy trap** selected. Choose **Greedy → Show first miss**. Aryan took 09:00 and Rahul has no other option. **Show result** ends with 3 of 4 students matched.
2. Switch to **Hopcroft–Karp**. Use **Play** or move the step slider. **BFS** jumps to breadth-first search, which starts with unmatched students and builds layers. **DFS** jumps to depth-first search, which follows those layers toward free slots.
3. Click **Show reroute**. Follow Rahul → 09:00 → Aryan → 09:30. Green arrows mark the two edges to add. The dashed red arrow marks the old match to release. **Next step** flips the path in one operation, increasing coverage from 75% to 100%.
4. Try **DFS backtracking** to see a failed branch, or **Edit graph** to change who is free at each time. For instance, remove Aryan's 09:30 option in the first example and compare both results again.

The [C++ solver](cpp/solver.cpp) emits steps from the same first-fit and Hopcroft–Karp routines used for new schedules. The [player](src/labModel.ts) reconstructs each matching from those steps. The live counter follows playback and the comparison panel always shows the final results. Each timing is the median per-solve time across nine batches of 256 runs with tracing disabled, excluding process startup, network requests and animation. Use these small examples to explain matching quality. Use `npm run benchmark` for larger workloads.

## A 90-second walkthrough

1. The sample has 21 students, 20 slots and 50 eligible pairs. Click **Optimized** and select **Greedy**. First-fit schedules 15 students. Hopcroft–Karp schedules 19.
2. Open **Import Excel or CSV**, download both CSV examples and import them unchanged. First-fit schedules 6 of 8 students. Maximum matching schedules 8.
3. Go to **Mentors** and cancel all of M1's sessions. Five students can still get interviews. Open **Waitlist** and inspect the reasons. Undo the cancellation.
4. Add a student, edit availability, then export the timetable. Start a blank drive from **My drives**.

## Input and output

For a standalone timetable, choose **Schedule → Import Excel or CSV**. Select [Students.xlsx](public/Students.xlsx) under **Students** and [Interviewers.xlsx](public/Interviewers.xlsx) under **Interview slots**. The examples schedule four of five students. Each picker accepts CSV or the first worksheet of an XLSX file. Importing replaces the current drive’s students and slots. Use **College** to store email addresses and link accounts to a college roster.

- [students.csv](public/students.csv) requires `student_id` or `enrollment_id`, plus `topic` and `available_times`. The optional name column replaces the generated display name. Separate times with a vertical bar, for example `09:00|09:30|10:00`. If provided, `eligible` and `status` limit the import to eligible, shortlisted students. A missing eligibility column means everyone is eligible. A missing or blank status means Shortlisted.
- [slots.csv](public/slots.csv) requires slot_id, mentor_id, topic and start_time. The optional active column accepts false, no or 0 for suspended slots. Each mentor has a unique start time. Use HH:00 or HH:30 on one local day.
- IDs must be unique within each file. Topic comparisons ignore capitalization and outer whitespace. The inputs are limited to 2,000 students, 2,000 slots, 500,000 eligible pairs, 1 MB per file and 2 MB per JSON request.
- Schedule export includes all students with an assignment or a waitlist reason. Export students and slots separately for re-import.

## Why matching works

Suppose student A can take either of two slots and student B can only take the first. First-fit might consume B's only option. An augmenting path reassigns A to the second slot and frees the first for B.

[The server](schedule.ts) indexes active slots by topic and start time. It builds a bipartite graph with students on one side and mentor-time slots on the other. The [C++ solver](cpp/solver.cpp) processes the same graph twice. Hopcroft–Karp performs breadth-first layering and uses depth-first searches to find disjoint shortest augmenting paths. Its matching phase takes O(E√V) time on the active graph, with O(V + E) memory. Initializing the vertices also takes O(V) time.

For a new timetable, SlotMatch uses Hopcroft–Karp. When there are existing assignments, it uses **min-cost max-flow** for the optimized plan. Each student and each slot has capacity one. The solver sends flow until no augmenting path remains, so an extra interview always takes priority over preserving old bookings. It uses shortest paths with potentials and batches equal-cost paths using blocking flows.

For a roster of N students, keeping the same date, mentor, time and topic costs 0. Keeping only the original clock time costs N + 1. Every other match costs N + 2. With the same number of matches, one more intact booking outweighs every time-only tie combined. The baseline comes from saved assignments for the same student ID and name. Regenerating slot IDs during a sheet import does not change that baseline. The solver optimizes the current drive subject to other companies' published bookings.

### API and CLI

Browse the [hosted Swagger UI](https://slotmatch-u7ax.onrender.com/api/docs) or [OpenAPI JSON](https://slotmatch-u7ax.onrender.com/api/openapi.json). Try **GET /session → Try it out → Execute** to check the current session. Writes affect the connected database. For experiments, open [local Swagger UI](http://localhost:4210/api/docs) or [Docker Compose Swagger UI](http://127.0.0.1:4211/api/docs) using the same hostname as your signed-in account. See [Live connections](#live-connections) for Socket.IO events.

Register or sign in via `POST /api/register` or `POST /api/login` with a JSON username and password. Send the session cookie on subsequent requests. Use `GET /api/session` to list accessible drives and `POST /api/logout` with an empty JSON object to sign out.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/audit` | Page through owned resources' activity. Pass the returned `nextCursor` as `?cursor=…` to read older entries |
| `GET /api/campuses/:id/analytics` | As the college owner, read eligibility and grouped counts by company drive, interviewer and hour |
| `POST /api/lab` | As an organizer, send a slot count and one list of one-based slot numbers per student, e.g. `{"slots":2,"options":[[1,2],[1]]}`. Returns both event traces and timings in nanoseconds. |
| `POST /api/drives` | Create a drive from a name, students and slots |
| `GET /api/drives/:id` | Read the saved roster, version, access level and plans |
| `GET /api/drives/:id/interviews` | Read authorized staff status for the optimized plan and the current drive version |
| `POST /api/interviews/:liveId` | Send an `action`. Students can `check-in` for themselves. Owners and coordinators can `delay` with integer `minutes` (0 clears), `start`, `complete` or `reset` |
| `GET /api/drives/:id/capacity` | As owner, inspect shortages, additional slots and current calendar version without saving |
| `POST /api/drives/:id/preview` | Preview the same versioned roster as PUT without writing to the database |
| `POST /api/campuses/:id/placements/preview` | Check a new or replacement company sheet against the college calendar |
| `PUT /api/campuses/:id/break` | Set the college minimum break using `version` and `breakMinutes` |
| `PUT /api/drives/:id` | Replace a roster by sending the name, students, slots and current version |
| `DELETE /api/drives/:id` | As owner, send the current `version` to permanently delete just this drive |
| `POST /api/drives/:id/student-login` | As owner, send studentId, version and action (`create` or `revoke`) |
| `PUT /api/drives/:id/members` | As owner, send a username, current version and role (`VIEWER`, `COORDINATOR` or `REMOVE`) |

Each status change returns a new `liveId`. A request with an outdated ID gets HTTP 409. When confirming a preview, send back its `lockedIds` alongside the drive and calendar versions so the server can detect a change to the set of protected appointments. A delay or check-in leaves the preview valid.

College registration uses `GET /api/colleges` (public names and codes only), `POST /api/students/verify`, `POST /api/students/register` and `POST /api/students/login`. A student session returns only that student's placement information. College owners use `/api/campuses` for roster and company administration.

Organizer accounts can call `POST /api/schedule` to preview a roster without saving it. The response contains greedy and optimized plans, each with matches and waiting records, plus the edge count.

```json
{
  "students": [{"id":"A","name":"Arya","topic":"DSA","times":["09:00"]}],
  "slots": [{"id":"1","mentor":"M1","time":"09:00","topic":"DSA","active":true}]
}
```

The CLI reads N M E, then E one-based student-slot pairs. It returns a count and the matched pairs. Pass `--compare` to print the greedy plan before the maximum matching. In `--reschedule` mode each edge is a triple `student slot cost` and the CLI returns the greedy and minimum-cost maximum matchings.

```sh
npm run compile
./build/solver --compare < test/cases/01-greedy-trap.in
./build/solver --lab < test/cases/01-greedy-trap.in
```

## Evidence and next experiments

The [Algorithm Lab tests](test/lab.test.mjs) check every frame for duplicate bookings and incompatible edges. They compare each final assignment with the regular solver for the example graphs, boundary cases and 30 seeded random graphs.

The [test suite](test/scheduler.test.mjs) checks nine synthetic fixtures including a bottleneck, cancellations, a long augmenting path and a 1,000-student graph. It checks feasibility and compares 25 seeded small graphs with independent exhaustive search.

The [integration tests](test/database.test.mjs) create a temporary PostgreSQL cluster, apply the same migrations as the app and send HTTP requests from separate clients. They cover login, sharing, revocation, concurrent edits and persistence after a database restart.

On the 1,000-student, 1,000-slot synthetic graph, the supplied order gives 822 greedy matches and 971 maximum matches. Across 15 seeded student orders the medians are 827 and 971. The benchmark includes native process startup and communication. These figures describe synthetic inputs. Measure a volunteer pilot separately before claiming student impact.

The rescheduling tests compare 40 seeded small instances with exhaustive search across all three objectives. The [calendar tests](test/calendar.test.mjs) and [college integration tests](test/college.test.mjs) cover midnight boundaries, multi-day availability, fixed conflicts, campus isolation and simultaneous saves to different companies.
