export { default, metadata } from "../../../../../(public)/projects/page";
import { publishedTermParams } from "@/server/public/route-params";
export const revalidate = 300;
export const dynamic = "force-static";
export const dynamicParams = true;
export function generateStaticParams() {
  return publishedTermParams();
}
