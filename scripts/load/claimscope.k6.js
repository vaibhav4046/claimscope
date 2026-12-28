// Load test for a LOCAL ClaimScope build. Never point this at a shared or hosted server.
//
//   cd web && pnpm build && pnpm start          (in one terminal)
//   k6 run scripts/load/claimscope.k6.js         (in another, from the repository root)
//
// Every request sends a different x-forwarded-for address. On a self-hosted server with no proxy
// in front, that gives each request its own rate-limit bucket, so the test measures the app and
// not the limiter. It also shows why the README says the limiter is not a defence there.
import http from "k6/http";
import { check } from "k6";
import { SharedArray } from "k6/data";

const BASE = __ENV.BASE_URL || "http://127.0.0.1:3000";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) {
  throw new Error(`refusing to load test ${BASE}: local servers only`);
}
const VUS = Number(__ENV.VUS || 10);
const SECONDS = Number(__ENV.SECONDS || 60);

const ids = new SharedArray("case ids", () =>
  JSON.parse(open("../../web/data/cases.json")).map((c) => c.id),
);

export const options = {
  scenarios: {
    score: { executor: "constant-vus", vus: VUS, duration: `${SECONDS}s`, exec: "score" },
    investigate: {
      executor: "constant-vus",
      vus: VUS,
      duration: `${SECONDS}s`,
      startTime: `${SECONDS + 5}s`,
      exec: "investigate",
    },
  },
  summaryTrendStats: ["avg", "med", "p(95)", "p(99)", "max"],
  thresholds: {
    "http_req_failed{scenario:score}": ["rate<0.01"],
    "http_req_failed{scenario:investigate}": ["rate<0.01"],
    "http_req_duration{scenario:score}": ["p(95)<60000"],
    "http_req_duration{scenario:investigate}": ["p(95)<60000"],
    "http_reqs{scenario:score}": ["count>0"],
    "http_reqs{scenario:investigate}": ["count>0"],
  },
};

function headers() {
  const part = () => Math.floor(Math.random() * 254) + 1;
  return { "content-type": "application/json", "x-forwarded-for": `10.${part()}.${part()}.${part()}` };
}

function body() {
  return JSON.stringify({ caseId: ids[Math.floor(Math.random() * ids.length)] });
}

export function score() {
  const reply = http.post(`${BASE}/api/score`, body(), { headers: headers() });
  check(reply, { "score 200": (r) => r.status === 200 });
}

export function investigate() {
  const reply = http.post(`${BASE}/api/investigate`, body(), { headers: headers() });
  check(reply, { "investigation finished": (r) => r.status === 200 && r.body.includes('"type":"final"') });
}

export function handleSummary(data) {
  const lines = [`cases in data: ${ids.length}, virtual users: ${VUS}, seconds per route: ${SECONDS}`];
  for (const route of ["score", "investigate"]) {
    const count = data.metrics[`http_reqs{scenario:${route}}`].values.count;
    const p95 = data.metrics[`http_req_duration{scenario:${route}}`].values["p(95)"];
    const failed = data.metrics[`http_req_failed{scenario:${route}}`].values.rate;
    lines.push(
      `${route}: ${(count / SECONDS).toFixed(1)} requests/s, p95 ${p95.toFixed(1)} ms, ` +
        `error rate ${(failed * 100).toFixed(2)}%, ${count} requests`,
    );
  }
  return { stdout: lines.join("\n") + "\n" };
}
