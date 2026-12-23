import { publishedStoryParams } from "@/server/public/route-params";
export { default, generateMetadata } from "../../../../projects/[slug]/page";
export const revalidate = 300;
export const dynamic = "force-static";
export const dynamicParams = true;
export function generateStaticParams() {
  return publishedStoryParams("projects", true);
}
