import { z } from "zod";
import { IsoDate, IsoDateTime, TrapCategory, Typology, Unit } from "./common";

export const ModelName = z.enum(["rules", "anomaly", "lightgbm", "hybrid"]);
export type ModelName = z.infer<typeof ModelName>;

const SplitStats = z.object({ n: z.number().int(), fraudRate: Unit, from: IsoDate, to: IsoDate });

export const TopPoint = z.object({
  /** Share of claims reviewed, 0 to 100. */
  topPct: z.number(),
  precision: Unit,
  recall: Unit,
  lift: z.number(),
});

export const ModelScore = z.object({
  name: ModelName,
  prAuc: Unit,
  rocAuc: Unit,
  top: z.array(TopPoint),
});

/** Written by the model stage to web/data/metrics_model.json. All values are on the test split. */
export const ModelMetrics = z.object({
  generatedAt: IsoDateTime,
  version: z.string(),
  dataset: z.object({
    claims: z.number().int(),
    fraudRate: Unit,
    features: z.number().int(),
    trapCases: z.number().int(),
    splits: z.object({ train: SplitStats, valid: SplitStats, test: SplitStats }),
  }),
  models: z.array(ModelScore),
  prCurves: z.array(
    z.object({ model: ModelName, points: z.array(z.object({ recall: Unit, precision: Unit })) }),
  ),
  calibration: z.array(
    z.object({ bin: z.number().int(), meanPredicted: Unit, observedRate: Unit, n: z.number().int() }),
  ),
  costCurve: z.array(
    z.object({ reviewPct: z.number(), fraudValueCaughtShare: Unit, netSavingGbp: z.number() }),
  ),
  costAssumptions: z.object({ investigationCostGbp: z.number(), recoveryShare: Unit }),
  /** Trained with this typology removed, evaluated on a test split that includes it. */
  holdout: z.array(
    z.object({
      typology: Typology,
      recall: z.record(z.string(), Unit),
      flaggedShare: Unit,
    }),
  ),
  featureImportance: z.array(z.object({ feature: z.string(), gain: z.number() })),
  /** LightGBM retrained without one feature group and scored on the test split. Not the deployed model. */
  featureGroupAblation: z
    .array(
      z.object({
        group: z.string(),
        featuresRemoved: z.number().int(),
        prAuc: Unit,
        rocAuc: Unit,
      }),
    )
    .optional(),
  /** Single-signal probes of the simulator itself: AUC against the fraud label, 0.5 means no signal. */
  leakageAudit: z
    .array(z.object({ probe: z.string(), auc: Unit, note: z.string() }))
    .optional(),
  /** Population stability index of each feature, train versus the last test quarter. */
  drift: z.array(z.object({ feature: z.string(), psi: z.number() })),
  conformal: z.object({
    alpha: Unit,
    coverage: Unit,
    flagShare: Unit,
    clearShare: Unit,
    uncertainShare: Unit,
  }),
  /** Flag-rate parity checks on synthetic attributes. */
  fairness: z.array(
    z.object({
      attribute: z.string(),
      group: z.string(),
      n: z.number().int(),
      flagRate: Unit,
      fraudRate: Unit,
    }),
  ),
  traps: z.array(
    z.object({
      trap: TrapCategory,
      n: z.number().int(),
      flaggedShare: Unit,
      fraudRate: Unit,
      note: z.string(),
    }),
  ),
});
export type ModelMetrics = z.infer<typeof ModelMetrics>;

