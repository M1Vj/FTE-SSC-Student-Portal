import {
  redirectToPublicSection,
  type LegacyPublicRouteSearchParams,
} from "@/components/public/legacy-public-route-redirect";

export default async function BoardTeamPage({
  searchParams,
}: {
  searchParams: LegacyPublicRouteSearchParams;
}) {
  return redirectToPublicSection(searchParams, "officers");
}
