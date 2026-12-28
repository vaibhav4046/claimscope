"""Generate the Power BI project: a TMDL semantic model and a PBIR report with three pages.

Both follow Microsoft's published project format. The JSON files are checked against
Microsoft's schemas and the TMDL is loaded with Microsoft's Tabular Object Model, but no tool
here can render a report: that needs Power BI Desktop on Windows.
"""

from __future__ import annotations

import json
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from claimscope.powerbi.schema import RELATIONSHIPS, TABLES, Table

NAME = "ClaimScope"
DEFAULT_DATA_FOLDER = "C:\\claimscope\\powerbi\\data\\"
SCHEMAS = "https://developer.microsoft.com/json-schemas/fabric"
PAGE_WIDTH, PAGE_HEIGHT = 1280, 720
M_TYPES = {
    "string": "type text",
    "int64": "Int64.Type",
    "double": "type number",
    "dateTime": "type date",
}
PERCENT, WHOLE, MONEY, SCORE = "0.0%", "#,0", "\\£#,0", "0.000"


@dataclass(frozen=True)
class Measure:
    table: str
    name: str
    dax: str
    format: str
    description: str


HIGH = 'KEEPFILTERS(DimBand[band] IN {"high", "critical"})'
IN_RING = "KEEPFILTERS(DimRing[ring_size] > 0)"

MEASURES: tuple[Measure, ...] = (
    Measure("FactClaim", "Claims", "COUNTROWS(FactClaim)", WHOLE, "Claims in the 2024 queue."),
    Measure(
        "FactClaim",
        "High or Critical Claims",
        f"CALCULATE([Claims], {HIGH})",
        WHOLE,
        "Claims in the two highest risk bands.",
    ),
    Measure(
        "FactClaim",
        "Amount Claimed GBP",
        "SUM(FactClaim[amount_claimed])",
        MONEY,
        "Total claimed. Simulated money.",
    ),
    Measure(
        "FactClaim",
        "Probability Weighted Amount GBP",
        "SUMX(FactClaim, FactClaim[probability] * FactClaim[amount_claimed])",
        MONEY,
        "Amount claimed weighted by the model probability. Not a loss estimate.",
    ),
    Measure(
        "FactClaim",
        "Fraud Probability",
        "AVERAGE(FactClaim[probability])",
        PERCENT,
        "Mean calibrated probability.",
    ),
    Measure(
        "FactOutcome",
        "Fraud Claims (simulated)",
        "CALCULATE(COUNTROWS(FactOutcome), FactOutcome[is_fraud] = 1)",
        WHOLE,
        "Claims the simulator planted as fraud.",
    ),
    Measure(
        "FactOutcome",
        "Fraud Rate (simulated)",
        "DIVIDE([Fraud Claims (simulated)], COUNTROWS(FactOutcome))",
        PERCENT,
        "Share of claims planted as fraud.",
    ),
    Measure(
        "FactOutcome",
        "Precision High or Critical (simulated)",
        f"DIVIDE(CALCULATE([Fraud Claims (simulated)], {HIGH}), [High or Critical Claims])",
        PERCENT,
        "Of the flagged claims, the share planted as fraud.",
    ),
    Measure(
        "FactOutcome",
        "Recall High or Critical (simulated)",
        f"DIVIDE(CALCULATE([Fraud Claims (simulated)], {HIGH}), [Fraud Claims (simulated)])",
        PERCENT,
        "Of the planted fraud, the share flagged.",
    ),
    Measure(
        "FactClaim",
        "Ring Claims",
        f"CALCULATE([Claims], {IN_RING})",
        WHOLE,
        "Claims that belong to a linked ring.",
    ),
    Measure(
        "FactClaim",
        "Ring Amount Claimed GBP",
        f"CALCULATE([Amount Claimed GBP], {IN_RING})",
        MONEY,
        "Amount claimed inside linked rings. Simulated money.",
    ),
    Measure(
        "FactOutcome",
        "Ring Fraud Claims (simulated)",
        f"CALCULATE([Fraud Claims (simulated)], {IN_RING})",
        WHOLE,
        "Planted fraud inside linked rings.",
    ),
    Measure(
        "BridgeClaimScenario",
        "Scenario Hits",
        "COUNTROWS(BridgeClaimScenario)",
        WHOLE,
        "Times a rule scenario fired.",
    ),
    Measure(
        "BridgeClaimScenario",
        "Fraud Share When Fired (simulated)",
        "VAR fired = VALUES(BridgeClaimScenario[claim_id])\n"
        "RETURN CALCULATE([Fraud Rate (simulated)], TREATAS(fired, FactOutcome[claim_id]))",
        PERCENT,
        "Share of the claims where the scenario fired that were planted as fraud.",
    ),
    Measure("PrCurve", "Precision", "AVERAGE(PrCurve[precision])", PERCENT, "Simulated claims."),
    Measure(
        "CalibrationBin",
        "Observed Fraud Rate",
        "AVERAGE(CalibrationBin[observed_rate])",
        PERCENT,
        "Simulated claims.",
    ),
    Measure(
        "HoldoutRecall",
        "Holdout Recall",
        "AVERAGE(HoldoutRecall[recall])",
        PERCENT,
        "Recall on a fraud type left out of training. Simulated claims.",
    ),
)


