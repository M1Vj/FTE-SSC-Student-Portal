import type { ReactNode } from "react";

export default function PublicDetailsLayout({ children }: { children: ReactNode }) {
  return children;
}
export const revalidate = 300;
