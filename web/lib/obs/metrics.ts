/**
 * In-memory counters and latency histograms, rendered in the Prometheus text format by
 * /api/metrics. ponytail: per process, reset on restart; a scraper keeps the history.
 */
const BUCKETS_MS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 30_000, 60_000];

type Labels = Readonly<Record<string, string>>;

interface Histogram {
  readonly counts: number[];
  sum: number;
  count: number;
}

interface Registry {
  readonly counters: Map<string, number>;
  readonly histograms: Map<string, Histogram>;
}

// One registry per process even when a bundler instantiates this module twice.
const holder = globalThis as typeof globalThis & { claimscopeMetrics?: Registry };
const registry: Registry = (holder.claimscopeMetrics ??= { counters: new Map(), histograms: new Map() });

const escape = (value: string): string => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n");

function series(name: string, labels: Labels): string {
  const inner = Object.entries(labels)
    .map(([key, value]) => `${key}="${escape(value)}"`)
    .join(",");
  return inner === "" ? name : `${name}{${inner}}`;
}

export function count(name: string, labels: Labels = {}, by = 1): void {
  const key = series(name, labels);
  registry.counters.set(key, (registry.counters.get(key) ?? 0) + by);
}

export function observeMs(name: string, ms: number, labels: Labels = {}): void {
  const key = series(name, labels);
  let h = registry.histograms.get(key);
  if (h === undefined) {
    h = { counts: BUCKETS_MS.map(() => 0), sum: 0, count: 0 };
    registry.histograms.set(key, h);
  }
  BUCKETS_MS.forEach((bucket, i) => {
    if (ms <= bucket) h.counts[i] += 1;
  });
  h.sum += ms;
  h.count += 1;
}

const withLabel = (key: string, suffix: string, label?: string): string => {
  const brace = key.indexOf("{");
  const name = brace === -1 ? key : key.slice(0, brace);
  const labels = brace === -1 ? [] : [key.slice(brace + 1, -1)];
  if (label !== undefined) labels.push(label);
  return labels.length === 0 ? `${name}${suffix}` : `${name}${suffix}{${labels.join(",")}}`;
};

export function renderMetrics(): string {
  const lines = [...registry.counters].map(([key, value]) => `${key} ${value}`);
  for (const [key, h] of registry.histograms) {
    BUCKETS_MS.forEach((bucket, i) => lines.push(`${withLabel(key, "_bucket", `le="${bucket}"`)} ${h.counts[i]}`));
    lines.push(`${withLabel(key, "_bucket", 'le="+Inf"')} ${h.count}`);
    lines.push(`${withLabel(key, "_sum")} ${h.sum}`);
    lines.push(`${withLabel(key, "_count")} ${h.count}`);
  }
  return `${lines.join("\n")}\n`;
}
