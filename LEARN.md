# LEARN: how ClaimScope works and where it breaks

Every score here comes from **simulated** claims.

## 1. The split: train, valid, test

**Like you are five.** You learn from one pile of flash cards (train). You use a second pile to decide when to stop studying (valid). The third pile stays in a sealed envelope until the exam (test). If you peek, your exam mark means nothing.

**Like an AI engineer.** Claims are split by loss date: train to June 2023, valid July to December 2023, test 2024. A valid claim reported in 2024 is scored but never used to choose anything (section 6). A date split copies real life, where you predict the future from the past. A random split would let claims from one fraud ring sit on both sides and flatter the score.

## 2. The PyTorch network (`pipeline/src/claimscope/challenger/network.py`)

**Like you are five.** 45 facts about a claim go in. Two rows of little calculators mix them. One number comes out: "how worried should we be?"

**Like an AI engineer.** A multilayer perceptron: 45 inputs, 64, 32, 1, with ReLU and 10% dropout. Inputs get a signed log (tames long tails) and are standardised with the **train** mean and spread only. AdamW, binary cross-entropy, the epoch with the best valid PR-AUC is kept. One thread and deterministic algorithms, so a rerun on the same machine gives the same numbers.

**Why PyTorch and not only LightGBM?** To test a belief ("a neural net would do better") with evidence. It did not: 0.827 against 0.902 PR-AUC, and no seed got above 0.860. On tables with a few dozen mixed columns, boosted trees often win: trees cut at thresholds such as "policy under 30 days old", which a small network has to learn the hard way.

## 3. Calibration and conformal sets

**Like you are five.** If you say "70% chance of rain" a hundred times, it should rain about seventy times.

**Like an AI engineer.** Isotonic regression on the first half of valid turns raw scores into probabilities. Split conformal on the second half builds a set ("fraud", "honest" or both) aiming at 90% coverage. Overall coverage is 0.880, but for fraud claims it is only 0.488. An average can hide the group you care about.

## 4. Error bars (`challenger/bootstrap.py`)

**Like you are five.** Pull names out of a hat, putting each back, and see how much your answer wobbles.

**Like an AI engineer.** A cluster bootstrap: claims in one ring, or from one person, travel together because they are not independent. Both models are scored on the same resample, so the interval of the difference is paired and much tighter than comparing two separate intervals.

## 5. Power BI (`pipeline/src/claimscope/powerbi`)

**Like you are five.** One big list of claims in the middle, small lookup lists around it. Draw it and it looks like a star.

**Like an AI engineer.** `FactClaim` holds one row per test claim. Dimensions (date, band, region, ring and so on) filter it. Scenarios are many-to-many, so a bridge table joins them. The simulated truth lives in `FactOutcome`, apart from the queue, so a handler view cannot show the answer. DAX measures are calculations that react to whatever you filter.

**Why Power BI?** A claims team lead works in dashboards. The web app already exists for working one case; the report is for the overview.

**Why generate the files from Python?** One list of tables (`schema.py`) drives both the CSV export and the model, so a renamed column cannot break one and not the other.

## 6. Leakage from time (`models/train.py`, `fit_valid`)

**Like you are five.** You practise for Monday's test. Some answer sheets only arrive on Tuesday. You may not study from them, even though they are about old questions.

**Like an AI engineer.** The split is by the date the accident happened, but a model can only learn from claims that had been **reported** when it was built. 431 valid claims were reported in 2024, inside the test period. They used to stop training, calibrate and pick thresholds. Now every fit reads `splits.fit_valid`, and a test flips the labels of the late claims and checks that nothing learned changes. The effect was tiny (PR-AUC 0.902226 to 0.902236), but you only know that because it was measured.

## 7. Training luck (`challenger/__main__.py`, `seedSpread`)

**Like you are five.** Bake the same cake five times. Each one comes out a little different.

