import { createRequire } from 'node:module';
import type { Express } from 'express';

const str = { type: 'string' },
  bool = { type: 'boolean' },
  int = { type: 'integer' };
const uuid = { ...str, format: 'uuid' },
  date = { ...str, format: 'date' };
const password = { ...str, format: 'password', minLength: 10, maxLength: 128, writeOnly: true };
const version = { ...int, minimum: 1 };
const ref = (name: string) => ({ $ref: '#/components/schemas/' + name });
const choices = (...values: string[]) => ({ ...str, enum: values });
const array = (items: object) => ({ type: 'array', items });
function object(properties: Record<string, object>, required = Object.keys(properties)) {
  return { type: 'object', properties, ...(required.length && { required }) };
}
const details = { college: str, enrollmentId: str, name: str };
const timetable = { students: array(ref('Student')), slots: array(ref('Slot')) };
const drive = { name: str, ...timetable, sample: bool };
const locks = { lockedIds: array(str), calendarVersion: version };
const slotCounts = { active: int, cancelled: int, scheduled: int, completed: int };
const rows = { type: 'array', items: ref('SheetRow'), maxItems: 2000 };
const plan = object({
  matches: array(object({ student: str, slot: str })),
  waiting: array(object({ student: str, reason: str })),
});
const live = {
  liveId: uuid,
  phase: choices('scheduled', 'running', 'completed'),
  checkedIn: bool,
  delay: int,
};
const audit = object({
  id: uuid,
  actor: str,
  action: str,
  target: str,
  detail: str,
  version,
  driveId: { ...uuid, nullable: true },
  collegeId: { ...uuid, nullable: true },
  createdAt: { ...str, format: 'date-time' },
});
const schemas = {
  Empty: { type: 'object', example: {} },
  Error: object({ error: str }),
  Ok: object({ ok: bool }),
  Account: object({ username: str }),
  Credentials: object(
    { username: { ...str, pattern: '^[a-zA-Z0-9_]{3,32}$' }, password, college: str },
    ['username', 'password'],
  ),
  Identity: object(details),
  Claim: object({ ...details, password }),
  StudentCredentials: object({
    college: str,
    identifier: str,
    by: choices('id', 'name'),
    password,
  }),
  Password: object({ currentPassword: password, newPassword: password }),
  Student: object({ id: str, name: str, topic: str, times: array(str) }),
  Slot: object(
    { id: str, mentor: str, topic: str, time: { ...str, example: '09:30' }, date, active: bool },
    ['id', 'mentor', 'topic', 'time', 'active'],
  ),
  Timetable: {
    ...object(timetable),
    example: {
      students: [{ id: '20', name: 'Demo Student', topic: 'DSA', times: ['09:30'] }],
      slots: [{ id: 'A', mentor: 'Mentor 1', topic: 'DSA', time: '09:30', active: true }],
    },
  },
  Schedule: object({ edges: int, greedy: plan, optimized: plan }),
  NewDrive: object(drive, ['name', 'students', 'slots']),
  EditDrive: object({ ...drive, version, ...locks }, ['name', 'students', 'slots', 'version']),
  Drive: object({
    ...drive,
    id: uuid,
    version,
    role: choices('OWNER', 'COORDINATOR', 'VIEWER'),
    owner: str,
    result: ref('Schedule'),
    live: array(object({ ...live, studentId: str })),
  }),
  Version: object({ version }),
  Access: object({ version, username: str, role: choices('COORDINATOR', 'VIEWER', 'REMOVE') }),
  LoginChange: object({ version, studentId: str, action: choices('create', 'revoke') }),
  LoginIssued: object(
    {
      version,
      username: { ...str, nullable: true },
      password: { ...str, description: 'Returned once on creation.' },
    },
    ['version', 'username'],
  ),
  InterviewChange: object(
    {
      action: choices('check-in', 'start', 'complete', 'delay', 'reset'),
      minutes: { ...int, minimum: 0, maximum: 180 },
    },
    ['action'],
  ),
  Live: object(live),
  Status: object({ version, live: array(object({ ...live, studentId: str })) }),
  Capacity: object({
    version,
    days: array(str),
    baseline: int,
    suggestions: array(object({ time: str, topic: str })),
    unavailable: int,
    limited: int,
  }),
  Preview: object(
    {
      before: int,
      after: int,
      unchanged: int,
      waiting: int,
      lockedIds: array(str),
      changes: array(object({ id: str, name: str })),
      conflicts: array({ type: 'object' }),
      blocked: bool,
    },
    ['before', 'after', 'unchanged', 'waiting', 'changes', 'lockedIds'],
  ),
  Lab: {
    ...object({ slots: { ...int, minimum: 1, maximum: 6 }, options: array(array(int)) }),
    example: { slots: 2, options: [[1, 2], [1]] },
  },
  Trace: object({
    greedy: object({ ns: int, steps: array(array({})) }),
    optimized: object({ ns: int, steps: array(array({})) }),
  }),
  Directory: array(object({ code: str, name: str })),
  Campuses: array(object({ id: uuid, code: str, name: str })),
  Analytics: object({
    version,
    roster: int,
    eligible: int,
    drives: array(
      object({
        id: uuid,
        name: str,
        company: str,
        version,
        fixed: bool,
        date: { ...date, nullable: true },
        lastDate: { ...date, nullable: true },
        running: int,
        applications: int,
        shortlisted: int,
        greedy: int,
        ...slotCounts,
        interviewers: array(object({ mentor: str, ...slotCounts })),
        hours: array(object({ hour: { ...int, minimum: 0, maximum: 23 }, scheduled: int })),
      }),
    ),
  }),
  SheetRow: {
    type: 'object',
    additionalProperties: str,
    description:
      'Parsed spreadsheet row. Use enrollment_id in rosters and applications, and slot_id in interview slots. Include college_code for managed campuses.',
  },
  NewCollege: {
    oneOf: [
      object({ demo: { type: 'boolean', enum: [true] } }),
      object({ name: str, code: str, rows }),
    ],
  },
  College: object({
    id: uuid,
    code: str,
    name: str,
    version,
    breakMinutes: int,
    students: array({ type: 'object' }),
    drives: array({ type: 'object' }),
    conflicts: array({ type: 'object' }),
  }),
  Roster: object({ version, rows }),
  Break: object({ version, breakMinutes: { ...int, minimum: 0, maximum: 180 } }),
  Placement: object(
    {
      collegeVersion: version,
      company: str,
      name: str,
      date,
      fixed: bool,
      applications: rows,
      slots: rows,
      driveId: uuid,
      version,
      lockedIds: array(str),
    },
    ['collegeVersion', 'company', 'applications'],
  ),
  PlacementSaved: object({ driveId: uuid, college: ref('College') }),
  Session: object(
    {
      username: { ...str, nullable: true },
      campusCode: str,
      isolated: bool,
      drives: array({ type: 'object' }),
      role: str,
      student: { type: 'object' },
    },
    ['username'],
  ),
  Verified: object({ verified: bool }),
  History: object({ events: array(audit), nextCursor: { ...uuid, nullable: true } }),
};
type Schema = keyof typeof schemas;
const json = (name: Schema) => ({ 'application/json': { schema: ref(name) } });
const paths: Record<string, Record<string, object>> = {};
function route(
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  tag: string,
  summary: string,
  output: Schema | 'File',
  body?: Schema,
  status = 200,
  open = false,
) {
  const parameters: object[] = Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: name === 'kind' ? choices('students', 'slots') : uuid,
  }));
  if (path === '/audit')
    parameters.push({
      name: 'cursor',
      in: 'query',
      schema: uuid,
      description: 'Use nextCursor from the last page.',
    });
  const content =
    output === 'File'
      ? Object.fromEntries(
          ['text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].map(
            (type) => [type, { schema: { type: 'string', format: 'binary' } }],
          ),
        )
      : json(output);
  (paths[path] ??= {})[method] = {
    tags: [tag],
    summary,
    parameters,
    ...(open && { security: [] }),
    ...(body && { requestBody: { required: true, content: json(body) } }),
    responses: {
      [status]: { description: 'Success', content },
      '429': {
        description: 'Request budget exhausted or password hashing busy',
        headers: { 'Retry-After': { schema: int, description: 'Seconds before retrying' } },
        content: json('Error'),
      },
      default: {
        description: 'Validation, authentication, permissions, version conflict or server error',
        content: json('Error'),
      },
    },
  };
}
route('get', '/health', 'System', 'Check database connectivity', 'Ok', undefined, 200, true);
route(
  'get',
  '/session',
  'Accounts',
  'Current session, drives or student placements',
  'Session',
  undefined,
  200,
  true,
);
route(
  'get',
  '/colleges',
  'Accounts',
  'Student college directory',
  'Directory',
  undefined,
  200,
  true,
);
route(
  'post',
  '/register',
  'Accounts',
  'Register an organizer and create a sample drive',
  'Account',
  'Credentials',
  201,
  true,
);
route('post', '/login', 'Accounts', 'Sign in with a username', 'Account', 'Credentials', 200, true);
route('post', '/logout', 'Accounts', 'Sign out and revoke this session', 'Ok', 'Empty', 200, true);
route(
  'post',
  '/change-password',
  'Accounts',
  'Change password and revoke other sessions',
  'Ok',
  'Password',
);
route(
  'post',
  '/students/verify',
  'Accounts',
  'Check a student against a roster',
  'Verified',
  'Identity',
  200,
  true,
);
route(
  'post',
  '/students/register',
  'Accounts',
  'Claim a matching enrollment',
  'Account',
  'Claim',
  201,
  true,
);
route(
  'post',
  '/students/login',
  'Accounts',
  'Sign in by student name or ID',
  'Account',
  'StudentCredentials',
  200,
  true,
);
route(
  'post',
  '/schedule',
  'Matching',
  'Compare matching strategies without saving',
  'Schedule',
  'Timetable',
);
route(
  'post',
  '/lab',
  'Matching',
  'Trace a small graph using one-based slot numbers',
  'Trace',
  'Lab',
);
route('get', '/audit', 'Activity', 'Read 20 recent events for resources you own', 'History');
route(
  'post',
  '/drives',
  'Drives',
  'Create a drive and schedule its students',
  'Drive',
  'NewDrive',
  201,
);
route('get', '/drives/{id}', 'Drives', 'Get a drive and both matching plans', 'Drive');
route('put', '/drives/{id}', 'Drives', 'Save a versioned schedule', 'Drive', 'EditDrive');
route('delete', '/drives/{id}', 'Drives', 'Permanently delete an owned drive', 'Ok', 'Version');
route('get', '/drives/{id}/capacity', 'Drives', 'Suggest additional interview slots', 'Capacity');
route('get', '/drives/{id}/interviews', 'Interviews', 'Read live interview progress', 'Status');
route(
  'post',
  '/interviews/{liveId}',
  'Interviews',
  'Check in as a student or update status as staff. Use minutes for delay.',
  'Live',
  'InterviewChange',
);
route(
  'post',
  '/drives/{id}/preview',
  'Drives',
  'Preview a reschedule without saving',
  'Preview',
  'EditDrive',
);
route(
  'post',
  '/drives/{id}/student-login',
  'Drives',
  'Issue or revoke a standalone login',
  'LoginIssued',
  'LoginChange',
);
route(
  'put',
  '/drives/{id}/members',
  'Drives',
  'Grant, change or revoke staff access',
  'Drive',
  'Access',
);
route('get', '/campuses', 'Colleges', 'List owned colleges', 'Campuses');
route(
  'post',
  '/campuses',
  'Colleges',
  'Create a college in standalone mode',
  'College',
  'NewCollege',
  201,
);
route('get', '/campuses/{id}', 'Colleges', 'Read the college roster and drives', 'College');
route(
  'get',
  '/campuses/{id}/analytics',
  'Colleges',
  'Read owner-only placement counts by drive, interviewer and start hour',
  'Analytics',
);
route(
  'get',
  '/campuses/{id}/examples/{kind}',
  'Colleges',
  'Download a managed campus example',
  'File',
);
route('put', '/campuses/{id}/roster', 'Colleges', 'Import enrollment rows', 'College', 'Roster');
route(
  'put',
  '/campuses/{id}/break',
  'Colleges',
  'Set the minimum interview break',
  'College',
  'Break',
);
route(
  'post',
  '/campuses/{id}/placements/preview',
  'Colleges',
  'Preview a company sheet',
  'Preview',
  'Placement',
);
route(
  'post',
  '/campuses/{id}/placements',
  'Colleges',
  'Save a company sheet',
  'PlacementSaved',
  'Placement',
);

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'SlotMatch API',
    version: '1.0.0',
    description:
      'Sign in on SlotMatch in this browser. Requests use your current session. Write operations change real data. Use a test account for experiments. JSON requests are limited to 2 MB. For drive edits, send the latest version and carry forward the preview’s lockedIds and calendarVersion.',
  },
  servers: [{ url: '/api' }],
  paths,
  security: [{ session: [] }],
  components: {
    securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'slotmatch_session' } },
    schemas,
  },
};

const resolve = createRequire(import.meta.url).resolve;
export function installDocs(app: Express) {
  app.get('/api/openapi.json', (_req, res) => res.json(openapi));
  app.get('/api/docs', (_req, res) =>
    res
      .set(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      )
      .type('html')
      .send(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SlotMatch API</title><link rel="stylesheet" href="/api/docs/swagger-ui.css"></head><body style="margin:0"><div id="swagger-ui"></div><script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/init.js"></script></body></html>',
      ),
  );
  for (const file of ['swagger-ui.css', 'swagger-ui-bundle.js']) {
    app.get('/api/docs/' + file, (_req, res) => res.sendFile(resolve('swagger-ui-dist/' + file)));
  }
  app.get('/api/docs/init.js', (_req, res) =>
    res
      .type('js')
      .send(
        'SwaggerUIBundle({url:"/api/openapi.json",dom_id:"#swagger-ui",validatorUrl:null,queryConfigEnabled:false,docExpansion:"list",withCredentials:true,persistAuthorization:false})',
      ),
  );
}
