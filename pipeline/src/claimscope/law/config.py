"""Retrieval settings shared by the index builder and the query planner.

Field weights are integers on purpose. They multiply term counts, so the index can keep the
contract's integer postings and one document length per chunk: a term in the heading with weight 4
counts as four body occurrences, and the document length grows by the same factor. This is BM25F
with one length normalisation (b) for all fields instead of one per field.

``TUNED`` was chosen by ``uv run python -m claimscope.law tune`` on the tune split of
pipeline/eval/law_questions.json only (see claimscope.law.evaluation for the split rule). The held
out split never takes part in choosing any value here.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FieldWeights:
    """How many times a term counts when it occurs in each part of a provision."""

    act: int
    path: int
    heading: int
    body: int


@dataclass(frozen=True)
class RetrievalConfig:
    """``phrase_weight`` scales pairs of adjacent query terms; 0 turns phrase matching off."""

    weights: FieldWeights
    k1: float
    b: float
    phrase_weight: float


# The engine as first shipped: breadcrumb, heading and body equally weighted, no phrases.
BASELINE = RetrievalConfig(FieldWeights(act=0, path=1, heading=1, body=1), 1.5, 0.75, 0.0)

# The gate keeps an answer, whatever the score threshold says, when the best chunk scores at
# least this many times the strongest single query term: the query matched on several terms at
# once, as a short query such as "money laundering" does while its raw score stays small. The
# tune split cannot move it (see evaluation.py), so it is a judgement, not a fitted value.
RESCUE_CONFIDENCE = 1.5

# A gate threshold is chosen as the lowest one whose keep-plus-reject score is within this of the
# best. On the tune split that score has a standard error of about 0.07 (100 to 115 answerable
# and about 57 out-of-scope questions), so a smaller gap is noise and the lower threshold is
# preferred: wrongly abstaining on a real question costs more than answering an off-topic one.
GATE_TOLERANCE = 0.05

TUNED = RetrievalConfig(FieldWeights(act=3, path=2, heading=8, body=1), 3.0, 0.3, 0.5)
