// Keep raw startup, browser, and shutdown errors out of standalone test output.
try {
  await import("./replay-journey.mjs");
} catch {
  console.error("Guarded Feedback replay failed.");
  process.exitCode = 1;
}
