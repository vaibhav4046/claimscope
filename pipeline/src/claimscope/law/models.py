"""Pydantic mirrors of the zod contracts in web/lib/contracts/law.ts and metrics.ts.

Python attribute names are snake_case; aliases are the camelCase names the TypeScript side
validates. Dump with ``by_alias=True``.
"""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CONFIG = ConfigDict(frozen=True, populate_by_name=True)

QuestionKind = Literal["paraphrase", "scenario", "investigator", "keyword", "out_of_scope"]


class LawChunk(BaseModel):
    model_config = CONFIG

    id: str
    act_id: str = Field(alias="actId")
    act_title: str = Field(alias="actTitle")
    citation: str
    path: tuple[str, ...]
    heading: str
    text: str
    url: str
    retrieved_on: date = Field(alias="retrievedOn")


class Bm25Params(BaseModel):
    model_config = CONFIG

    k1: float
    b: float


class ActRef(BaseModel):
    model_config = CONFIG

    act_id: str = Field(alias="actId")
    title: str
    url: str
    licence: str


class LawIndex(BaseModel):
    model_config = CONFIG

    version: str
    built_at: str = Field(alias="builtAt")
    params: Bm25Params
    doc_count: int = Field(alias="docCount")
    avg_doc_length: float = Field(alias="avgDocLength")
    doc_lengths: tuple[int, ...] = Field(alias="docLengths")
    postings: dict[str, tuple[tuple[int, int], ...]]
    acts: tuple[ActRef, ...]


class Evidence(BaseModel):
    """A verbatim phrase from a gold chunk showing that the chunk answers the question."""

    model_config = CONFIG

    chunk: str
    quote: str


class EvalQuestion(BaseModel):
    """One evaluation item. ``gold_chunk_ids`` is empty exactly when ``answerable`` is false.

    Kinds, by how the question was written:
    paraphrase: from a provision's text, reworded but still in statute vocabulary (optimistic).
    scenario: a short story about a claim, then a question, written from the provision.
    investigator: how a claims investigator would ask, in desk vocabulary, no copied phrases.
    keyword: two to five words as typed into a search box.
    out_of_scope: the corpus cannot answer it; the right outcome is to abstain.
    ``evidence`` is present on the investigator and keyword items.
    """

    model_config = CONFIG

    id: str
    kind: QuestionKind
    question: str
    gold_chunk_ids: tuple[str, ...] = Field(alias="goldChunkIds")
    answerable: bool
    evidence: tuple[Evidence, ...] = ()


class ActCount(BaseModel):
    model_config = CONFIG

    act_id: str = Field(alias="actId")
    title: str
    chunks: int


class KindRecall(BaseModel):
    model_config = CONFIG

    kind: str
    n: int
    recall_at_5: float = Field(alias="recallAt5")


class EvalSummary(BaseModel):
    model_config = CONFIG

    questions: int
    recall_at_1: float = Field(alias="recallAt1")
    recall_at_3: float = Field(alias="recallAt3")
    recall_at_5: float = Field(alias="recallAt5")
    mrr: float
    by_kind: tuple[KindRecall, ...] = Field(alias="byKind")


class LawMetrics(BaseModel):
    model_config = CONFIG

    generated_at: str = Field(alias="generatedAt")
    chunks: int
    acts: tuple[ActCount, ...]
    eval: EvalSummary
    abstain_score: float = Field(alias="abstainScore")
