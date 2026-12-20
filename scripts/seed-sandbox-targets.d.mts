export function seedSandboxTargets(input: {
  disposable?: string;
  dockerHost?: string;
  container?: string;
  restUrl?: string;
}): { dockerHost: string; container: string; restOrigin: string | undefined };

export function seedRunInputs(
  input: Parameters<typeof seedSandboxTargets>[0] & {
    sqlOnly?: string;
    restTokenState: "absent" | "present" | "invalid";
  },
): ReturnType<typeof seedSandboxTargets> & { mode: "sql-only" | "complete" };

export function isExpectedSeedRestRefusal(status: number, body: unknown): boolean;

export function isExpectedSeedRpcRefusal(status: number, body: unknown): boolean;

export function isExpectedSeedSqlRefusal(
  status: unknown,
  stderr: unknown,
  expectedMessage: string,
): boolean;

export function withSeedCleanup(
  check: () => void,
  cleanup: () => void,
  warn?: (message: string) => void,
): void;
