"""Matcher configuration stored in sanctions_index.json under the key "matcher".

The Python reference and the TypeScript runtime both read these numbers from the index, so a
retune by claimscope.aml.bench changes both implementations at once. Weights and adjustments
are chosen on the tuning half of the benchmark; see bench.py for the procedure.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any


@dataclass(frozen=True, slots=True)
class MatcherConfig:
    weight_jaro_winkler: float = 0.5
    weight_coverage: float = 0.2
    weight_trigram: float = 0.3
    weak_alias_factor: float = 0.92
    dob_agree: float = 0.05
    dob_disagree: float = 0.25
    country_agree: float = 0.03
    country_disagree: float = 0.1
    review: float = 0.8
    hit: float = 0.92
    candidate_limit: int = 250
    min_dice: float = 0.2
    rare_token_df: int = 25

    def with_thresholds(self, review: float, hit: float) -> MatcherConfig:
        return replace(self, review=review, hit=hit)


def config_to_json(config: MatcherConfig) -> dict[str, Any]:
    return {
        "weights": {
            "jaroWinkler": config.weight_jaro_winkler,
            "coverage": config.weight_coverage,
            "trigram": config.weight_trigram,
        },
        "weakAliasFactor": config.weak_alias_factor,
        "adjustments": {
            "dobAgree": config.dob_agree,
            "dobDisagree": config.dob_disagree,
            "countryAgree": config.country_agree,
            "countryDisagree": config.country_disagree,
        },
        "thresholds": {"review": config.review, "hit": config.hit},
        "candidates": {
            "limit": config.candidate_limit,
            "minDice": config.min_dice,
            "rareTokenDf": config.rare_token_df,
        },
    }


def config_from_json(raw: dict[str, Any]) -> MatcherConfig:
    weights, adjust = raw["weights"], raw["adjustments"]
    thresholds, candidates = raw["thresholds"], raw["candidates"]
    return MatcherConfig(
        weight_jaro_winkler=float(weights["jaroWinkler"]),
        weight_coverage=float(weights["coverage"]),
        weight_trigram=float(weights["trigram"]),
        weak_alias_factor=float(raw["weakAliasFactor"]),
        dob_agree=float(adjust["dobAgree"]),
        dob_disagree=float(adjust["dobDisagree"]),
        country_agree=float(adjust["countryAgree"]),
        country_disagree=float(adjust["countryDisagree"]),
        review=float(thresholds["review"]),
        hit=float(thresholds["hit"]),
        candidate_limit=int(candidates["limit"]),
        min_dice=float(candidates["minDice"]),
        rare_token_df=int(candidates["rareTokenDf"]),
    )
