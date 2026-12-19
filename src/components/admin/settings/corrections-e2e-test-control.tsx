import { adminReader } from "@/server/admin/reader";
import { isCorrectionsE2ESandbox } from "@/server/admin/e2e-test-mode";
import { submitCorrectionsForE2EAction } from "@/server/admin/actions/e2e-corrections";

export async function CorrectionsE2ETestControl({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  if (!isSuperAdmin || !isCorrectionsE2ESandbox()) return null;
  const { allowCorrections } = await adminReader.getAdminSettings();
  const value = String(allowCorrections);

  return (
    <form
      hidden
      data-testid="infra-corrections-test-control"
      data-allow-corrections={value}
      action={submitCorrectionsForE2EAction}
    >
      <input type="hidden" name="allowCorrections" value={value} />
      <input type="hidden" name="reason" value="INFRA e2e helper setting change" />
      <button type="submit">Apply e2e corrections setting</button>
    </form>
  );
}
