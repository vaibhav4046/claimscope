/** Section ids, shared by the sections and the "On this page" list so a link can never go stale. */
export const ANCHOR = {
  harness: "harness",
  harnessOverall: "harness-overall",
  harnessCohorts: "harness-cohorts",
  harnessAblations: "harness-ablations",
  harnessInjection: "harness-injection",
  harnessConfusion: "harness-confusion",
  harnessFailures: "harness-failures",
  models: "models",
  modelsCompare: "models-compare",
  modelsPrCurves: "models-pr-curves",
  modelsCalibration: "models-calibration",
  modelsCost: "models-cost",
  modelsHoldout: "models-holdout",
  modelsDrift: "models-drift",
  modelsConformal: "models-conformal",
  modelsFairness: "models-fairness",
  modelsTraps: "models-traps",
  modelsImportance: "models-importance",
  aml: "aml",
  amlCompare: "aml-compare",
  amlPerturbation: "aml-perturbation",
  law: "law",
  lawRetrieval: "law-retrieval",
  lawKinds: "law-kinds",
  lawActs: "law-acts",
  quality: "quality",
  qualityDecisions: "quality-decisions",
  qualitySearch: "quality-search",
  qualityFaithful: "quality-faithful",
} as const;

export interface JumpLink {
  id: string;
  label: string;
  children?: readonly JumpLink[];
}

export const JUMP_LINKS: readonly JumpLink[] = [
  {
    id: ANCHOR.harness,
    label: "Harness scorecard",
    children: [
      { id: ANCHOR.harnessOverall, label: "Overall" },
      { id: ANCHOR.harnessCohorts, label: "By cohort" },
      { id: ANCHOR.harnessAblations, label: "Ablations" },
      { id: ANCHOR.harnessInjection, label: "Injection stability" },
      { id: ANCHOR.harnessConfusion, label: "Confusion matrix" },
      { id: ANCHOR.harnessFailures, label: "Worst failures" },
    ],
  },
  {
    id: ANCHOR.models,
    label: "Model metrics",
    children: [
      { id: ANCHOR.modelsCompare, label: "Model comparison" },
      { id: ANCHOR.modelsPrCurves, label: "Precision and recall" },
      { id: ANCHOR.modelsCalibration, label: "Calibration" },
      { id: ANCHOR.modelsCost, label: "Cost curve" },
      { id: ANCHOR.modelsHoldout, label: "Hold one pattern out" },
      { id: ANCHOR.modelsDrift, label: "Drift" },
      { id: ANCHOR.modelsConformal, label: "Conformal coverage" },
      { id: ANCHOR.modelsFairness, label: "Flag-rate parity" },
      { id: ANCHOR.modelsTraps, label: "Trap behaviour" },
      { id: ANCHOR.modelsImportance, label: "Feature importance" },
    ],
  },
  { id: ANCHOR.aml, label: "AML screening" },
  { id: ANCHOR.law, label: "Law retrieval" },
  { id: ANCHOR.quality, label: "Quality gate" },
];
