"""What a fit may read. A claim that was reported after the test period began was not known when
the model would have been built, so it must not stop, calibrate or choose anything."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import polars as pl
from models_fixtures import claim, claims_frame

from claimscope.models.calibration import fit_calibration
from claimscope.models.train import split_rows

TEST_START = date(2024, 1, 1)
LATE = (TEST_START, TEST_START + timedelta(days=40))


def book() -> pl.DataFrame:
    """200 train, 400 valid and 50 test claims. The last two valid claims were reported late."""
    rows = []
    index = 0
    for split, loss, count in (
        ("train", date(2023, 1, 2), 200),
        ("valid", date(2023, 8, 1), 400),
        ("test", TEST_START, 50),
    ):
        for offset in range(count):
            late = split == "valid" and offset >= count - len(LATE)
            reported = LATE[offset - (count - len(LATE))] if late else loss + timedelta(days=3)
            rows.append(
                claim(
                    index,
                    split=split,
                    loss_date=loss + timedelta(days=offset % 60),
                    reported_date=reported if late else loss + timedelta(days=offset % 60 + 3),
                )
            )
            index += 1
    return claims_frame(rows)


def test_late_reported_valid_claims_are_scored_but_never_used_to_fit() -> None:
    frame = book()
    splits = split_rows(frame)
    assert len(splits.valid) == 400
    assert len(splits.fit_valid) == 398
    reported = frame["reported_date"].to_numpy()
    assert reported[splits.fit_valid].max() < np.datetime64(TEST_START)
    assert set(splits.fit_valid) < set(splits.valid)


def test_the_labels_of_late_reports_cannot_move_the_calibration() -> None:
    frame = book()
    splits = split_rows(frame)
    rng = np.random.default_rng(3)
    raw = rng.normal(size=frame.height)
    labels = rng.random(frame.height) < 1 / (1 + np.exp(-2 * raw))
    flipped = labels.copy()
    late = np.setdiff1d(splits.valid, splits.fit_valid)
    flipped[late] = ~flipped[late]

    def fitted(y: np.ndarray) -> tuple[object, ...]:
        rows = splits.fit_valid
        found = fit_calibration(raw[rows], y[rows], frame["loss_date"][rows.tolist()])
        return found.qhat, found.cuts, tuple(found.calibrator.x), tuple(found.calibrator.y)

    assert fitted(labels) == fitted(flipped)
