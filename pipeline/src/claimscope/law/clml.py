"""Parse legislation.gov.uk CLML into the provisions that are in force today.

``data.xml`` is the latest revised text. It keeps words that were repealed and words that are
enacted but not yet commenced, and flags both. Everything that decides whether text applies today
is in this module:

* ``Status="Repealed"`` or ``Status="Prospective"`` on a Part, Chapter, Pblock or P1group drops
  that whole subtree.
* ``RestrictStartDate`` after today (not yet commenced) or ``RestrictEndDate`` on or before
  today (superseded version) drops the element.
* Inline, ``<Repeal>`` wraps words that no longer apply, unless ``Prospective="true"``: then the
  repeal has not commenced and the words still apply. ``<Addition>`` and ``<Substitution>`` with
  ``Prospective="true"`` are words that have not commenced.

Footnote and commentary markers are empty ``CommentaryRef`` and ``FootnoteRef`` elements and are
dropped, so no marker text reaches the output. Quoted amendment text inside ``BlockAmendment``
belongs to another Act and is never walked as a provision.

ponytail: stdlib ElementTree does not resist entity-expansion attacks. The input is a public
HTTPS download from The National Archives, so that is accepted. Use defusedxml if inputs widen.
"""

from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import dataclass
from datetime import date

from claimscope.law.acts import ActSpec
from claimscope.law.text import clean_text, has_words

NS = "http://www.legislation.gov.uk/namespaces/legislation"
DC_NS = "http://purl.org/dc/elements/1.1/"

STRUCTURE_TAGS = frozenset({"Part", "Chapter", "Pblock", "PsubBlock"})
WALKED_TAGS = STRUCTURE_TAGS | {"P1group", "P1"}
LABELLED_TAGS = frozenset({"P2", "P3", "P4", "P5", "P6", "P7"})
LIST_TAGS = frozenset({"UnorderedList", "OrderedList"})
SKIPPED_BODY_TAGS = frozenset({"CommentaryRef", "FootnoteRef", "Pnumber", "Title", "Number"})
BLOCK_TAGS = frozenset(
    {
        "P1",
        "P1para",
        "P2para",
        "P3para",
        "P4para",
        "P5para",
        "P6para",
        "P7para",
        "Para",
        "Text",
        "ListItem",
        "UnorderedList",
        "OrderedList",
        "BlockText",
        "BlockAmendment",
        "Tabular",
        "table",
        "thead",
        "tbody",
        "tr",
        "th",
        "td",
    }
)


@dataclass(frozen=True)
class Unit:
    """One subsection-level block of a provision. ``label`` is "(1)" or "" for loose text.

    ``parts`` holds the paragraphs or list items of a subsection, in order. The chunker falls
    back to them only when one subsection is far longer than a chunk.
    """

    label: str
    text: str
    parts: tuple[Unit, ...] = ()


@dataclass(frozen=True)
class Provision:
    number: str
    heading: str
    path: tuple[str, ...]
    units: tuple[Unit, ...]


@dataclass(frozen=True)
class ParsedAct:
    title: str
    provisions: tuple[Provision, ...]
    excluded: dict[str, int]
    outside_scope: int


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def exclusion_reason(element: ET.Element, today: str) -> str | None:
    """Why this element does not apply on ``today`` (ISO date), or None when it does."""
    status = element.get("Status")
    if status == "Repealed":
        return "repealed"
    if status == "Prospective":
        return "prospective"
    start = element.get("RestrictStartDate")
    if start is not None and start > today:
        return "not yet commenced"
    end = element.get("RestrictEndDate")
    if end is not None and end <= today:
        return "superseded version"
    return None


def _drops_in_body(element: ET.Element, today: str) -> bool:
    tag = _local(element.tag)
    if tag in SKIPPED_BODY_TAGS:
        return True
    if tag == "Repeal":
        return element.get("Prospective") != "true"
    if tag in {"Addition", "Substitution"} and element.get("Prospective") == "true":
        return True
    return exclusion_reason(element, today) is not None


_TERM_SLUG = re.compile(r"term-(?P<first>[a-z0-9]+)-")


def _unglued_term(text: str) -> str:
    """Drop the slug that CLML sometimes glues before a defined term's words.

    Road Traffic Act 1988 s.151(9)(c) arrives as "term-liability-covered-by-the-terms-of-the-
    policy-or-securityliability covered by the terms of the policy ": the slug is the term in
    hyphens, and the real words start where the slug's first word recurs.
    """
    match = _TERM_SLUG.match(text)
    if match is None:
        return text
    start = text.find(match.group("first"), len("term-") + 1)
    return text[start:] if start > 0 else text


def _flow(element: ET.Element, today: str) -> str:
    """Concatenated text of ``element``'s content, without drop checks on ``element`` itself."""
    first = element.text or ""
    pieces = [_unglued_term(first) if _local(element.tag) == "Term" else first]
    for child in element:
        if isinstance(child.tag, str):
            pieces.append(_render(child, today))
        pieces.append(child.tail or "")
    return "".join(pieces)


def _labelled(element: ET.Element, today: str) -> tuple[str, str]:
    """(label, cleaned body) of a numbered subdivision such as a subsection or paragraph."""
    number = element.find(f"{{{NS}}}Pnumber")
    label = clean_text(_flow(number, today)) if number is not None else ""
    body = clean_text(
        "".join(
            _render(child, today)
            for child in element
            if isinstance(child.tag, str) and child is not number
        )
    )
    return (f"({label})" if label else ""), body


