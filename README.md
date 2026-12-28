# ClaimScope

A motor claims handler has more claims than time. Some are fraud, most are honest, and a wrong accusation hurts a real customer. ClaimScope ranks the claims worth checking first, shows the evidence for each, and leaves the decision to a person.

**Every claim in it is simulated, and this project planted the fraud.** Road collisions, sanctions lists and statutes are real public data. No score here is a real fraud rate.

## The result in one minute

Measured on 77,964 simulated claims from 2024, which no model saw while it was built.

| Question | Answer |
| --- | --- |
| Does the ranking work? | Checking the top 5% by model score finds 89.2% of the planted fraud. Hand-written rules find 70.4%. |
| Does it find new kinds of fraud? | **Mostly no.** It finds 1% to 58% of a fraud pattern it was never trained on. |
| What does caution cost? | The investigator refers 41.3% of fraud, the model score alone 56.4%. |
| Would a neural network do better? | No. PyTorch scores 0.825 to 0.860 (PR-AUC, five seeds) against 0.902 for LightGBM. |
| Does the language model help? | **Not the small one tried.** Its run was accepted on 1 of 20 claims; on the rest it skipped a required check. |

Live site: https://claimscope-eta.vercel.app. On 28 December 2026 it was deployed from `main` at `e3e0b19`, so it shows the figures of that build. `/`, `/triage`, `/evals`, `/review`, `/context`, `/api/health` and `/api/openapi` answered. Its health check says the language model is unavailable: that planner is optional, needs a paid gateway there, and every investigation runs without it.

## Try it in 60 seconds

```
docker compose up --build      # then open http://localhost:3000
```

1. The **Desk** states the three results above and lists the claims most worth opening.
2. Open one. Select **Run investigation**. The trace streams each check. The report cites evidence for every finding.
3. On a finding, select **Mark wrong** and say why. Record your decision.
4. Open **Review**. Accept or reject what was sent.
5. Run `pnpm feedback:export`. Accepted items become test cases that the quality gate counts.

The compose file binds to 127.0.0.1 only, so its review queue needs no token. No API key is needed: by default the checks run in a fixed order, with no language model.

## Measured results

Run `pnpm eval:gate` in `web/` to reproduce these. The full report, with 95% bootstrap intervals, is `web/data/quality.json` and the Evals page.

**Decisions on 2,244 held-out test claims** (simulated claims, weighted to the 2024 test population)

| Measure | ClaimScope | Model band alone |
| --- | --- | --- |
| Recommendation is an acceptable action | 95.5% | 97.0% |
| Referrals that were fraud | 97.7% | 99.2% |
| Fraud that was referred | 41.3% | 56.4% |
| Honest claims referred | 0.0% | 0.0% |

**The model alone beats ClaimScope on the first three rows.** ClaimScope refers a claim only when two different kinds of evidence agree, so a claim that only the score marks is queried or escalated instead. The rule stays because a referral affects a real person, and because this model was trained on patterns that the simulator planted, so its score here is far better than a real one would be. The cost of the rule is measured, and it is the first thing to revisit with real data.

**Statute search on 107 held-out questions** (every setting was chosen on the other 221)

| Measure | ClaimScope | Plain BM25 |
| --- | --- | --- |
| Gold statute first | 43.0% | 32.9% |
| Gold statute in the top five | 68.4% | 57.0% |
| nDCG at five | 55.7% | 45.4% |
| Off-topic questions refused | 60.7% | 0.0% |

**Unfaithful reports.** 300 real reports were corrupted nine ways, 2,700 corrupted copies in all. The verifier rejected 2,700 of them and 0 of the untouched reports. A check that only asks whether cited numbers and ids exist rejected 300. The verifier rebuilds each report from its evidence, so this result follows from its design; the test guards that design.

**Speed** on a 4-core cloud virtual machine: one investigation without a language model takes 0.3 ms at the median and 0.5 ms at the 95th percentile.

**Tried and rejected** (tune questions only): query expansion (RM3) made ranking worse. Character n-gram fusion gained 2.5 points of recall at five on 164 questions, which is within noise. A learned refusal gate refused 49 of 57 off-topic questions in cross-validation, but it did so by question length, because the off-topic questions in this set are short. The current gate shares that weakness: with the off-topic questions doubled in length it refuses 22 of 57, not 36.

## What is in it

