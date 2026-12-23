import "./public-styles";
import type { ReactNode } from "react";

// Every public, payment and attendance page sits under this one layout. Importing the sheets
// from several layouts would load copies late and let them override page styles.
export default function SiteLayout({ children }: { children: ReactNode }) {
  return children;
}
