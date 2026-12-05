"""The pydantic mirrors of the zod contracts, and the stage's JSON writer."""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import polars as pl
import pytest
from pydantic import ValidationError

from claimscope.models.jsonio import read_json, write_json
from claimscope.models.schema import validate_cases, validate_metrics, validate_rings
from claimscope.models.stages_metrics import typology_masks

FEATURES = ["alpha", "beta"]


def valid_location() -> dict[str, Any]:
    return {
        "lat": 51.5,
        "lon": -0.1,
        "policeForce": "Metropolitan Police",
        "roadType": "Single carriageway",
        "speedLimit": 30,
        "junctionDetail": "Not at junction",
        "lightConditions": "Daylight",
        "weather": "Fine",
        "postcodeDistrict": "SW1",
    }


def valid_parties() -> dict[str, Any]:
    return {
        "claimant": {
            "id": "PER-00001",
            "name": "Alex Person",
            "dobYear": 1980,
            "addressId": "ADR-00001",
            "addressLine": "1 High Street",
            "postcodeDistrict": "SW1",
            "phoneId": None,
            "emailId": None,
            "bankId": None,
        },
        "vehicle": {
            "id": "VEH-00001",
            "reg": "AB12 XYZ",
            "make": "Ford",
            "model": "Fiesta",
            "modelYear": 2015,
            "declaredOccupants": 2,
            "injuredCount": 0,
        },
        "repairer": None,
        "solicitor": {"id": "SOL-1", "name": "Smith and Co"},
    }


def valid_assessment() -> dict[str, Any]:
    return {
        "features": {"alpha": 1.0, "beta": 0.0},
        "risk": {
            "raw": -3.2,
            "probability": 0.04,
            "band": "low",
            "conformal": "clear",
            "anomaly": 0.3,
            "rank": 1,
            "expectedLoss": 100.0,
            "contributions": [{"feature": "alpha", "value": 1.0, "contribution": 0.1}],
        },
        "scenarios": [
            {
                "code": "early_claim",
                "label": "Early claim",
                "fired": False,
                "severity": 0.0,
                "evidence": "Reported 400 days after inception.",
            }
        ],
        "screening": {
            "decision": "clear",
            "topScore": 0.2,
            "matches": [],
            "thresholds": {"review": 0.8, "hit": 0.95},
        },
        "truth": {"isFraud": False, "typology": None, "trap": None},
    }


def valid_case() -> dict[str, Any]:
    return {
        "id": "CLM-000001",
        "split": "test",
        "sampleWeight": 12.5,
        "claimType": "own_damage",
        "lossDate": "2024-03-01",
        "reportedDate": "2024-03-02",
        "policyInceptionDate": "2023-01-01",
        "amountClaimed": 2500.0,
        "amountBenchmark": 2100.0,
        "location": valid_location(),
        "policeAttendedClaimed": False,
        "collisionMatch": {
            "found": False,
            "distanceM": None,
            "daysDiff": None,
            "collisionIndex": None,
            "severity": None,
            "vehiclesInRecord": None,
            "casualtiesInRecord": None,
        },
        **valid_parties(),
        "payeeName": "Alex Person",
        "narrative": "A van reversed into me.",
        "documents": [
            {"id": "DOC-1", "kind": "repair_estimate", "title": "Estimate", "text": "Bumper."}
        ],
        "ringId": None,
        **valid_assessment(),
    }


def test_a_valid_case_is_accepted() -> None:
    validate_cases([valid_case()], FEATURES)


def mutated(path: list[str | int], value: object) -> list[dict[str, Any]]:
    case = copy.deepcopy(valid_case())
    node: Any = case
    for key in path[:-1]:
        node = node[key]
    node[path[-1]] = value
    return [case]