def stable_id(*parts: str) -> str:
    """A 20 character object name that does not change between runs."""
    return uuid.uuid5(uuid.NAMESPACE_URL, "/".join((NAME, *parts))).hex[:20]


def dumps(data: Any) -> str:
    return json.dumps(data, indent=2, ensure_ascii=True) + "\n"


# ---- semantic model (TMDL) -------------------------------------------------------------------


def tmdl_name(name: str) -> str:
    return name if name.replace("_", "").isalnum() else "'" + name.replace("'", "''") + "'"


def measure_tmdl(measure: Measure) -> str:
    lines = [f"\t/// {measure.description}"]
    head = f"\tmeasure {tmdl_name(measure.name)} ="
    if "\n" in measure.dax:
        lines.append(head)
        lines += [f"\t\t\t{line}" for line in measure.dax.split("\n")]
    else:
        lines.append(f"{head} {measure.dax}")
    lines.append(f"\t\tformatString: {measure.format}")
    return "\n".join(lines)


def m_source(table: Table) -> list[str]:
    types = ", ".join(f'{{"{c.name}", {M_TYPES[c.kind]}}}' for c in table.columns)
    return [
        "let",
        f'    Packed = File.Contents(DataFolder & "{table.file}"),',
        "    Text = Binary.Decompress(Packed, Compression.GZip),",
        "    Rows = Csv.Document(Text, "
        '[Delimiter=",", Encoding=65001, QuoteStyle=QuoteStyle.Csv]),',
        "    Headed = Table.PromoteHeaders(Rows, [PromoteAllScalars=true]),",
        f'    Typed = Table.TransformColumnTypes(Headed, {{{types}}}, "en-US")',
        "in",
        "    Typed",
    ]


def table_tmdl(table: Table) -> str:
    blocks = [f"table {table.name}"]
    blocks += [measure_tmdl(m) for m in MEASURES if m.table == table.name]
    for column in table.columns:
        lines = [f"\tcolumn {column.name}", f"\t\tdataType: {column.kind}"]
        if column.hidden:
            lines.append("\t\tisHidden")
        if column.kind == "dateTime":
            lines.append("\t\tformatString: yyyy-mm-dd")
        lines += ["\t\tsummarizeBy: none", f"\t\tsourceColumn: {column.name}"]
        if column.sort_by:
            lines.append(f"\t\tsortByColumn: {column.sort_by}")
        blocks.append("\n".join(lines))
    partition = [f"\tpartition {table.name} = m", "\t\tmode: import", "\t\tsource ="]
    partition += [f"\t\t\t\t{line}" for line in m_source(table)]
    blocks.append("\n".join(partition))
    return "\n\n".join(blocks) + "\n"


