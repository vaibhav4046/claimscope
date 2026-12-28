"""A small PyTorch network that challenges the deployed LightGBM model on the same split.

Nothing here is deployed. LightGBM stays in production unless the comparison says otherwise.
The claims are simulated, so every score this package produces is a benchmark on planted fraud
patterns, not a prediction of performance on real claims.
"""