**Like an AI engineer.** A neural net starts from random weights and sees data in a random order, both set by the seed. Over five seeds the test PR-AUC ran from 0.825 to 0.860. The bootstrap interval for one run was only 0.810 to 0.841, because a bootstrap resamples test claims and never retrains. One run and one interval can both look precise and still be luck. The same code also gave 0.861 on another machine: a fixed seed repeats a result on one machine, not across machines.

## 8. A probability is not a certainty (`web/lib/format.ts`)

**Like you are five.** "Almost sure" is not "sure".

**Like an AI engineer.** The calibrator never goes above 99.95%. Printing it with one decimal showed "100.0%", which reads as a leak or a bug. The screen and the report now print 99.95%.

## 9. The language model (`web/scripts/eval-llm.ts`)

**Like you are five.** A new helper may choose which drawers to open. A grown-up checklist checks that the important drawers were opened. If not, the checklist does the job itself.

**Like an AI engineer.** An agent loop: the model picks tools, sees results, then recommends. The harness accepts the run only if every required tool was called and the recommendation equals the policy's. On 20 claims with a local Qwen3 4B, 19 runs skipped a required check (often scoring the claim, despite being told to), and its own answer was acceptable on 11 against 14 for the fixed order. Twenty cases give wide intervals and one small model says nothing about a large one. What it does show is why the guard exists: an instruction in a prompt is a request, a check in code is a rule.

## Ten interview questions

1. **Why did PyTorch lose?** 0.827 against 0.902 PR-AUC on simulated test claims (best of five seeds: 0.860). Tabular data with threshold-like fraud rules suits trees. I did not tune the network on test, so the number is honest rather than best possible.
2. **Why PR-AUC and not accuracy?** About 4% of claims are fraud. Saying "all honest" is 96% accurate and useless. PR-AUC looks at how good the flags are.
3. **What is leakage, and how did you check?** Information at training time that you would not have at decision time. No truth column is a feature, dates do not overlap, scaling is fitted on train only, and nothing is fitted on a claim reported after the test period began. I also measured what remains: shared entities.
4. **What still flatters your score?** The simulator planted the fraud. 13.6% of test fraud shares an entity with train fraud. Labels arrive instantly.
5. **Why a cluster bootstrap?** Claims in a ring rise and fall together. Resampling single claims would pretend there is more independent evidence than there is.
6. **Why report the paired difference as well as two intervals?** Both models see the same claims, so their errors move together. The difference is -0.076, from -0.085 to -0.068, all below zero. Neither interval includes training luck (section 7).
7. **What is conformal coverage and why report it by class?** The share of claims whose true label is in the predicted set. It was 0.880 overall and 0.488 on fraud, so the guarantee is weak exactly where it matters.
8. **Why keep the truth in a separate table?** So the queue page cannot use it, and a test enforces that. In real life the truth does not exist yet when you work the queue.
9. **How do you know the Power BI project is valid?** Schema checks, Microsoft's model loader and key tests. That is not the same as opening it, and until I have opened it I call it unverified.
10. **What would you do with real data?** Time-based backtests over several periods, wait for labels to mature, monitor drift, review fairness by region and age band, and compare the models again from scratch.

## One change you must make yourself

Give fraud more weight in the loss and see what happens.

1. In `network.py`, change `nn.BCEWithLogitsLoss()` to `nn.BCEWithLogitsLoss(pos_weight=torch.tensor(5.0))`.
2. Score on train and valid only, and write the number down. **Do not look at the test split while choosing.** From `pipeline/`, run `uv run --group torch python` and paste:

   ```python
   from claimscope.challenger.network import fit_network
   from claimscope.models.constants import SEED
   from claimscope.models.stages import load_all

   d = load_all()
   x, y, tr, va = d.inputs.x, d.inputs.is_fraud, d.splits.train, d.splits.valid
   print(fit_network(x[tr], y[tr], x[va], y[va], seed=SEED).valid_pr_auc)
   ```
3. Try 1, 5 and 20. Pick by valid only.
4. Only then run `python -m claimscope.challenger` once, and write one sentence: did it help, and why do you think so?

If you can explain why step 2 forbids the test split, you can defend this work.