def relationships_tmdl() -> str:
    blocks = []
    for rel in RELATIONSHIPS:
        lines = [f"relationship {rel.source[0]}_{rel.target[0]}"]
        if rel.one_to_one:
            lines += ["\tfromCardinality: one", "\tcrossFilteringBehavior: bothDirections"]
        lines += [
            f"\tfromColumn: {rel.source[0]}.{rel.source[1]}",
            f"\ttoColumn: {rel.target[0]}.{rel.target[1]}",
        ]
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks) + "\n"


def model_tmdl() -> str:
    refs = "\n".join(f"ref table {t.name}" for t in TABLES)
    return (
        "model Model\n\tculture: en-US\n\tdefaultPowerBIDataSourceVersion: powerBI_V3\n"
        "\tdiscourageImplicitMeasures\n\tsourceQueryCulture: en-US\n\n" + refs + "\n"
    )


def expressions_tmdl() -> str:
    return (
        "/// Folder that holds the exported .csv.gz files, ending with a backslash.\n"
        f'expression DataFolder = "{DEFAULT_DATA_FOLDER}" '
        'meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]\n\n'
        "\tannotation PBI_ResultType = Text\n"
    )


def platform(kind: str) -> str:
    return dumps(
        {
            "$schema": f"{SCHEMAS}/gitIntegration/platformProperties/2.0.0/schema.json",
            "metadata": {"type": kind, "displayName": NAME},
            "config": {"version": "2.0", "logicalId": str(uuid.uuid5(uuid.NAMESPACE_URL, kind))},
        }
    )


# ---- report (PBIR) ---------------------------------------------------------------------------


def column(table: str, name: str) -> dict[str, Any]:
    return {
        "field": {"Column": {"Expression": {"SourceRef": {"Entity": table}}, "Property": name}},
        "queryRef": f"{table}.{name}",
        "nativeQueryRef": name,
    }


def measure(name: str) -> dict[str, Any]:
    table = next(m.table for m in MEASURES if m.name == name)
    return {
        "field": {"Measure": {"Expression": {"SourceRef": {"Entity": table}}, "Property": name}},
        "queryRef": f"{table}.{name}",
        "nativeQueryRef": name,
    }


def literal(value: str) -> dict[str, Any]:
    return {"expr": {"Literal": {"Value": value}}}


def quoted(text: str) -> dict[str, Any]:
    return literal("'" + text.replace("'", "''") + "'")


@dataclass(frozen=True)
class Visual:
    name: str
    kind: str
    box: tuple[int, int, int, int]
    roles: dict[str, list[dict[str, Any]]]
    title: str = ""
    text: str = ""
    sort: dict[str, Any] | None = None
    ascending: bool = True


def visual_json(page: str, visual: Visual, order: int) -> dict[str, Any]:
    x, y, width, height = visual.box
    body: dict[str, Any] = {"visualType": visual.kind}
    if visual.roles:
        body["query"] = {
            "queryState": {role: {"projections": items} for role, items in visual.roles.items()}
        }
        if visual.sort:
            body["query"]["sortDefinition"] = {
                "sort": [
                    {
                        "field": visual.sort["field"],
                        "direction": "Ascending" if visual.ascending else "Descending",
                    }
                ]
            }
    if visual.text:
        body["objects"] = {
            "general": [{"properties": {"paragraphs": [{"textRuns": [{"value": visual.text}]}]}}]
        }
    if visual.title:
        body["visualContainerObjects"] = {
            "title": [{"properties": {"show": literal("true"), "text": quoted(visual.title)}}]
        }
    return {
        "$schema": f"{SCHEMAS}/item/report/definition/visualContainer/2.0.0/schema.json",
        "name": stable_id(page, visual.name),
        "position": {
            "x": x,
            "y": y,
            "z": order,
            "width": width,
            "height": height,
            "tabOrder": order,
        },
        "visual": body,
    }


def note(text: str) -> Visual:
    return Visual("note", "textbox", (16, 8, 1248, 48), {}, text=text)


def card(name: str, x: int, width: int = 300) -> Visual:
    return Visual(name, "card", (x, 64, width, 96), {"Values": [measure(name)]})


def slicer(table: str, name: str, x: int, title: str) -> Visual:
    return Visual(
        f"slicer {name}",
        "slicer",
        (x, 168, 300, 72),
        {"Values": [column(table, name)]},
        title=title,
    )


