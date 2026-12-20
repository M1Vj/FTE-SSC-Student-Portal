import { redirect } from "next/navigation";

export type LegacyPublicRouteSearchParams = Promise<
  Readonly<Record<string, string | readonly string[] | undefined>>
>;

export async function redirectToPublicSection(
  searchParams: LegacyPublicRouteSearchParams,
  section: "feedback" | "funds" | "officers" | "projects" | "records" | "reports",
): Promise<never> {
  const query = await searchParams;
  const terms = typeof query.term === "string" ? [query.term] : (query.term ?? []);
  const encoded = terms.map((term) => `term=${encodeURIComponent(term)}`).join("&");

  redirect(`/${encoded ? `?${encoded}` : ""}#${section}`);
}
