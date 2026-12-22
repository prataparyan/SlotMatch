// Application contracts. Type-only imports keep server dependencies out of the browser.
export type Strategy = 'greedy' | 'optimized';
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
}
export interface Slot extends Appointment {
  id: string;
  topic: string;
  active: boolean;
}
export type Interview = Pick<Slot, 'mentor' | 'time' | 'topic'>;
export type InterviewState = Interview | 'waitlisted' | 'absent';
export interface SchedulePreview {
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
  waiting: { student: string; reason: 'Slots full' | 'No compatible slot' }[];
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
}
export interface CollegeSummary extends Campus {
  id: string;
}
export interface Enrollment {
  id: string;
  name: string;
  eligible: boolean;
  email: string | null;
  registered: boolean;
}
export interface CompanyDrive {
  id: string;
  company: string;
  name: string;
  version: number;
  fixed: boolean;
  interviewDate: string | null;
  applications: { enrollmentId: string; status: ApplicationStatus; slot: Appointment | null }[];
}
export interface CollegeDetails extends CollegeSummary {
  version: number;
  students: Enrollment[];
  drives: CompanyDrive[];
}
export interface Placement {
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
