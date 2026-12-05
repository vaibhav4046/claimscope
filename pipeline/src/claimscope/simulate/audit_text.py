"""Text probes of the leakage audit: how well wording alone separates fraud from honest claims.

The vocabulary is fitted on the training split only. Five-fold cross-validation on train gives
the in-sample estimate, and the headline AUC is measured on the test split, which no fit has
seen.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from statistics import fmean

import numpy as np
from numpy.typing import NDArray
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold

BoolArray = NDArray[np.bool_]

CV_FOLDS = 5
REGULARISATION_C = 1.0
MIN_DOC_FREQUENCY = 5
MAX_VOCABULARY = 60_000
NGRAMS = (1, 2)


@dataclass(frozen=True)
class TextScore:
    """AUC on the test split, and the cross-validated AUC on train."""

    test_auc: float
    cv_auc: float


def documents_text(documents_json: str) -> str:
    """The body text of every document of one claim as a single string."""
    return " ".join(str(doc["text"]) for doc in json.loads(documents_json))


def _fit(x_rows: object, labels: BoolArray) -> LogisticRegression:
    return LogisticRegression(C=REGULARISATION_C, solver="liblinear").fit(x_rows, labels)


def text_scores(
    train_text: list[str],
    train_label: BoolArray,
    test_text: list[str],
    test_label: BoolArray,
    seed: int,
) -> TextScore:
    """TF-IDF with logistic regression: cross-validated on train, then scored on test."""
    vectoriser = TfidfVectorizer(
        ngram_range=NGRAMS,
        min_df=MIN_DOC_FREQUENCY,
        max_features=MAX_VOCABULARY,
        sublinear_tf=True,
    )
    x_train = vectoriser.fit_transform(train_text)
    x_test = vectoriser.transform(test_text)
    folds = StratifiedKFold(CV_FOLDS, shuffle=True, random_state=seed).split(x_train, train_label)
    held_out = []
    for fit_rows, held_rows in folds:
        model = _fit(x_train[fit_rows], train_label[fit_rows])
        scores = model.decision_function(x_train[held_rows])
        held_out.append(float(roc_auc_score(train_label[held_rows], scores)))
    final = _fit(x_train, train_label)
    test_auc = float(roc_auc_score(test_label, final.decision_function(x_test)))
    return TextScore(test_auc, fmean(held_out))
