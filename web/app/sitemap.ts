import type { MetadataRoute } from "next";
import { SHEETS, siteOrigin } from "@/lib/nav";

/** Sheets only. Individual case files are simulated records and add nothing for a crawler. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  return SHEETS.map((sheet) => ({
    url: `${origin}${sheet.href === "/" ? "" : sheet.href}`,
    changeFrequency: sheet.href === "/" ? "weekly" : "monthly",
    priority: sheet.href === "/" ? 1 : 0.6,
  }));
}
