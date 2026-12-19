// Unit tests select their own fake credentials and mocked live transports.
// Clear inherited service settings before importing any application modules.
for (const key of Object.keys(process.env)) {
  if (
    key.includes("SUPABASE") ||
    key.startsWith("LOCAL_ADMIN_") ||
    key.startsWith("LOCAL_AUTH_TEST_")
  ) {
    delete process.env[key];
  }
}
