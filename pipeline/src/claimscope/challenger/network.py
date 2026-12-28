"""The network, its input scaling and its training loop.

The configuration below was fixed before the test split was scored. The only thing chosen from
data is the number of epochs, on the valid split, which is the same use LightGBM makes of it.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import torch
from numpy.typing import NDArray
from sklearn.metrics import average_precision_score
from torch import nn

FloatArray = NDArray[np.float64]
BoolArray = NDArray[np.bool_]

HIDDEN = (64, 32)
DROPOUT = 0.1
LEARNING_RATE = 1e-3
WEIGHT_DECAY = 1e-4
BATCH_SIZE = 1024
MAX_EPOCHS = 60
PATIENCE = 8


@dataclass(frozen=True)
class Scaler:
    """Signed log, then standardise. The mean and spread come from the train split only."""

    mean: FloatArray
    scale: FloatArray

    @staticmethod
    def squash(x: FloatArray) -> FloatArray:
        """Counts and amounts have long tails; a signed log keeps -1 sentinels negative."""
        return np.asarray(np.sign(x) * np.log1p(np.abs(x)), dtype=np.float64)

    @classmethod
    def fit(cls, x_train: FloatArray) -> Scaler:
        squashed = cls.squash(x_train)
        spread = squashed.std(axis=0)
        return cls(squashed.mean(axis=0), np.where(spread > 0, spread, 1.0))

    def transform(self, x: FloatArray) -> torch.Tensor:
        if x.ndim != 2 or x.shape[1] != len(self.mean):
            raise ValueError(f"expected {len(self.mean)} features, got shape {x.shape}")
        if not np.isfinite(x).all():
            raise ValueError("features contain NaN or infinity")
        scaled = (self.squash(x) - self.mean) / self.scale
        return torch.from_numpy(scaled.astype(np.float32))


def build_network(features: int) -> nn.Sequential:
    layers: list[nn.Module] = []
    width = features
    for hidden in HIDDEN:
        layers += [nn.Linear(width, hidden), nn.ReLU(), nn.Dropout(DROPOUT)]
        width = hidden
    layers.append(nn.Linear(width, 1))
    return nn.Sequential(*layers)


@dataclass(frozen=True)
class Fitted:
    network: nn.Sequential
    scaler: Scaler
    best_epoch: int
    valid_pr_auc: float

    def logits(self, x: FloatArray) -> FloatArray:
        """Raw scores (before the sigmoid), so the same calibration code as LightGBM applies."""
        self.network.eval()
        with torch.no_grad():
            out = self.network(self.scaler.transform(x)).squeeze(1)
        return np.asarray(out.numpy(), dtype=np.float64)


def fit_network(
    x_train: FloatArray,
    y_train: BoolArray,
    x_valid: FloatArray,
    y_valid: BoolArray,
    *,
    seed: int,
    max_epochs: int = MAX_EPOCHS,
) -> Fitted:
    """Train on the train split and keep the epoch with the best valid PR-AUC."""
    for name, labels in (("train", y_train), ("valid", y_valid)):
        if labels.all() or not labels.any():
            raise ValueError(f"the {name} split needs both fraud and honest claims")
    torch.manual_seed(seed)
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    scaler = Scaler.fit(x_train)
    inputs = scaler.transform(x_train)
    labels_train = torch.from_numpy(y_train.astype(np.float32))
    network = build_network(x_train.shape[1])
    optimiser = torch.optim.AdamW(network.parameters(), lr=LEARNING_RATE, weight_decay=WEIGHT_DECAY)
    loss_fn = nn.BCEWithLogitsLoss()
    shuffler = torch.Generator().manual_seed(seed)
    best_score, best_epoch, best_state = -1.0, 0, {}
    for epoch in range(1, max_epochs + 1):
        network.train()
        for batch in torch.split(torch.randperm(len(inputs), generator=shuffler), BATCH_SIZE):
            optimiser.zero_grad()
            loss = loss_fn(network(inputs[batch]).squeeze(1), labels_train[batch])
            loss.backward()
            optimiser.step()
        current = Fitted(network, scaler, epoch, 0.0).logits(x_valid)
        score = float(average_precision_score(y_valid, current))
        if score > best_score:
            best_score, best_epoch = score, epoch
            best_state = {k: v.detach().clone() for k, v in network.state_dict().items()}
        elif epoch - best_epoch >= PATIENCE:
            break
    network.load_state_dict(best_state)
    return Fitted(network, scaler, best_epoch, best_score)
