import {
  redirectToPublicSection,
  type LegacyPublicRouteSearchParams,
} from "@/components/public/legacy-public-route-redirect";

export default async function RecordsPage({
  searchParams,
}: {
  searchParams: LegacyPublicRouteSearchParams;
}) {
  return redirectToPublicSection(searchParams, "records");
}
