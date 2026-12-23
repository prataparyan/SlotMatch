// Application contracts. Type-only imports keep server dependencies out of the browser.
export type Strategy = 'greedy' | 'optimized';

// Slots are numbered from 1, in the same order used by the C++ solver.
export interface LabGraph {
  options: number[][];
  slots: number;
}
export type LabEvent =
  | 'take'
  | 'busy'
  | 'miss'
  | 'bfs'
  | 'visit'
  | 'discover'
  | 'dfs'
  | 'follow'
  | 'backtrack'
  | 'dead'
  | 'flip';
export type LabRun = { ns: number; steps: [LabEvent, number, number][] };
export type LabResult = Record<Strategy, LabRun>;
export type MemberRole = 'COORDINATOR' | 'VIEWER';
export type Role = 'OWNER' | MemberRole;
export type ApplicationStatus = 'APPLIED' | 'SHORTLISTED' | 'REJECTED';
export type PlacementStatus =
  ApplicationStatus | 'NOT_APPLIED' | 'INELIGIBLE' | 'SCHEDULED' | 'WAITLISTED';

export interface Student {
  id: string;
  name: string;
  topic: string;
  times: string[];
  login?: string;
}
export interface Appointment {
  mentor: string;
  time: string;
  date?: string;
}
export interface Slot extends Appointment {
  id: string;
  topic: string;
  active: boolean;
}
export type Interview = Pick<Slot, 'mentor' | 'time' | 'topic' | 'date'>;
export interface ScheduleConflict {
  id: string;
  name: string;
  company: string;
  booked: string;
  requested: string;
  reason: 'Overlap' | 'Break';
  alternative?: string;
  suggested?: string;
}
export interface ExistingConflict extends ScheduleConflict {
  driveId: string;
  otherDriveId: string;
  drive: string;
}
export type InterviewState = Interview | 'waitlisted' | 'absent';
export interface SchedulePreview {
  lockedIds: string[];
  calendarVersion?: number;
  conflicts?: ScheduleConflict[];
  blocked?: boolean;
  breakMinutes?: number;
  before: number;
  after: number;
  unchanged: number;
  waiting: number;
  previousDate: string | null;
  date: string | null;
  changes: {
    id: string;
    name: string;
    from: InterviewState;
    to: InterviewState;
  }[];
}
export interface MatchingPlan {
  matches: { student: string; slot: string }[];
  waiting: {
    student: string;
    reason: 'Slots full' | 'No compatible slot' | 'Interview conflict';
  }[];
}
export interface Schedule {
  edges: number;
  greedy: MatchingPlan;
  optimized: MatchingPlan;
}
export interface Timetable {
  students: Student[];
  slots: Slot[];
}
export interface DriveInput extends Timetable {
  name: string;
  sample?: boolean;
}

export interface AuditPage {
  events: {
    id: string;
    actor: string;
    target: string;
    action: string;
    detail: string;
    driveId: string | null;
    collegeId: string | null;
    version: number;
    createdAt: string;
  }[];
  nextCursor: string | null;
}
export interface Campus {
  code: string;
  name: string;
}
export interface DriveSummary {
  id: string;
  name: string;
  owner: string;
  updatedAt: string;
  version: number;
  sample: boolean;
  role: Role;
  members?: { username: string; role: MemberRole }[];
  company?: { name: string; collegeId: string; college: Campus };
  fixed?: boolean;
  interviewDate?: string | null;
}
export interface Drive extends DriveSummary, Timetable {
  result: Schedule;
  live: (LiveInterview & { studentId: string })[];
}
export interface LiveInterview {
  liveId: string;
  checkedIn: boolean;
  phase: 'scheduled' | 'running' | 'completed';
  delay: number;
}
export type LiveAction = 'check-in' | 'delay' | 'start' | 'complete' | 'reset';
export type ExtraSlot = Pick<Slot, 'topic' | 'date' | 'time'>;
export interface CapacityPlan {
  version: number;
  calendarVersion?: number;
  days: string[];
  // Rechecking other companies can free a booking without adding any slots.
  baseline: number;
  suggestions: ExtraSlot[];
  bottlenecks: { topic: string; students: number; slots: number; starts: string[] }[];
  unavailable: number;
  limited: number;
}
export interface CollegeSummary extends Campus {
  id: string;
}
export interface SlotCounts {
  active: number;
  cancelled: number;
  scheduled: number;
  completed: number;
}
export interface DriveAnalytics extends SlotCounts {
  id: string;
  name: string;
  company: string;
  version: number;
  fixed: boolean;
  date: string | null;
  lastDate: string | null;
  running: number;
  applications: number;
  shortlisted: number;
  greedy: number;
  interviewers: (SlotCounts & { mentor: string })[];
  hours: { hour: number; scheduled: number }[];
}
export interface CollegeAnalytics {
  version: number;
  roster: number;
  eligible: number;
  drives: DriveAnalytics[];
}
export interface Enrollment {
  id: string;
  name: string;
  eligible: boolean;
  email: string | null;
  registered: boolean;
}
export interface CompanyDrive {
  dates: string[];
  id: string;
  company: string;
  name: string;
  version: number;
  fixed: boolean;
  interviewDate: string | null;
  applications: { enrollmentId: string; status: ApplicationStatus; slot: Appointment | null }[];
}
export interface CollegeDetails extends CollegeSummary {
  breakMinutes: number;
  conflicts: ExistingConflict[];
  version: number;
  students: Enrollment[];
  drives: CompanyDrive[];
}
export interface Placement {
  live?: LiveInterview;
  id: string;
  company: string;
  drive: string;
  date: string | null;
  topic: string | null;
  status: PlacementStatus;
  slot: Appointment | null;
}
export interface CollegeStudent {
  id: string;
  name: string;
  college: Campus;
  eligible: boolean;
  placements: Placement[];
}
export interface IssuedStudent {
  live?: LiveInterview;
  id: string;
  name: string;
  drive: string;
  topic: string;
  slot: Appointment | null;
}
export type StudentLogin =
  | { version: number; username: string; password: string }
  | { version: number; username: null; password?: never };
export type Session = { isolated?: boolean; campusCode?: string } & (
  | { username: null; role?: never; drives: DriveSummary[] }
  | { username: string; role?: never; drives: DriveSummary[] }
  | { username: string; role: 'STUDENT'; student: CollegeStudent | IssuedStudent }
);
export type SheetRow = Record<string, string>;

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function validDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export function slotStart(slot: Pick<Appointment, 'date' | 'time'>) {
  return slot.date ? slot.date + ' ' + slot.time : slot.time;
}
