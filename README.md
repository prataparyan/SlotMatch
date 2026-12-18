# SlotMatch

Schedule a one-day mock interview drive from two CSV files. Each student requests one topic and gets at most one 30-minute interview. Each mentor can interview one person per time slot.

![SlotMatch sample timetable](docs/preview.png)

React displays the timetable. Express validates the roster and passes a graph of numeric IDs to a C++17 solver. Prisma stores the roster, team access and both matching plans in PostgreSQL.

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
| `npm test` | Run the solver tests and API tests against a temporary PostgreSQL instance |
| `npm run benchmark` | Compare algorithms across reproducible student orders |
| `npm run build` | Generate the Prisma client, compile C++ and build the production UI |
| `npm run serve` | Run an existing build |

Restart after editing C++ or server files. The server binds to loopback by default. If port 4210 is busy, stop the previous process in its terminal or set `PORT` to a free port.

## Saving and sharing drives

Use **My drives** to switch drives, create a blank drive or sign out. To try sharing, have a second user register on the same app instance in a separate browser profile. Choose **Share** and enter their username.

| Role | View and export | Edit and rematch | Manage access |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Coordinator | Yes | Yes | No |
| Viewer | Yes | No | No |

The [schema](prisma/schema.prisma) connects users to drives through ownership or membership. Each drive has its own students, mentors and slots. Unique constraints prevent assigning a student or slot twice within a matching strategy. Each edit saves the roster and both plans in one transaction. If two editors submit the same drive version, one succeeds and the other receives an HTTP 409. Select **Reload latest** before applying the second edit again.

Passwords are hashed with scrypt. Sessions use a seven-day HttpOnly cookie and a token digest in PostgreSQL. For demos, use synthetic student data.

### Student logins

As the drive owner, open **Students**, click the key beside a student and choose **Create student login**. Give that student the generated username and password privately. The password appears once. Use **Revoke student login** to invalidate it and any active sessions. You can then issue a replacement.

Students use the usual sign-in page. They see only their own topic, mentor and 30-minute session in the optimized schedule, or their waitlist status. Schedule changes appear on focus and every 15 seconds while the page is visible. The greedy comparison is for organizers only.

Each student login is tied to one drive and roster entry. Rematching keeps it active. Removing the entry or changing its ID or name revokes the login, including during CSV replacement. Issue a fresh login after a name correction.

### Using an existing PostgreSQL database

Copy [`.env.example`](.env.example) to `.env` and set `DATABASE_URL` to a dedicated PostgreSQL database. The user must be able to apply migrations. Restart the app. Changing the URL selects a different database and does not copy existing data. Keep credentials out of Git and maintain separate database backups.

Production mode (`NODE_ENV=production`) requires `DATABASE_URL`. For an HTTPS reverse proxy, set `APP_ORIGIN` to the exact public origin without a trailing slash and `COOKIE_SECURE=true`. Account registration is open, so restrict access to the app before using it for a private event.

## A 90-second walkthrough

1. The sample has 21 students, 20 slots and 50 eligible pairs. Click **Optimized** and select **Greedy**. First-fit schedules 15 students. Hopcroft–Karp schedules 19.
2. Open **Import CSV**, download both examples and import them unchanged. First-fit schedules 6 of 8 students. Maximum matching schedules 8.
3. Go to **Mentors** and cancel all of M1's sessions. Five students can still get interviews. Open **Waitlist** and inspect the reasons. Undo the cancellation.
4. Add a student, edit availability, then export the timetable. Start a blank drive from **My drives**.

## Input and output

- [students.csv](public/students.csv) requires student_id, topic and available_times. The optional name column replaces the generated display name. Separate times with a vertical bar, for example `09:00|09:30|10:00`.
- [slots.csv](public/slots.csv) requires slot_id, mentor_id, topic and start_time. The optional active column accepts false, no or 0 for suspended slots. Each mentor has a unique start time. Use HH:00 or HH:30 on one local day.
- IDs must be unique within each file. Topic comparisons ignore capitalization and outer whitespace. The inputs are limited to 2,000 students, 2,000 slots, 500,000 eligible pairs, 1 MB per CSV file and 2 MB per JSON request.
- Schedule export includes all students with an assignment or a waitlist reason. Export students and slots separately for re-import.

## Why matching works

Suppose student A can take either of two slots and student B can only take the first. First-fit might consume B's only option. An augmenting path reassigns A to the second slot and frees the first for B.

[The server](schedule.mjs) indexes active slots by topic and start time. It builds a bipartite graph with students on one side and mentor-time slots on the other. The [C++ solver](cpp/solver.cpp) processes the same graph twice. Hopcroft–Karp performs breadth-first layering and uses depth-first searches to find disjoint shortest augmenting paths. Its matching phase takes O(E√V) time on the active graph, with O(V + E) memory. Initializing the vertices also takes O(V) time.

A bigger matching increases coverage. It does not assign a priority to one student over another, minimize schedule changes or optimize ranked preferences. Equal-size solutions can differ with input order. A real rollout should establish tie-breaking and confirmation rules before publishing times.

### API and CLI

Register or sign in via `POST /api/register` or `POST /api/login` with a JSON username and password. Send the session cookie on subsequent requests. Use `GET /api/session` to list accessible drives and `POST /api/logout` with an empty JSON object to sign out.

| Endpoint | Purpose |
| --- | --- |
| `POST /api/drives` | Create a drive from a name, students and slots |
| `GET /api/drives/:id` | Read the saved roster, version, access level and plans |
| `PUT /api/drives/:id` | Replace a roster by sending the name, students, slots and current version |
| `POST /api/drives/:id/student-login` | As owner, send studentId, version and action (`create` or `revoke`) |
| `PUT /api/drives/:id/members` | As owner, send a username, current version and role (`VIEWER`, `COORDINATOR` or `REMOVE`) |

Organizer accounts can call `POST /api/schedule` to preview a roster without saving it. The response contains greedy and optimized plans, each with matches and waiting records, plus the edge count.

```json
{
  "students": [{"id":"A","name":"Arya","topic":"DSA","times":["09:00"]}],
  "slots": [{"id":"1","mentor":"M1","time":"09:00","topic":"DSA","active":true}]
}
```

The CLI reads N M E, then E one-based student-slot pairs. It returns a count and the matched pairs. Pass --compare to print the greedy plan before the maximum matching.

```sh
npm run compile
./build/solver --compare < test/cases/01-greedy-trap.in
```

## Evidence and next experiments

The [test suite](test/scheduler.test.mjs) checks nine synthetic fixtures including a bottleneck, cancellations, a long augmenting path and a 1,000-student graph. It checks feasibility and compares 25 seeded small graphs with independent exhaustive search.

The [integration tests](test/database.test.mjs) create a temporary PostgreSQL cluster, apply the same migrations as the app and send HTTP requests from separate clients. They cover login, sharing, revocation, concurrent edits and persistence after a database restart.

On the 1,000-student, 1,000-slot synthetic graph, the supplied order gives 822 greedy matches and 971 maximum matches. Across 15 seeded student orders the medians are 827 and 971. The benchmark includes native process startup and communication. These figures describe synthetic inputs. Measure a volunteer pilot separately before claiming student impact.

A useful follow-up is assigning a cost to changing an existing appointment. First maximize coverage, then minimize disruption among maximum matchings. [Google's assignment example](https://developers.google.com/optimization/flow/assignment_min_cost_flow) explains the flow model.