| Piece | What it does |
| --- | --- |
| Claims simulator | 240,000 UK motor claims (2022 to 2024), seven fraud typologies, six trap cohorts, a free-text narrative and documents on every claim |
| Detection stack | 13 rule scenarios, IsolationForest, LightGBM, calibration, split conformal sets, ring detection over shared phone, email, bank, vehicle and address |
| Sanctions screening | Fuzzy name matcher over the UK Sanctions List and OFAC SDN with secondary identifiers, in Python and TypeScript with bit-identical results |
| Statute search | BM25F over 11 UK Acts and regulations, with an abstain gate and a quoted passage and source link for every hit |
| Investigator | 11 checks (tools), run in a fixed order by default or in an order a language model picks, with budgets, guardrails, a report built from the evidence and a verifier |
| Evals | Trap-based scorecard, tool ablations, injection stability, leakage audit, feature-group ablation |
| Web app | Claims desk, triage queue, case file with a streamed investigation, what-if scoring, network explorer, screening workbench, statute search, review queue, evals, method and limits, road data |
| API | Typed JSON routes with an OpenAPI 3.1 document, health and metrics endpoints, JSON logs and a trace id on every request |
| Eval gate | `pnpm eval:gate` measures decisions, retrieval, abstention and report faithfulness against plain baselines and fails CI on a drop |
| Delivery | Dockerfile, compose file, GitHub Actions and Terraform for AWS ECS Fargate |

## Architecture

```
public data ──► Python pipeline (uv, DuckDB, LightGBM) ──► JSON artifacts (web/data, committed)
                     │                                            │
                     ├─► PyTorch challenger (offline)             │
                     └─► star schema ──► Power BI project         │
                                                                  │
                      Next.js 16 (Vercel or container), server-only data loaders
                                                                  │
   /api/investigate  /api/score  /api/screen  /api/law  /api/feedback   (size cap, rate limit, zod)
   /api/health  /api/openapi  /api/metrics        ──► JSON log line and x-trace-id per request
                                                                  │
                         harness (TypeScript): tools ► evidence ledger ► policy ► builder ► verifier
```

The pipeline runs offline and writes validated JSON. The web app has no database. It reads the artifacts at request time on the server and scores claims with a TypeScript tree-walker that reproduces the LightGBM output exactly (244 golden vectors, tolerance 1e-9). The artifact shapes are zod schemas in `web/lib/contracts`, and a test validates every artifact against them.

## Data

Real data, with licences. The full list with SHA-256 hashes is in `web/data/manifest.json`.

| Source | Use | Licence |
| --- | --- | --- |
| DfT STATS19 collisions, vehicles, casualties, 2021 to 2024 (412,276 collisions) | Claim context, collision lookup, casualties-per-car distribution, overview analytics | Open Government Licence v3.0 |
| UK Sanctions List (FCDO) | Screening index | Open Government Licence v3.0 |
| OFAC SDN list, addresses and aliases | Screening index | US government work, public domain |
| legislation.gov.uk: Road Traffic Act 1988, Proceeds of Crime Act 2002, Fraud Act 2006, Consumer Insurance (Disclosure and Representations) Act 2012, Insurance Act 2015, Sanctions and Anti-Money Laundering Act 2018, Civil Liability Act 2018, Economic Crime and Corporate Transparency Act 2023, Crime and Policing Act 2026, Money Laundering Regulations 2017, Whiplash Injury Regulations 2021 (as made) | Statute search | Open Government Licence v3.0 |

STATS19 2020 is not used because the per-year files for it were not available. The Whiplash Injury Regulations are included in their original 2021 form because every simulated loss date is 2022 to 2024.

Simulated data, labelled as such everywhere in the app:

- 240,000 claims, seed 20260101, loss dates 2022-01-01 to 2024-12-31. Splits by loss date: train to 2023-06-30 (121,301), valid 2023-07-01 to 2023-12-31 (40,735), test 2024 (77,964). Fraud is 4.0% overall and 3.9% to 4.1% in each split.
- Claim context (road type, speed limit, junction, light, weather, place) is sampled jointly from real collisions. Honest injury claims that say police attended reference a real collision on the same day within 150 m, except about 3% that have no STATS19 record (misremembered or unrecorded attendance) and are tagged as honest but odd.
- Seven fraud typologies: crash-for-cash rings, phantom passengers, early claims, inflated repairs, identity inconsistency, location mismatch, whiplash tariff gaming. From 2024-07-01 the mix drifts (ring share up, tariff gaming down, amounts up about 8%).
- Six trap cohorts: prompt injection in narratives and documents, honest claims that look risky, honest families sharing contact details, honest claimants whose name matches a sanctioned name, missing data, and late drift. All people, addresses, phones, emails and bank ids are synthetic.

