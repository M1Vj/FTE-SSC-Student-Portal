import { redirect } from "next/navigation";

export type LegacyPublicRouteSearchParams = Promise<
  Readonly<Record<string, string | readonly string[] | undefined>>
>;

function firstValue(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === "string" ? value : value?.[0];
}

export async function redirectToPublicSection(
  searchParams: LegacyPublicRouteSearchParams,
  section: "feedback" | "funds" | "officers" | "projects" | "records" | "reports",
): Promise<never> {
  const query = await searchParams;
  const term = firstValue(query.term);
  const termQuery = term ? `?term=${encodeURIComponent(term)}` : "";

  redirect(`/${termQuery}#${section}`);
}
