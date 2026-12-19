import type { PrivacyNotice } from "../../src/domain/event-attendance-privacy";
export const attendanceNotice = {
  version: "synthetic-v1",
  controller: "Synthetic test controller",
  contact: "privacy@example.invalid / attendance desk",
  purposes: "register participants, record attendance and review corrections",
  retention:
    "Synthetic policy: 90 days after reconciliation, with restricted dispute review. Custodians remove exports and device copies; backups follow the same approved schedule.",
  basis: "consent",
  authority:
    "Voluntary synthetic event. Contact the desk to withdraw or discuss assistance. Educational information is processed with specific consent.",
  recipients: "Authorized attendance officers and contracted hosting/database processors",
} satisfies Required<PrivacyNotice>;