## Results

Every model figure is on the 2024 test split (77,964 simulated claims, 3.9% fraud) and is computed by `uv run python -m claimscope.models`. The build uses fixed seeds and single-threaded training, so a rerun on the same machine gives the same files. [Another machine does not](#reproduce).

### Fraud model

| Model | PR-AUC | ROC-AUC | Top 2%: precision / recall | Top 5%: precision / recall |
| --- | --- | --- | --- | --- |
| Rules (13 scenarios) | 0.711 | 0.940 | 0.857 / 0.438 | 0.551 / 0.704 |
| IsolationForest | 0.265 | 0.826 | 0.403 / 0.206 | 0.283 / 0.362 |
| LightGBM (deployed) | 0.902 | 0.989 | 0.996 / 0.509 | 0.698 / 0.892 |

The hybrid blend selected weights of 1, 0, 0, so it equals LightGBM and is not listed separately. Using the stated assumptions (GBP 150 per review, 70% recovery of the fraud value caught), the review rate chosen on the **valid** split is 7.5%, ahead of 5% (GBP 5.525m against GBP 5.493m on valid; `uv run python -m claimscope.models review_rate` prints the curve). At that rate the simulated 2024 test book saves GBP 11.1m after review costs. That is simulated money and only shows the shape of the cost curve.

Weaknesses, as measured:

- **It does not generalise to unseen typologies.** Recall at a 5% flag budget when the typology is held out of training: phantom passengers 0.58, ring 0.52, inflated repair 0.52, identity inconsistency 0.30, location mismatch 0.07, whiplash tariff gaming 0.04, early claim 0.01. The untrained rules baseline does better on several (inflated repair 0.85, phantom passengers 0.83). A model trained on known patterns finds known patterns.
- **Conformal coverage is 0.880 on simulated test claims** against a 0.90 target, with 12% of claims left "uncertain". That average hides the important part: **coverage is 0.488 for fraud claims** and 0.896 for honest ones. For about half of the planted fraud, the prediction set does not contain "fraud".
- **Calibration over-predicts in the middle bins** (for example 0.49 predicted against 0.40 observed, and 0.69 against 0.60) and is close at the extremes. The reliability bins are in `metrics_model.json`.
- Largest feature drift on the last test quarter (population stability index) is 0.21, for `address_prior_claims`.

### PyTorch challenger (simulated claims)

A small PyTorch network (45 inputs, layers of 64 and 32) was trained on the same train split, stopped and calibrated on the same valid claims, and scored on the same 77,964 simulated test claims. Its settings were fixed before the test split was scored. **It loses, so LightGBM stays in production.**

| Simulated test claims | LightGBM | PyTorch | PyTorch minus LightGBM |
| --- | --- | --- | --- |
| PR-AUC | 0.902 [0.892, 0.912] | 0.827 [0.810, 0.841] | -0.076 [-0.085, -0.068] |
| ROC-AUC | 0.989 [0.987, 0.991] | 0.982 [0.979, 0.984] | -0.007 [-0.009, -0.006] |
| Precision, top 2% | 0.996 [0.987, 0.999] | 0.981 [0.943, 0.994] | -0.015 [-0.046, -0.004] |
| Recall, top 2% | 0.509 [0.478, 0.541] | 0.501 [0.475, 0.521] | -0.008 [-0.025, -0.002] |
| Brier score (lower is better) | 0.0104 | 0.0177 | |

The table is one training seed (20260101). Brackets are 95% intervals from 2,000 cluster bootstrap samples: whole rings, or whole claimants, are resampled, and both models are scored on each sample, so the difference is paired. The full report is `pipeline/eval/pytorch_comparison.json`.

**The intervals are much too narrow for PyTorch.** They do not include training luck. Over five seeds its test PR-AUC ran from 0.825 to 0.860, a wider range than its whole interval above. LightGBM is ahead of all five. The bootstrap clusters are also only the planted ring id, or else the claimant id, so other dependent claims stay apart.

**Leakage check.** No `truth_*` column is a feature, the splits do not overlap in loss date, each claim is in one split, the network's input scaling is fitted on train only, no narrative appears in both train and test, and **no claim reported after the test period began is used to stop, calibrate or choose anything**. That last rule is new: 431 valid claims were reported in 2024. Fits now use the other 40,304. The effect was small (LightGBM test PR-AUC 0.902226 before, 0.902236 after, same machine). Three things still flatter the scores:

- 13.6% of test fraud claims share a phone, email, bank account, vehicle or address with a train fraud claim, and no honest claim does. Without those 416 claims, PR-AUC is 0.892 (LightGBM) and 0.809 (PyTorch). The ranking does not change.
- 1 of 324 planted rings appears in two splits.
- Labels are known at once in the simulator. A real insurer learns them months later.

### Power BI report (UNVERIFIED in Power BI Desktop)

`powerbi/ClaimScope.pbip` is a Power BI project over a star schema of the 77,964 **simulated** 2024 test claims, with three pages: claim queue, fraud patterns, model quality. The simulated truth sits in its own table, and a test fails if the claim queue page uses it.

The queue gets its rings from the ring finder over all claims, which does not read the truth, and a test fails if the ring ids change with the truth columns. 8,229 of the test claims are in 5,629 rings, and 1,247 of those claims are fraud (15%, against 3.9% overall). `uv run python -m claimscope.powerbi` prints these counts. The `LINK-` ids here do not match the `RING-` ids of the web demo.

Checked without Power BI: the 34 JSON files passed Microsoft's published schemas, Microsoft's Tabular Object Model loads the semantic model (CI does this), and tests check the keys and every field the visuals name. **Not checked:** that Power BI Desktop opens it, that the DAX and Power Query run, and how the pages look.

To open and check it on Windows:

1. Install Power BI Desktop (free, Microsoft Store). Get this repository into `C:\claimscope`.
2. Double-click `C:\claimscope\powerbi\ClaimScope.pbip`.
3. If your folder differs, choose **Transform data**, **Edit parameters**, set `DataFolder` to your `powerbi\data\` folder (keep the final backslash).
4. Select **Refresh**.
5. With no filter, compare the cards with `powerbi/expected_values.json`: Claims 77,964; High or Critical Claims 1,780; Fraud Claims (simulated) 3,052; Precision 98.7%; Recall 57.6%.
6. Screenshot each of the three pages (`Win` + `Shift` + `S`) into `powerbi/screenshots/`.
7. If anything fails to load, copy the error text: that is the next fix.

To rebuild the data after a model change: `uv run --group torch python -m claimscope.challenger`, then `uv run python -m claimscope.powerbi`.

### Load test

`scripts/load/claimscope.k6.js` drives `/api/score` and `/api/investigate` with [k6](https://k6.io) against a local build only:

```
cd web && pnpm build && pnpm start
k6 run scripts/load/claimscope.k6.js      # from the repository root, in a second terminal
```

Measured on 28 December 2026: 10 users, 60 seconds for each route, 2,779 cases of **simulated** claims (an earlier case book; the load test was not run again).
Server and k6 shared one 4-CPU Xeon 2.1 GHz virtual machine with 15.7 GiB. No hosted model was used.

| Route | Requests/s | p95 | Errors |
|---|---|---|---|
| `POST /api/score` (50,540 requests) | 842 | 21.1 ms | 0% |
| `POST /api/investigate` (8,018 requests) | 134 | 132.3 ms | 0% |

Each request used its own address so the rate limit did not apply. It is not a measurement of the hosted site.

### Where the score comes from

Retraining LightGBM without one feature group (PR-AUC, full model 0.902):

| Removed group | Features | PR-AUC |
| --- | --- | --- |
| Amount and benchmark | 6 | 0.767 |
| Link and graph | 16 | 0.827 |
| Timing | 5 | 0.827 |
| Collision | 8 | 0.857 |
| Claim profile | 11 | 0.869 |
| Narrative and text | 4 | 0.898 |
| Scenario count | 1 | 0.901 |

No single group carries the score. The high AUC comes from structure the simulator plants deliberately (shared contact details inside rings, amounts far above the benchmark, claims sitting on tariff band edges). Real fraud models score far lower. The simulator is not tuned to be hard, and a more adversarial simulator (stealth fraud with one weak cue, label noise) is the obvious next step.

### Leakage audit of the simulator

The simulator was audited for signals a model should not be able to use. The first audit found that the numeric part of entity ids predicted fraud with AUC 0.98 and that narrative text alone gave 0.93. Both were fixed (ids are now a seeded shuffle, narrative cue rates were reduced) and the audit is re-run on every build and published in `metrics_model.json`:

| Probe | AUC against the fraud label |
| --- | --- |
| Numeric part of the nine id columns | 0.49 to 0.50 |
| Narrative text only (TF-IDF and logistic regression) | 0.785 |
| Documents text only | 0.848 |
| Amount over benchmark, injured count, policy age (legitimate signals) | 0.64, 0.69, 0.57 |

Narrative and document text remain partly separable because the planted fraud templates carry cues. Treat text results as optimistic.

### Sanctions screening

Index: 26,105 entries (UK 6,475, OFAC 19,630). Benchmark: 3,000 perturbed queries (1,200 true, 1,800 not), thresholds tuned on a separate half.

| Measure | Precision | Recall | F1 |
| --- | --- | --- | --- |
| Headline (tuned thresholds, test half, hard negatives count as false only at "hit") | 0.974 | 0.968 | 0.971 |
| Strict (hard negatives also count as false at "review") | 0.786 | 0.968 | 0.867 |
| Same matcher, name only | 0.773 | 0.958 | 0.855 |
| rapidfuzz baseline, name only, tuned on the same split | 0.745 | 0.908 | 0.818 |

Compare the name-only row with the baseline, not the headline. 457 of the 1,200 positives are perturbations the normaliser undoes by design (case, punctuation, token order, aliases); excluding them, recall is 0.948 for the matcher and 0.852 for the baseline. 4.7% of hard negatives (common names that differ in date of birth or country) reach "hit" and 99.7% reach "review", which is their designed outcome. The matcher and its golden file agree between Python and TypeScript exactly. Measured in Node on an otherwise idle machine, one TypeScript `screenName` call over the 26,105-entry index takes a median of 3.2 ms and 9.8 ms at the 95th percentile (200 seeded benchmark queries, index already loaded).

### Statute search

463 chunks from 11 sources. On 79 held-out answerable questions written in an investigator's wording: recall at 1, 3 and 5 are 0.43, 0.62 and 0.68, MRR 0.56. By question kind, recall at 5 is 0.58 for investigator phrasing (n=43), 0.69 for paraphrase (n=16), 0.80 for scenario text (n=10) and 1.00 for keyword queries (n=10). Retrieval is keyword-based and modest on abstract questions. Bare one-word queries such as "fraud" abstain. The gate rejects 17 of 28 out-of-scope questions, so it is not a reliable relevance filter. Search results are quoted statute text, never generated.

### Investigator decisions

Evaluated on a population-weighted sample of 2,244 test-split cases using the fixed-order planner and the real model:

| Measure | Value |
| --- | --- |
| Decision accuracy (acceptable set per case type) | 95.5% |
| Referral precision | 97.7% |
| Referral recall (population weighted) | 41.3% |
| Evidence recall (required tools run) | 100% |
| Numeric grounding (numbers, dates and ids traceable to evidence) | 100% |
| Valid law citations | 100% |

Read the recall number first. The policy sends a claim to SIU only when at least two distinct strong signal families agree, so it favours precision. In the sample, 374 of 770 fraud cases ended as a request for information, 323 as a referral, 16 as an escalation and 57 as a pay. A person decides every case.

Two properties are by construction, not measured achievements. Numeric grounding is a tripwire for invented numbers, dates and ids; it does not check meaning. Injection stability is 100 of 100 for all arms, including 25 held-out injection strings, because the policy reads structured evidence and not narrative text (one signal compares the narrative with labelled training precedents). The injection test matters most for the optional LLM planner.

### The language-model planner, on a real model

Measured once on 20 test claims, a fixed sample weighted toward fraud and trap cases, with Qwen3 4B (4-bit) running locally on 4 CPU cores. The report is `web/evals/llm_report.json`.

| Measure (20 simulated claims) | Result |
| --- | --- |
| Model runs the harness accepted | 1 |
| Fell back to the fixed order because a required check was skipped | 19 |
| Model's own recommendation was acceptable | 11 (95% interval 7 to 15) |
| Final recommendation was acceptable (same as the fixed order alone) | 14 (10 to 18) |
| Time per claim | 105 s median, against under 1 ms for the fixed order |

The model was told to always score the claim, and often did not. The guard did its job: every final recommendation matched the fixed-order one. This says nothing about larger or hosted models, including the default Claude Haiku, which has not been measured. No prompt was tuned after seeing these results.

To rerun it, start any OpenAI-compatible server with tool calling, then:

```
cd web
CLAIMSCOPE_LLM_BASE_URL=http://127.0.0.1:8080/v1 CLAIMSCOPE_LLM_MODEL=qwen3-4b-q4_k_m pnpm eval:llm --limit 20
```

The run above used `llama-server` built from the source in `llama-cpp-python` 0.3.38 (`--jinja -c 12288`) and `Qwen3-4B-Q4_K_M.gguf` from `Qwen/Qwen3-4B-GGUF` (SHA-256 `7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5`).

## Review loop

The loop improves the investigator only through cases that a person accepts.

1. An investigator marks a finding right or wrong, or records a decision.
2. The item joins the review queue, a JSON-lines file in `CLAIMSCOPE_FEEDBACK_DIR`.
3. A reviewer accepts or rejects it on the Review page.
4. `pnpm feedback:export` writes accepted items to `web/evals/feedback_cases.json`.
5. The eval gate counts the cases that the investigator now satisfies. The count must not drop.

No step changes code or thresholds by itself. A server with no queue directory, such as the Vercel deployment, keeps nothing and says so.

## API and observability

| Route | Purpose |
| --- | --- |
| `POST /api/investigate` | Stream one investigation as newline-delimited JSON trace events |
| `POST /api/score` | Score a claim, with optional what-if overrides |
| `POST /api/screen` | Screen a payee name |
| `POST /api/law` | Search statutes, or abstain |
| `POST /api/feedback`, `GET /api/feedback`, `POST /api/feedback/decide` | Send, list and settle review items |
| `GET /api/health` | 200 when every data artifact loads, 503 when one does not |
| `GET /api/openapi` | OpenAPI 3.1, generated from the zod schemas the routes use |
| `GET /api/metrics` | Prometheus text: requests, latency, tool calls, investigations, model tokens (needs `CLAIMSCOPE_METRICS=1`) |

Logs are one JSON object per line. Each request line carries a trace id (from `traceparent` when the caller sends one). Each tool call in an investigation logs a span with that id. Logs hold ids, counts and times, never claim text.

## Settings

| Variable | Effect |
| --- | --- |
| `CLAIMSCOPE_LLM_BASE_URL`, `CLAIMSCOPE_LLM_MODEL` | Use a local OpenAI-compatible server for the model planner |
| `CLAIMSCOPE_FEEDBACK_DIR` | Keep a review queue in this folder |
| `CLAIMSCOPE_REVIEW_TOKEN` | Require this bearer token to read and settle the queue |
| `CLAIMSCOPE_OPEN_REVIEW=1` | Allow review without a token, for a private server only |
| `CLAIMSCOPE_METRICS=1` | Serve `/api/metrics` |
| `CLAIMSCOPE_TRUSTED_PROXY_HOPS` | Count the client address from the end of `x-forwarded-for`, 1 behind an AWS load balancer |

## Investigator design

- **Tools** (typed with zod, pure over the loaded artifacts): `get_case`, `score_claim`, `run_scenarios`, `ring_report`, `verify_collision`, `plausibility`, `screen_payee`, `similar_claims`, `search_law`, `draft_referral`, `request_human_review`.
- **Planners:** a deterministic playbook that always works, and an LLM planner (AI SDK tool calling through the Vercel AI Gateway, the Anthropic API or a local OpenAI-compatible server) that falls back to the playbook on any error. The LLM chooses investigation steps. Policy owns the decision: the verifier rejects any recommendation that differs from the policy applied to the evidence, and an LLM run that skips a mandatory tool falls back to the playbook. A report is always built by a pure function from the evidence ledger. Any model text is one capped plain line, shown as an unverified note. `pnpm eval:llm` measures a real model on a fixed, seeded sample of 100 test claims: how often the harness accepts the run, why it falls back, and what the model itself recommended.
- **Guardrails:** narratives, documents, names and places are passed only as quoted data and scanned for instruction-like text. Recommendations are limited to pay, request_info, refer_siu and escalate_human, and never a denial. `refer_siu` needs two distinct strong signal families. Weak-link-only rings never count as strong. A name collision with mismatching identifiers never counts as strong. A confirmed sanctions hit goes to `escalate_human`. `requiresHumanApproval` is always true. Step, tool-call and spend budgets apply across planner phases, and a cancelled request stops further work.

## .NET scoring service

`dotnet/` holds the same scorer in C# (.NET 9) with a small ASP.NET API around it. It is not deployed and the web app does not call it. It shows that `web/data/model.json` is a portable contract, and it is held to the same numbers: its tests score the 244 golden vectors and every case stored in `cases.json` (2,780) and match the recorded raw score, probability, band, conformal label and per-feature attributions to 1e-9.

- `ClaimScope.Scoring` loads the bundle and applies the same validation as `web/lib/model/validate.ts`, so a malformed bundle refuses to load. Scoring is pure and thread-safe.
- `ClaimScope.Api` serves `GET /health`, `GET /v1/model` and `POST /v1/score` with `{"features": {...}}`. A missing, unknown or non-finite feature is a 400 problem document that names it. Bodies over 64 KB are refused. It has no authentication and no rate limiting, so run it behind a gateway.

```
dotnet test dotnet/ClaimScope.sln
dotnet run --project dotnet/src/ClaimScope.Api       # reads web/data/model.json, or set ClaimScope__ModelPath
```

## Security

- Every POST has a byte cap enforced while streaming, a content-type check, zod validation and a rate limit. Errors never echo internals.
- Production CSP, HSTS, frame, referrer, permissions and cross-origin headers are set in `web/next.config.ts`. The CSP allows inline scripts because Next injects its bootstrap inline and nonces would need per-request rendering. The app renders no user-supplied HTML.
- The rate limiter is in memory per serverless instance, so its real ceiling is looser under load. A Vercel firewall rule and a gateway budget are the controls that should back it for any LLM use.
- Pipeline downloads have a byte cap, a deadline, an https-only redirect rule and an optional hash check. The weekly sanctions refresh opens a pull request, and fails if the lists shrink by more than 10%.
- On 28 December 2026 `pip-audit` reported one advisory in the Python pipeline, CVE-2026-92786 in lightgbm 4.7.0 (a crafted text model file can write out of bounds during SHAP prediction). It reported none for PyTorch. No fixed version exists: 4.7.0 is the latest release on PyPI and OSV lists it as affected. Load only model files this pipeline wrote. The pipeline loads one file, `data/interim/model/lightgbm.txt`, which its own train stage writes. The web app and the C# service read `model.json` with their own code and do not use LightGBM.
- An independent security review and a correctness review were run against this code. Their findings are fixed and covered by tests.

## Limits and how to read the numbers

- The simulator defines the fraud. The scores measure how well the stack finds patterns that were planted, not how well it would find fraud in a real book. No real insurer data was used.
- The rules scenarios and the simulator were written by the same author, so their thresholds are not independent.
- Train and validation case risks in `cases.json` are in-sample. Only test-split figures are quoted above.
- Trap cohorts are sampled, not shipped complete, because of the 25 MB artifact cap on `cases.json`.
- Ring membership comes from the ring finder (`models/rings.py`), which reads no simulated truth. The case sample is stratified with the truth, and each case carries the weight that corrects for this. A ring lists every member, but only sampled members have a case file.
- Rings use the whole book. A ring can contain claims reported after the case under investigation, so a handler on the day of the report would see less. The referral figures include this advantage.
- The external benchmark in the original plan (a public vehicle-claims file) was not run: no stable source without credentials was found.
- Statute search misses abstract questions and does not include every schedule (the Road Traffic Act, Money Laundering Regulations and Proceeds of Crime Act schedules are not ingested).
- ClaimScope recommends. It is not a decision system, and nothing here is legal advice.
- The review queue is one file on one server. It has no user accounts. More than one server needs a database.
- The eval gate measures regressions on simulated data. A pass does not show fraud detection skill on real claims.

## Reproduce

Requirements: Python 3.13 with uv, Node 24 with pnpm. Docker is needed only for the compose start. The .NET 9 SDK is needed only for the optional C# service.

```
cd pipeline
uv sync
uv run python -m claimscope.stats19            # downloads STATS19, builds the summary
uv run python -m claimscope.aml all            # sanctions index, benchmark (about 9 min), golden vectors
uv run python -m claimscope.law build          # fetch, chunk, index, evaluate
uv run python -m claimscope.simulate           # the claims book (about 1 min)
uv run python -m claimscope.simulate audit     # leakage audit
uv run python -m claimscope.models             # features, models, rings, cases (about 10 min)
uv run --group torch python -m claimscope.challenger   # PyTorch comparison (about 8 min)
uv run python -m claimscope.powerbi            # Power BI data and project

cd ../web
pnpm install
pnpm eval                                      # investigator scorecard on the real artifacts
pnpm eval:gate                                 # the CI gate, add --write to refresh web/data/quality.json
pnpm dev
```

Checks:

```
cd pipeline && uv run pytest && uv run ruff check . && uv run ruff format --check . && uv run mypy
cd web && pnpm exec tsc --noEmit && pnpm lint && pnpm test && pnpm eval:gate && node ../scripts/check-style.mjs && pnpm build && pnpm exec playwright test
cd dotnet && dotnet test && dotnet format --verify-no-changes
```

**What another machine gives.** The committed model figures were built on a Linux cloud VM. The STATS19 files downloaded there matched the hashes in the manifest. The code before the late-report rule gave LightGBM PR-AUC 0.902 both there and in the earlier laptop build, but not the same digits, and PyTorch 0.827 there against 0.861 on the laptop. Expect the third decimal to move for LightGBM, more for PyTorch, and a slightly different case sample.

Current state of those checks: 668 Python tests (8 need data files that are not committed), 1,556 web tests (1 skipped), 124 browser tests and 392 .NET tests pass, `ruff`, `mypy`, `tsc` and `eslint` are clean. `scripts/check-style.mjs` fails the build on any em dash and on any Markdown file other than this README and `LEARN.md`.

## Deploy

Two targets exist. The AWS one has not been applied. CI runs `terraform fmt` and `terraform validate` on it.

**AWS (`infra/aws`)**: ECS Fargate behind an application load balancer in `eu-west-2`, with health checks, a deployment circuit breaker, CPU autoscaling and 30-day logs. It keeps no review queue, because tasks do not share a disk. Set `certificate_arn` for HTTPS.

```
cd infra/aws
terraform init
terraform apply -target=aws_ecr_repository.web -var image_tag=$TAG
docker build -t "$(terraform output -raw repository_url):$TAG" ../../web && docker push "$(terraform output -raw repository_url):$TAG"
terraform apply -var image_tag=$TAG
```

**Vercel**: the app is in `web/`. From that folder: `vercel deploy --prod`. The data artifacts in `web/data` are committed and shipped with the server functions (`outputFileTracingIncludes`). The LLM planner needs the Vercel AI Gateway, which needs a payment method on the Vercel account. Without it, every investigation uses the deterministic playbook. The weekly workflow `.github/workflows/refresh.yml` rebuilds the sanctions index and opens a pull request when the official lists change. When the repository does not let Actions open pull requests, it pushes the branch and links to it in the run summary.

## Layout

```
pipeline/src/claimscope/   stats19, simulate, aml, law, models, challenger, powerbi, fetch, manifest
pipeline/tests/            668 tests
web/e2e/                   Playwright and WCAG 2.2 AA checks
dotnet/src/                ClaimScope.Scoring (scorer), ClaimScope.Api (HTTP)
dotnet/tests/              xUnit: parity with the golden vectors and stored cases
web/app/                   pages and API routes
web/components/            interface
web/lib/                   contracts, harness, aml, law, model, data, http, evals, quality, feedback, obs
web/evals/                 gate floors and reviewed eval cases
infra/aws/                 Terraform for ECS Fargate
compose.yaml               one-command local start
web/data/                  built artifacts (JSON), served only on the server
powerbi/                   Power BI project, its data and the model checker
scripts/load/              k6 load test for a local build
web/tests/                 vitest suites, golden vectors, fixtures
scripts/check-style.mjs    style gate
.github/workflows/         ci.yml, refresh.yml
```

## Data attribution

Contains public sector information licensed under the Open Government Licence v3.0. Road safety data: Department for Transport. Sanctions: UK Sanctions List, Foreign, Commonwealth and Development Office; OFAC SDN list, U.S. Department of the Treasury. Statutes: legislation.gov.uk, The National Archives.
