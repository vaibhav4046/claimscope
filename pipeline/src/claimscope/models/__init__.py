"""Model stage: features, fraud scenarios, four models, calibration, export and evidence.

Reads the simulated claims book (data/interim/claims.parquet) and writes the artifacts the web
app loads: web/data/model.json (the deployed LightGBM as a bundle with isotonic calibration,
risk bands and a conformal threshold), cases.json, rings.json and metrics_model.json, plus the
golden vectors that tie the TypeScript scorer to the Python reference. Run it with
``uv run python -m claimscope.models``; see ``__main__`` for the stages.

The claims are simulated and the simulator defines the fraud, so every metric is a benchmark on
injected patterns. Metrics come only from the test split, which no model or threshold saw.
"""
