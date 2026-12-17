# SlotMatch

Schedule a one-day mock interview drive from two CSV files. Each student requests one topic and gets at most one 30-minute interview. Each mentor can interview one person per time slot.

![SlotMatch sample timetable](docs/preview.png)

## Run locally

Install Node.js 22.12+ (tested on Node 24), npm and a C++17 compiler. Use Apple's command line tools on macOS, g++ on Linux or MinGW-w64 on Windows. The compiler command defaults to `c++`. Set `CXX` to the compiler executable if needed.

```sh
npm ci
npm start
```

Open [localhost:4210](http://localhost:4210). No database, account or API key is required. The React interface saves the most recent drive in local browser storage. The local Express server receives the roster for validation and processing. The solver receives numeric IDs only. Refreshing keeps the last drive in that browser. Export both input files to keep a backup. Use anonymous student IDs for a public demo.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Compile C++ and serve with Vite for frontend editing |
| `npm test` | Compile the solver and run 13 automated tests |
| `npm run benchmark` | Compare algorithms across reproducible student orders |
| `npm run build` | Create the native binary and production UI |
| `npm run serve` | Run an existing build |

Restart after editing C++ or server files. Set PORT to change the port. The server binds to loopback by default.

## A 90-second walkthrough

1. The sample has 21 students, 20 slots and 50 eligible pairs. Click **Optimized** and select **Greedy**. First-fit schedules 15 students. Hopcroft–Karp schedules 19.
2. Open **Import CSV**, download both examples and import them unchanged. First-fit schedules 6 of 8 students. Maximum matching schedules 8.
3. Go to **Mentors** and cancel all of M1's sessions. Five students can still get interviews. Open **Waitlist** and inspect the reasons. Undo the cancellation.
4. Add a student, edit availability, then export the timetable. Start a blank drive using the reset arrow in the top bar.

## Input and output

- [students.csv](public/students.csv) requires student_id, topic and available_times. The optional name column replaces the generated display name. Separate times with a vertical bar, for example `09:00|09:30|10:00`.
- [slots.csv](public/slots.csv) requires slot_id, mentor_id, topic and start_time. The optional active column accepts false, no or 0 for suspended slots. Each mentor has a unique start time. Use HH:00 or HH:30 on one local day.
- IDs must be unique within each file. Topic comparisons ignore capitalization and outer whitespace. The inputs are limited to 2,000 students, 2,000 slots, 500,000 eligible pairs and a 1 MB JSON request.
- Schedule export includes all students with an assignment or a waitlist reason. Export students and slots separately for re-import.

## Why matching works

Suppose student A can take either of two slots and student B can only take the first. First-fit might consume B's only option. An augmenting path reassigns A to the second slot and frees the first for B.

[The server](schedule.mjs) indexes active slots by topic and start time. It builds a bipartite graph with students on one side and mentor-time slots on the other. The [C++ solver](cpp/solver.cpp) processes the same graph twice. Hopcroft–Karp performs breadth-first layering and uses depth-first searches to find disjoint shortest augmenting paths. Its matching phase takes O(E√V) time on the active graph, with O(V + E) memory. Initializing the vertices also takes O(V) time.

A bigger matching increases coverage. It does not assign a priority to one student over another, minimize schedule changes or optimize ranked preferences. Equal-size solutions can differ with input order. A real rollout should establish tie-breaking and confirmation rules before publishing times.

### API and CLI

`POST /api/schedule` accepts JSON like this. The response contains greedy and optimized plans, each with matches and waiting records, plus the edge count.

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

On the 1,000-student, 1,000-slot synthetic graph, the supplied order gives 822 greedy matches and 971 maximum matches. Across 15 seeded student orders the medians are 827 and 971. The benchmark includes native process startup and communication. These figures describe synthetic inputs. Measure a volunteer pilot separately before claiming student impact.

A useful follow-up is assigning a cost to changing an existing appointment. First maximize coverage, then minimize disruption among maximum matchings. [Google's assignment example](https://developers.google.com/optimization/flow/assignment_min_cost_flow) explains the flow model.
