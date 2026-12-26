// Bound both headers and body, even when a transport ignores cancellation.
// Reads only: a timed-out write still needs its own confirmation or recovery.
export async function readPaymentJson(url: string, request: AbortController) {
  const { signal } = request;
  signal.throwIfAborted();
  let removeAbortListener: () => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    removeAbortListener = () => signal.removeEventListener("abort", stop);
  });
  const timeout = setTimeout(() => request.abort(), 10_000);
  try {
    return await Promise.race([
      cancelled,
      (async () => {
        const response = await fetch(url, { cache: "no-store", signal });
        signal.throwIfAborted();
        if (response.status !== 200 || response.redirected)
          throw new Error("Payment information unavailable");
        const value = await response.json();
        if (!value || value.error || value.ok === false)
          throw new Error("Invalid payment response");
        return value;
      })(),
    ]);
  } finally {
    clearTimeout(timeout);
    removeAbortListener();
  }
}