@pytest.mark.parametrize(
    ("path", "value"),
    [
        (["id"], "CLM-1"),
        (["sampleWeight"], 0.5),
        (["split"], "holdout"),
        (["risk", "probability"], 1.2),
        (["risk", "band"], "severe"),
        (["risk", "rank"], 0),
        (["risk", "contributions"], [{"feature": "alpha", "value": 1.0, "contribution": 0.1}] * 13),
        (["truth", "typology"], "made_up"),
        (["scenarios", 0, "code"], "made_up"),
        (["claimant", "dobYear"], "1980"),
        (["lossDate"], "01/03/2024"),
        (["documents", 0, "kind"], "email"),
        (["screening", "decision"], "maybe"),
    ],
)
def test_a_bad_value_is_rejected(path: list[str | int], value: object) -> None:
    with pytest.raises(ValidationError):
        validate_cases(mutated(path, value), FEATURES)


def test_unknown_and_missing_keys_are_rejected() -> None:
    extra = copy.deepcopy(valid_case())
    extra["surprise"] = 1
    with pytest.raises(ValidationError):
        validate_cases([extra], FEATURES)
    missing = copy.deepcopy(valid_case())
    del missing["narrative"]
    with pytest.raises(ValidationError):
        validate_cases([missing], FEATURES)


def test_feature_keys_must_equal_the_models() -> None:
    case = valid_case()
    case["features"] = {"alpha": 1.0}
    with pytest.raises(ValueError, match="CLM-000001: feature keys differ"):
        validate_cases([case], FEATURES)


def valid_ring() -> dict[str, Any]:
    return {
        "id": "RING-0001",
        "claimIds": ["CLM-000001", "CLM-000002"],
        "size": 2,
        "totalClaimed": 5000.0,
        "score": 0.75,
        "linkSummary": {"phone": 1},
        "weakLinksOnly": False,
        "nodes": [
            {"id": "CLM-000001", "kind": "claim", "label": "CLM-000001"},
            {"id": "TEL-A", "kind": "phone", "label": "TEL-A"},
        ],
        "links": [{"source": "CLM-000001", "target": "TEL-A", "kind": "phone"}],
        "truthFraudShare": 0.5,
    }


def test_rings_are_checked_against_the_contract() -> None:
    validate_rings([valid_ring()])
    for key, value in (("id", "R-1"), ("claimIds", ["CLM-000001"]), ("score", 2.0), ("size", 1)):
        ring = {**valid_ring(), key: value}
        with pytest.raises(ValidationError):
            validate_rings([ring])
    bad_kind = {**valid_ring(), "links": [{"source": "a", "target": "b", "kind": "ssn"}]}
    with pytest.raises(ValidationError):
        validate_rings([bad_kind])


def test_metrics_reject_an_empty_document() -> None:
    with pytest.raises(ValidationError):
        validate_metrics({})


def test_write_json_is_compact_strict_and_round_trips_doubles(tmp_path: Path) -> None:
    path = tmp_path / "out" / "data.json"
    values = [0.1, 1 / 3, 1e-300, 123456789.123456789, -0.0]
    size = write_json(path, {"v": values, "s": "café"})
    text = path.read_text(encoding="utf-8")
    assert text == '{"v":[0.1,0.3333333333333333,1e-300,123456789.12345679,-0.0],"s":"café"}\n'
    assert size == len(text.encode("utf-8"))
    assert read_json(path)["v"] == values
    assert "\r" not in text


def test_write_json_refuses_nan_and_oversize_files(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="Out of range float"):
        write_json(tmp_path / "nan.json", {"v": float("nan")})
    big = tmp_path / "big.json"
    with pytest.raises(ValueError, match="over the 10 limit"):
        write_json(big, {"v": list(range(100))}, max_bytes=10)
    assert not big.exists()


def test_write_json_indent_matches_the_json_module(tmp_path: Path) -> None:
    path = tmp_path / "indented.json"
    write_json(path, {"a": [1, 2]}, indent=2)
    assert path.read_text(encoding="utf-8") == json.dumps({"a": [1, 2]}, indent=2) + "\n"


def test_typology_masks_treat_honest_claims_as_not_matching() -> None:
    frame = pl.DataFrame({"truth_typology": [None, "early_claim", None, "inflated_repair"]})
    masks = typology_masks(frame)
    assert masks["early_claim"].tolist() == [False, True, False, False]
    assert masks["inflated_repair"].tolist() == [False, False, False, True]
    assert all(mask.dtype == bool for mask in masks.values())
    assert sum(int(mask.sum()) for mask in masks.values()) == 2
