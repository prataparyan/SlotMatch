import type {
  Drive,
  DriveInput,
  CollegeSummary,
  DriveSummary,
  MemberRole,
  StudentLogin,
  SchedulePreview,
  LiveAction,
} from '../shared.ts';

export type PasswordChange = (currentPassword: string, newPassword: string) => Promise<void>;
export interface StudentActions {
  online: boolean;
  interview: (id: string, action: LiveAction, minutes?: number) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: PasswordChange;
}
export type Submit = React.FormEvent<HTMLFormElement>;
export type Action = () => void | Promise<unknown>;
export interface WorkspaceActions extends StudentActions {
  demoCollege?: CollegeSummary;
  isolated: boolean;
  refreshRevision: number;
  username: string;
  changed: boolean;
  old: DriveInput | null;
  campus: <T>(path: string, method?: string, body?: unknown) => Promise<T>;
  create: (data: DriveInput) => Promise<void>;
  refresh: () => Promise<void>;
  studentLogin: (studentId: string, action: 'create' | 'revoke') => Promise<StudentLogin>;
  list: () => Promise<DriveSummary[]>;
  deleteDrive: (drive: DriveSummary) => Promise<void>;
  open: (id: string) => Promise<void>;
  save: (data: DriveInput, preview?: SchedulePreview) => Promise<void>;
  preview: (data: DriveInput, calendarVersion?: number) => Promise<SchedulePreview>;
  share: (username: string, role: MemberRole | 'REMOVE') => Promise<void>;
}
export interface WorkspaceProps {
  workspace: WorkspaceActions;
  drive: Drive | null;
}
