import { redirect } from "next/navigation";

export default function LegacyStudentRosterPage() {
  redirect("/admin/roster");
}