def _render(element: ET.Element, today: str) -> str:
    if _drops_in_body(element, today):
        return ""
    tag = _local(element.tag)
    if tag in LABELLED_TAGS:
        label, body = _labelled(element, today)
        return f" {label} {body} " if has_words(body) else ""
    text = _flow(element, today)
    if tag == "ListItem" and element.get("NumberOverride"):
        text = f"{clean_text(element.get('NumberOverride') or '')} {text}"
    return f" {text} " if tag in BLOCK_TAGS else text


def _parts(subsection: ET.Element, label: str, today: str) -> tuple[Unit, ...]:
    """Paragraphs and list items of a subsection. The lead-in text carries the subsection label."""
    para = subsection.find(f"{{{NS}}}P2para")
    if para is None:
        return ()
    atoms: list[tuple[str, str]] = []
    for child in para:
        if not isinstance(child.tag, str):
            continue
        if _local(child.tag) in LIST_TAGS:
            atoms.extend(("", _render(item, today)) for item in child)
        elif _local(child.tag) in LABELLED_TAGS and exclusion_reason(child, today) is None:
            inner, body = _labelled(child, today)
            atoms.append((f"{label}{inner}", f"{inner} {body}"))
        else:
            atoms.append((label, _render(child, today)))
    parts = [Unit(name or label, clean_text(text)) for name, text in atoms if has_words(text)]
    if len(parts) < 2:
        return ()
    first = parts[0]
    return (Unit(first.label, f"{label} {first.text}".strip()), *parts[1:])


def _units(p1: ET.Element, today: str) -> tuple[Unit, ...]:
    para = p1.find(f"{{{NS}}}P1para")
    # A table can sit beside the P1para (RTA s.162, the index to Part VI), not inside it.
    beside = [] if para is None else [c for c in p1 if c is not para]
    children = [c for c in (*(para if para is not None else p1), *beside) if isinstance(c.tag, str)]
    units: list[Unit] = []
    loose: list[str] = []

    def flush() -> None:
        text = clean_text("".join(loose))
        if has_words(text):
            units.append(Unit("", text))
        loose.clear()

    for child in children:
        if _local(child.tag) == "P2" and exclusion_reason(child, today) is None:
            flush()
            label, body = _labelled(child, today)
            if has_words(body):
                units.append(Unit(label, f"{label} {body}".strip(), _parts(child, label, today)))
        else:
            loose.append(_render(child, today))
    flush()
    return tuple(units)


def _number_of(p1: ET.Element) -> str:
    identifier = p1.get("id", "")
    if "-" in identifier:
        return identifier.split("-", 1)[1]
    pnumber = p1.find(f"{{{NS}}}Pnumber")
    return clean_text(_flow(pnumber, "9999-12-31")) if pnumber is not None else ""


def _structure_label(element: ET.Element, today: str) -> str:
    number = element.find(f"{{{NS}}}Number")
    title = element.find(f"{{{NS}}}Title")
    words = clean_text(_flow(number, today)).split() if number is not None else []
    if words:
        words[0] = words[0].capitalize()
    if title is not None:
        words.append(clean_text(_flow(title, today)))
    return " ".join(words)


def _heading(group: ET.Element | None, today: str) -> str:
    title = group.find(f"{{{NS}}}Title") if group is not None else None
    if title is None:
        return ""
    return clean_text(_flow(title, today)).rstrip(".").strip()


class _Walker:
    def __init__(self, spec: ActSpec, today: str) -> None:
        self.spec = spec
        self.today = today
        self.provisions: list[Provision] = []
        self.excluded: Counter[str] = Counter()
        self.outside_scope = 0

    def walk(self, parent: ET.Element, path: tuple[str, ...]) -> None:
        for child in parent:
            if not isinstance(child.tag, str):
                continue
            tag = _local(child.tag)
            if tag in WALKED_TAGS:
                self._visit(child, tag, path)

    def _visit(self, element: ET.Element, tag: str, path: tuple[str, ...]) -> None:
        reason = exclusion_reason(element, self.today)
        if reason is not None:
            self.excluded[reason] += sum(1 for _ in element.iter(f"{{{NS}}}P1")) or 1
            return
        if tag in STRUCTURE_TAGS:
            self.walk(element, (*path, _structure_label(element, self.today)))
        elif tag == "P1group":
            heading = _heading(element, self.today)
            for p1 in element.findall(f"{{{NS}}}P1"):
                self._add(p1, heading, path)
        else:
            self._add(element, "", path)

    def _add(self, p1: ET.Element, heading: str, path: tuple[str, ...]) -> None:
        reason = exclusion_reason(p1, self.today)
        if reason is not None:
            self.excluded[reason] += 1
            return
        number = _number_of(p1)
        if not self.spec.includes(number):
            self.outside_scope += 1
            return
        units = _units(p1, self.today)
        if units:
            self.provisions.append(Provision(number, heading, path, units))
        else:
            self.excluded["repealed, text dotted out"] += 1


def parse_act(xml: bytes, spec: ActSpec, today: date) -> ParsedAct:
    """In-force provisions of ``spec`` that fall inside its kept ranges, in document order."""
    root = ET.fromstring(xml)
    body = next(root.iter(f"{{{NS}}}Body"), None)
    if body is None:
        raise ValueError(f"{spec.key}: no Body element in CLML")
    title_element = root.find(f".//{{{DC_NS}}}title")
    title = clean_text(title_element.text or "") if title_element is not None else ""
    if not title:
        raise ValueError(f"{spec.key}: no dc:title in CLML metadata")
    walker = _Walker(spec, today.isoformat())
    walker.walk(body, ())
    return ParsedAct(
        title=spec.title_override or title,
        provisions=tuple(walker.provisions),
        excluded=dict(walker.excluded),
        outside_scope=walker.outside_scope,
    )
