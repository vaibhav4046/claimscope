"""The finished simulated world before it is flattened into the claims table."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import polars as pl
from numpy.typing import NDArray

from claimscope.simulate.context import CollisionPool, FloatArray
from claimscope.simulate.groups import Groups
from claimscope.simulate.money import Money
from claimscope.simulate.people import Book, NamePoolEntry
from claimscope.simulate.plan import IntArray, Plan
from claimscope.simulate.suppliers import Pools


@dataclass(frozen=True)
class Inputs:
    """Real or screening data the simulation reads."""

    pool: CollisionPool
    shares: NDArray[np.float64]
    name_pool: list[NamePoolEntry]


@dataclass(frozen=True)
class World:
    """Every array of the book, indexed by claim in generation order."""

    plan: Plan
    pool: CollisionPool
    rows: IntArray
    lon: FloatArray
    lat: FloatArray
    region: IntArray
    groups: Groups
    book: Book
    claimant_of: IntArray
    repairer: IntArray
    solicitor: IntArray
    suppliers: Pools
    payee: list[str]
    money: Money
    lookup: pl.DataFrame
    claim_id: list[str]
