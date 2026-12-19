import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FTE SSC Student Portal",
    short_name: "Student Portal",
    description: "Browse FTE SSC projects, spending, documents, and events by term.",
    start_url: "/",
    display: "standalone",
    background_color: "#fbfaf7",
    theme_color: "#0a1729",
    icons: [
      { src: "/brand/fte-ssc-mark.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/brand/ssc-logo-blue.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
