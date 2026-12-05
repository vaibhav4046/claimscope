import { z } from "zod";
import { IsoDateTime } from "./common";

export const Source = z.object({
  id: z.string(),
  name: z.string(),
  url: z.url(),
  retrievedAt: IsoDateTime,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().min(0),
  rows: z.number().int().min(0).nullable(),
  licence: z.string(),
  attribution: z.string(),
});
export type Source = z.infer<typeof Source>;

/** Every raw input, with hash and licence. Written to web/data/manifest.json. */
export const Manifest = z.object({
  generatedAt: IsoDateTime,
  sources: z.array(Source).min(1),
});
export type Manifest = z.infer<typeof Manifest>;
