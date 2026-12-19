export function probeClosedPayable(transport: {
  reopen: () => Promise<unknown>;
  snapshot: () => Promise<{
    config: { status: string; closedOutAt?: string };
    version: number;
    auditCount: number;
  }>;
}): Promise<void>;
