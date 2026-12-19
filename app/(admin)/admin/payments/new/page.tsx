import { requireAdminSection } from "@/server/admin/permissions";
import { newPayable } from "@/domain/payments-fixture";
import { PayableEditor } from "@/components/admin/payments/payable-editor";
import { optionalPayableClearanceTerms } from "@/server/payments/clearance-terms";
export default async function NewPayablePage() {
  await requireAdminSection("payments");
  const payable = newPayable();
  return (
    <PayableEditor
      payable={{
        ...payable,
        identityFields: payable.identityFields.filter(
          ({ key }) => key === "studentId" || key === "name",
        ),
      }}
      clearanceTerms={await optionalPayableClearanceTerms()}
    />
  );
}
