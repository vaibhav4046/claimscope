import type { MetadataRoute } from "next";
import { SHEETS, siteOrigin } from "@/lib/nav";

/** Sheets only. Individual case files are simulated records and add nothing for a crawler. */
export default function sitemap(): MetadataRoute.Sitemap {
  const origin = siteOrigin();
  // The road data sheet is reached from the desk and the method sheet, not the main navigation.
  return [...SHEETS.map((sheet) => sheet.href), "/context"].map((href) => ({
    url: `${origin}${href === "/" ? "" : href}`,
    changeFrequency: href === "/" ? "weekly" : "monthly",
    priority: href === "/" ? 1 : 0.6,
  }));
}