def chart(
    name: str,
    kind: str,
    box: tuple[int, int, int, int],
    category: dict[str, Any],
    value: dict[str, Any],
    *,
    series: dict[str, Any] | None = None,
    sort: dict[str, Any] | None = None,
) -> Visual:
    roles = {"Category": [category], "Y": [value]}
    if series:
        roles["Series"] = [series]
    return Visual(name, kind, box, roles, title=name, sort=sort)


def grid(
    name: str,
    box: tuple[int, int, int, int],
    fields: list[dict[str, Any]],
    sort: dict[str, Any],
    ascending: bool = True,
) -> Visual:
    return Visual(
        name, "tableEx", box, {"Values": fields}, title=name, sort=sort, ascending=ascending
    )


QUEUE_PAGE = (
    note(
        "Claim queue. SIMULATED claims. The score orders claims for a person to check. "
        "It does not decide anything."
    ),
    card("Claims", 16),
    card("High or Critical Claims", 332),
    card("Amount Claimed GBP", 648),
    card("Probability Weighted Amount GBP", 964),
    slicer("DimBand", "band", 16, "Risk band"),
    slicer("DimClaimType", "claim_type", 332, "Claim type"),
    slicer("DimRegion", "region", 648, "Region"),
    grid(
        "Claims to check first (SIMULATED scores)",
        (16, 248, 1248, 456),
        [
            column("FactClaim", "queue_rank"),
            column("FactClaim", "claim_id"),
            column("DimBand", "band"),
            column("FactClaim", "probability"),
            column("FactClaim", "amount_claimed"),
            column("DimClaimType", "claim_type"),
            column("DimRegion", "region"),
            column("FactClaim", "top_reasons"),
            column("FactClaim", "ring_id"),
        ],
        column("FactClaim", "queue_rank"),
    ),
)

PATTERNS_PAGE = (
    note(
        "Fraud patterns. SIMULATED claims: every fraud label here was planted by the simulator. "
        "These are not real fraud rates."
    ),
    card("Fraud Claims (simulated)", 16),
    card("Fraud Rate (simulated)", 332),
    card("Precision High or Critical (simulated)", 648),
    card("Recall High or Critical (simulated)", 964),
    chart(
        "Planted fraud by type (SIMULATED)",
        "clusteredBarChart",
        (16, 168, 616, 264),
        column("FactOutcome", "typology"),
        measure("Fraud Claims (simulated)"),
    ),
    chart(
        "Planted fraud rate by region (SIMULATED)",
        "clusteredBarChart",
        (648, 168, 616, 264),
        column("DimRegion", "region"),
        measure("Fraud Rate (simulated)"),
    ),
    grid(
        "Rule scenarios (SIMULATED)",
        (16, 440, 616, 264),
        [
            column("DimScenario", "scenario"),
            measure("Scenario Hits"),
            measure("Fraud Share When Fired (simulated)"),
        ],
        measure("Scenario Hits"),
        ascending=False,
    ),
    grid(
        "Linked claim rings (SIMULATED)",
        (648, 440, 616, 264),
        [
            column("DimRing", "ring_id"),
            column("DimRing", "ring_size"),
            column("DimRing", "weak_links_only"),
            measure("Ring Claims"),
            measure("Ring Amount Claimed GBP"),
            measure("Ring Fraud Claims (simulated)"),
        ],
        measure("Ring Fraud Claims (simulated)"),
        ascending=False,
    ),
)

