"""Turn parsed provisions into retrieval chunks.

One chunk per section or regulation. A provision longer than ``TARGET_WORDS`` is split between
subsections, never inside one, so a chunk always starts at a subsection boundary. A single
subsection longer than the target stays whole.
"""

from __future__ import annotations

from datetime import date

from claimscope.law.acts import ActSpec
from claimscope.law.clml import ParsedAct, Provision, Unit
from claimscope.law.models import LawChunk
from claimscope.law.text import clean_text

TARGET_WORDS = 350


def _word_count(unit: Unit) -> int:
    return len(unit.text.split())


def _expanded(units: tuple[Unit, ...]) -> list[Unit]:
    """Replace each over-long subsection that has paragraphs or list items by those parts."""
    expanded: list[Unit] = []
    for unit in units:
        if _word_count(unit) > TARGET_WORDS and unit.parts:
            expanded.extend(unit.parts)
        else:
            expanded.append(unit)
    return expanded


def _groups(units: tuple[Unit, ...]) -> list[list[Unit]]:
    """Pack consecutive units into groups of at most TARGET_WORDS (one oversize unit alone)."""
    if sum(_word_count(unit) for unit in units) <= TARGET_WORDS:
        return [list(units)]
    groups: list[list[Unit]] = [[]]
    size = 0
    for unit in _expanded(units):
        words = _word_count(unit)
        if groups[-1] and size + words > TARGET_WORDS:
            groups.append([])
            size = 0
        groups[-1].append(unit)
        size += words
    return groups


def _range_suffix(group: list[Unit]) -> str:
    labels = [unit.label for unit in group if unit.label]
    if not labels:
        return ""
    if len(labels) == 1 or labels[0] == labels[-1]:
        return labels[0]
    return f"{labels[0]}-{labels[-1]}"


def _suffixes(groups: list[list[Unit]]) -> list[str]:
    """Id suffix per group: the subsection range, or an ordinal when ranges would collide."""
    if len(groups) == 1:
        return [""]
    ranges = [_range_suffix(group) for group in groups]
    if "" in ranges or len(set(ranges)) < len(ranges):
        return [f"#{position}" for position in range(1, len(groups) + 1)]
    return ranges


def _citation(title: str, reference: str, suffix: str, groups: int) -> str:
    if suffix.startswith("#"):
        return f"{title}, {reference.removesuffix(suffix)} (part {suffix[1:]} of {groups})"
    return f"{title}, {reference}"


def chunk_provision(
    spec: ActSpec, title: str, provision: Provision, retrieved_on: date
) -> list[LawChunk]:
    groups = _groups(provision.units)
    chunks: list[LawChunk] = []
    for group, suffix in zip(groups, _suffixes(groups), strict=True):
        reference = f"{spec.marker}.{provision.number}{suffix}"
        chunks.append(
            LawChunk(
                id=f"{spec.act_id}:{reference}",
                actId=spec.act_id,
                actTitle=title,
                citation=_citation(title, reference, suffix, len(groups)),
                path=provision.path,
                heading=provision.heading,
                text=clean_text(" ".join(unit.text for unit in group)),
                url=spec.provision_url(provision.number),
                retrievedOn=retrieved_on,
            )
        )
    return chunks


def chunk_act(spec: ActSpec, parsed: ParsedAct, retrieved_on: date) -> list[LawChunk]:
    chunks = [
        chunk
        for provision in parsed.provisions
        for chunk in chunk_provision(spec, parsed.title, provision, retrieved_on)
    ]
    ids = [chunk.id for chunk in chunks]
    if len(ids) != len(set(ids)):
        duplicated = sorted({i for i in ids if ids.count(i) > 1})
        raise ValueError(f"{spec.key}: duplicate chunk ids {duplicated[:5]}")
    return chunks
