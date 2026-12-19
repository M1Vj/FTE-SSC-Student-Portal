export function reserveLoginAttempt(
  path: string,
  timing?: {
    now?: () => number;
    sleep?: (delay: number) => Promise<unknown>;
    intervalMs?: number;
  },
): Promise<void>;
export function loginPacingIntervalFromHealth(health: unknown): number;