/** Written by the AML stage to web/data/metrics_aml.json. */
export const AmlMetrics = z.object({
  generatedAt: IsoDateTime,
  entries: z.number().int(),
  names: z.number().int(),
  thresholds: z.object({ review: Unit, hit: Unit }),
  benchmark: z.object({
    positives: z.number().int(),
    negatives: z.number().int(),
    precision: Unit,
    recall: Unit,
    f1: Unit,
    byPerturbation: z.array(z.object({ type: z.string(), n: z.number().int(), recall: Unit })),
    baselineRapidfuzz: z.object({ precision: Unit, recall: Unit, f1: Unit }),
    hardNegatives: z.object({
      n: z.number().int(),
      /** Share counted as a false positive at the hit threshold only. */
      falsePositiveRate: Unit,
      /** Share that reach at least review status, which is their designed outcome. */
      alertRateAtReview: Unit.optional(),
    }),
    /** Same test set, but hard negatives also count as false positives at review status. */
    strict: z.object({ precision: Unit, recall: Unit, f1: Unit }).optional(),
    /** Same matcher without secondary identifiers, the like-for-like input of the baseline. */
    nameOnly: z.object({ precision: Unit, recall: Unit, f1: Unit }).optional(),
  }),
  latencyMs: z.object({ p50: z.number(), p95: z.number() }),
});
export type AmlMetrics = z.infer<typeof AmlMetrics>;

/** Written by the law stage to web/data/metrics_law.json. */
export const LawMetrics = z.object({
  generatedAt: IsoDateTime,
  chunks: z.number().int(),
  acts: z.array(z.object({ actId: z.string(), title: z.string(), chunks: z.number().int() })),
  eval: z.object({
    questions: z.number().int(),
    recallAt1: Unit,
    recallAt3: Unit,
    recallAt5: Unit,
    mrr: Unit,
    byKind: z.array(z.object({ kind: z.string(), n: z.number().int(), recallAt5: Unit })),
  }),
  /** BM25 score below which search_law reports that nothing relevant was found. */
  abstainScore: z.number(),
});
export type LawMetrics = z.infer<typeof LawMetrics>;

/** Real UK police-recorded collisions, aggregated. Written to web/data/stats19_summary.json. */
export const Stats19Summary = z.object({
  generatedAt: IsoDateTime,
  years: z.array(z.number().int()),
  totals: z.object({
    collisions: z.number().int(),
    vehicles: z.number().int(),
    casualties: z.number().int(),
  }),
  bySeverityYear: z.array(
    z.object({
      year: z.number().int(),
      fatal: z.number().int(),
      serious: z.number().int(),
      slight: z.number().int(),
    }),
  ),
  /** 7 rows Monday to Sunday, 24 columns hour 0 to 23. Collision counts. */
  hourByDow: z.array(z.array(z.number().int()).length(24)).length(7),
  severityBySpeedLimit: z.array(
    z.object({ speedLimit: z.number().int(), collisions: z.number().int(), killedOrSeriousShare: Unit }),
  ),
  /** Casualties per car-type vehicle, the real basis of the occupant plausibility check. */
  casualtiesPerCar: z.array(
    z.object({ casualties: z.number().int(), vehicles: z.number().int(), share: Unit }),
  ),
  /** Pre-binned density for the map. Coordinates are WGS84. */
  hexes: z.array(z.object({ lon: z.number(), lat: z.number(), count: z.number().int() })),
  topForces: z.array(z.object({ force: z.string(), collisions: z.number().int() })),
});
export type Stats19Summary = z.infer<typeof Stats19Summary>;

/** The "ongoing" panel. Rebuilt by the refresh command. Written to web/data/live.json. */
export const Live = z.object({
  builtAt: IsoDateTime,
  sanctions: z.object({
    ukAsOf: IsoDate,
    ofacAsOf: IsoDate,
    ukEntries: z.number().int(),
    ofacEntries: z.number().int(),
    ukDesignatedLast90Days: z.number().int(),
    recentUk: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
        designatedOn: IsoDate,
        regime: z.string(),
      }),
    ),
    byRegimeLast90Days: z.array(z.object({ regime: z.string(), count: z.number().int() })),
  }),
  collisions: z.object({ latestYearInData: z.number().int() }),
});
export type Live = z.infer<typeof Live>;
