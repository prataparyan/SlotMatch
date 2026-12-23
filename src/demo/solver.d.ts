declare module 'slotmatch:solver' {
  export default function createSolver(options: {
    arguments: string[];
    stdin(): number | null;
    print(line: string): void;
    printErr(line: string): void;
  }): Promise<{ EXITSTATUS?: number }>;
}