QUALITY_PAGE = (
    note(
        "Model quality on 77,964 SIMULATED 2024 claims. LightGBM is deployed. PyTorch is a "
        "challenger. Intervals are 95 percent cluster bootstrap."
    ),
    grid(
        "Test scores with intervals (SIMULATED)",
        (16, 64, 616, 320),
        [column("ModelMetric", c) for c in ("model", "metric", "value", "ci_low", "ci_high")],
        column("ModelMetric", "metric"),
    ),
    chart(
        "Precision against recall (SIMULATED)",
        "lineChart",
        (648, 64, 616, 320),
        column("PrCurve", "recall"),
        measure("Precision"),
        series=column("PrCurve", "model"),
    ),
    chart(
        "Calibration: observed rate by predicted probability (SIMULATED)",
        "lineChart",
        (16, 392, 616, 312),
        column("CalibrationBin", "bin_label"),
        measure("Observed Fraud Rate"),
        series=column("CalibrationBin", "model"),
        sort=column("CalibrationBin", "bin_label"),
    ),
    chart(
        "Recall on fraud types left out of training (SIMULATED)",
        "clusteredBarChart",
        (648, 392, 616, 312),
        column("HoldoutRecall", "typology"),
        measure("Holdout Recall"),
        series=column("HoldoutRecall", "model"),
    ),
)

PAGES: tuple[tuple[str, str, tuple[Visual, ...]], ...] = (
    ("queue", "Claim queue", QUEUE_PAGE),
    ("patterns", "Fraud patterns", PATTERNS_PAGE),
    ("quality", "Model quality", QUALITY_PAGE),
)


def project_files() -> dict[str, str]:
    """Every file of the project, keyed by its path under the powerbi folder."""
    model, report = f"{NAME}.SemanticModel", f"{NAME}.Report"
    files = {
        f"{NAME}.pbip": dumps(
            {
                "$schema": f"{SCHEMAS}/pbip/pbipProperties/1.0.0/schema.json",
                "version": "1.0",
                "artifacts": [{"report": {"path": report}}],
                "settings": {"enableAutoRecovery": True},
            }
        ),
        f"{model}/.platform": platform("SemanticModel"),
        f"{model}/definition.pbism": dumps(
            {
                "$schema": f"{SCHEMAS}/item/semanticModel/definitionProperties/1.0.0/schema.json",
                "version": "4.0",
                "settings": {},
            }
        ),
        f"{model}/definition/database.tmdl": "database\n\tcompatibilityLevel: 1567\n",
        f"{model}/definition/model.tmdl": model_tmdl(),
        f"{model}/definition/expressions.tmdl": expressions_tmdl(),
        f"{model}/definition/relationships.tmdl": relationships_tmdl(),
        f"{report}/.platform": platform("Report"),
        f"{report}/definition.pbir": dumps(
            {
                "$schema": f"{SCHEMAS}/item/report/definitionProperties/2.0.0/schema.json",
                "version": "4.0",
                "datasetReference": {"byPath": {"path": f"../{model}"}},
            }
        ),
        f"{report}/definition/version.json": dumps(
            {
                "$schema": f"{SCHEMAS}/item/report/definition/versionMetadata/1.0.0/schema.json",
                "version": "2.0.0",
            }
        ),
        f"{report}/definition/report.json": dumps(
            {
                "$schema": f"{SCHEMAS}/item/report/definition/report/2.0.0/schema.json",
                "themeCollection": {},
            }
        ),
    }
    for table in TABLES:
        files[f"{model}/definition/tables/{table.name}.tmdl"] = table_tmdl(table)
    order = [stable_id(key) for key, _, _ in PAGES]
    files[f"{report}/definition/pages/pages.json"] = dumps(
        {
            "$schema": f"{SCHEMAS}/item/report/definition/pagesMetadata/1.0.0/schema.json",
            "pageOrder": order,
            "activePageName": order[0],
        }
    )
    for key, title, visuals in PAGES:
        folder = f"{report}/definition/pages/{stable_id(key)}"
        files[f"{folder}/page.json"] = dumps(
            {
                "$schema": f"{SCHEMAS}/item/report/definition/page/2.0.0/schema.json",
                "name": stable_id(key),
                "displayName": title,
                "displayOption": "FitToPage",
                "height": PAGE_HEIGHT,
                "width": PAGE_WIDTH,
            }
        )
        for index, visual in enumerate(visuals):
            data = visual_json(key, visual, index)
            files[f"{folder}/visuals/{data['name']}/visual.json"] = dumps(data)
    return files


def write_project(folder: Path) -> None:
    for relative, content in project_files().items():
        path = folder / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")
