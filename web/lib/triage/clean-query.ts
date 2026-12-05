/** What the queue assumes when a parameter is absent. Kept in step with parseTriageState. */
const DEFAULT_SPLIT = "test";
const DEFAULT_SORT = "risk";

/**
 * The filter form's fields without the blank ones and without values the page would assume anyway,
 * so a submitted view has an address like /triage?band=critical instead of a row of empty fields.
 */
export function cleanQuery(entries: Iterable<[string, FormDataEntryValue]>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (typeof value !== "string" || value === "") continue;
    if ((key === "split" && value === DEFAULT_SPLIT) || (key === "sort" && value === DEFAULT_SORT)) continue;
    params.set(key, value);
  }
  const naturalOrder = (params.get("sort") ?? DEFAULT_SORT) === "id" ? "asc" : "desc";
  if (params.get("order") === naturalOrder) params.delete("order");
  return params;
}
