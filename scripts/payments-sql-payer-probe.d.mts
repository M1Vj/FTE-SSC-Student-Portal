export function probePayerAllowance<T extends { paymentStatus: string }>(transport: {
  submit: (data: T) => Promise<unknown>;
  order: (studentId: string) => T;
  counts: () => Promise<string>;
}): Promise<void>;
