"""In-force detection and provision extraction on small synthetic CLML documents."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import date

import pytest

from claimscope.law.acts import ActSpec
from claimscope.law.clml import DC_NS, NS, ParsedAct, exclusion_reason, parse_act

TODAY = date(2026, 6, 1)
WHOLE = ActSpec("ukpga/2000/1", "section", "test")


def document(body: str, *, title: str | None = "Test Act 2000") -> bytes:
    metadata = f"<dc:title>{title}</dc:title>" if title is not None else ""
    return (
        f'<Legislation xmlns="{NS}" xmlns:dc="{DC_NS}"><Metadata>{metadata}</Metadata>'
        f"<Primary><Body>{body}</Body></Primary></Legislation>"
    ).encode()


def section(number: str, heading: str, *subsections: str, attrs: str = "") -> str:
    inner = "".join(
        f"<P2><Pnumber>{i}</Pnumber><P2para><Text>{text}</Text></P2para></P2>"
        for i, text in enumerate(subsections, start=1)
    )
    return (
        f"<P1group><Title>{heading}.</Title>"
        f'<P1 id="section-{number}" {attrs}><Pnumber>{number}</Pnumber>'
        f"<P1para>{inner}</P1para></P1>"
        "</P1group>"
    )


def parse(body: str, spec: ActSpec = WHOLE, today: date = TODAY) -> ParsedAct:
    return parse_act(document(body), spec, today)


def test_extracts_heading_number_path_and_labelled_subsections() -> None:
    body = (
        "<Part><Number>PART 1</Number><Title>Offences</Title>"
        + section("1", "First thing", "One text here.", "Two text here.")
        + section("2", "Second thing", "Only text.")
        + "</Part>"
    )
    parsed = parse(body)
    assert parsed.title == "Test Act 2000"
    first, second = parsed.provisions
    assert (first.number, first.heading, first.path) == ("1", "First thing", ("Part 1 Offences",))
    assert [(unit.label, unit.text) for unit in first.units] == [
        ("(1)", "(1) One text here."),
        ("(2)", "(2) Two text here."),
    ]
    assert (second.number, second.units[0].label) == ("2", "(1)")
    assert parsed.excluded == {}
    assert parsed.outside_scope == 0


def test_title_override_replaces_the_metadata_title() -> None:
    spec = ActSpec("ukpga/2000/1", "section", "test", title_override="Plain Title")
    assert parse(section("1", "H", "Text."), spec).title == "Plain Title"


@pytest.mark.parametrize(
    ("wrapper", "reason"),
    [
        ('<Part Status="Repealed"><Number>PART 2</Number>{inner}</Part>', "repealed"),
        (
            '<Chapter Status="Prospective"><Number>CHAPTER 1</Number>{inner}</Chapter>',
            "prospective",
        ),
        ('<Pblock RestrictStartDate="2030-01-01">{inner}</Pblock>', "not yet commenced"),
        ('<Pblock RestrictEndDate="2020-01-01">{inner}</Pblock>', "superseded version"),
    ],
)
def test_structural_status_and_dates_drop_the_whole_subtree(wrapper: str, reason: str) -> None:
    inner = section("5", "Gone", "Dropped.") + section("6", "Also gone", "Dropped too.")
    parsed = parse(wrapper.format(inner=inner) + section("7", "Kept", "Kept text."))
    assert [p.number for p in parsed.provisions] == ["7"]
    assert parsed.excluded == {reason: 2}


def test_a_single_provision_can_be_excluded_on_its_own() -> None:
    body = section("1", "Old", "Old text.", attrs='Status="Repealed"') + section("2", "New", "New.")
    parsed = parse(body)
    assert [p.number for p in parsed.provisions] == ["2"]
    assert parsed.excluded == {"repealed": 1}


def test_a_provision_with_only_dotted_out_text_is_counted_not_emitted() -> None:
    parsed = parse(section("3", "Repealed", "...", "...") + section("4", "Live", "Live text."))
    assert [p.number for p in parsed.provisions] == ["4"]
    assert parsed.excluded == {"repealed, text dotted out": 1}


def test_exclusion_reason_boundaries() -> None:
    def element(**attrs: str) -> ET.Element:
        return ET.Element("P1", attrs)

    today = "2026-06-01"
    assert exclusion_reason(element(), today) is None
    assert exclusion_reason(element(RestrictStartDate="2026-06-01"), today) is None
    assert exclusion_reason(element(RestrictStartDate="2026-06-02"), today) == "not yet commenced"
    assert exclusion_reason(element(RestrictEndDate="2026-06-02"), today) is None
    assert exclusion_reason(element(RestrictEndDate="2026-06-01"), today) == "superseded version"
    assert (
        exclusion_reason(element(Status="Repealed", RestrictStartDate="2030-01-01"), today)
        == "repealed"
    )


def test_inline_repeals_and_prospective_words() -> None:
    text = (
        "Keep <Repeal>repealed words</Repeal>this. "
        '<Repeal Prospective="true">still in force</Repeal> stays. '
        '<Addition Prospective="true">future insertion</Addition>'
        "<Addition>live insertion</Addition> "
        '<Substitution Prospective="true">future swap</Substitution>'
        "<Substitution>live swap</Substitution> end."
    )
    provision = parse(section("1", "Inline", text)).provisions[0]
    assert (
        provision.units[0].text
        == "(1) Keep this. still in force stays. live insertion live swap end."
    )


def test_footnote_and_commentary_markers_leave_no_trace() -> None:
    text = 'Words<CommentaryRef Ref="c1"/> with a marker<FootnoteRef Ref="f1"/> inside.'
    assert (
        parse(section("1", "Notes", text)).provisions[0].units[0].text
        == "(1) Words with a marker inside."
    )


def test_quoted_amendment_provisions_are_not_walked_as_provisions() -> None:
    quoted = (
        "<BlockAmendment><P1group><Title>Quoted heading</Title>"
        '<P1 id="section-5A"><Pnumber>5A</Pnumber><P1para><Text>Quoted body.</Text></P1para></P1>'
        "</P1group></BlockAmendment>"
    )
    parsed = parse(section("5", "Host", f"After section 5 insert {quoted}"))
    assert [p.number for p in parsed.provisions] == ["5"]
    assert "Quoted body." in parsed.provisions[0].units[0].text


def test_ranges_keep_letter_suffixes_and_count_the_rest_as_outside_scope() -> None:
    spec = ActSpec("ukpga/2000/1", "section", "test", ((2, 2),))
    body = "".join(section(n, f"Section {n}", "Text.") for n in ("1", "2", "2A", "3"))
    parsed = parse(body, spec)
    assert [p.number for p in parsed.provisions] == ["2", "2A"]
    assert parsed.outside_scope == 2


def test_paragraphs_become_parts_of_their_subsection() -> None:
    paragraphs = (
        "<P2><Pnumber>1</Pnumber><P2para><Text>A person commits an offence if -</Text>"
        "<P3><Pnumber>a</Pnumber><P3para><Text>first thing,</Text></P3para></P3>"
        "<P3><Pnumber>b</Pnumber><P3para><Text>second thing.</Text></P3para></P3>"
        "</P2para></P2>"
    )
    body = (
        '<P1group><Title>Offence.</Title><P1 id="section-9"><Pnumber>9</Pnumber>'
        f"<P1para>{paragraphs}</P1para></P1></P1group>"
    )
    (unit,) = parse(body).provisions[0].units
    assert unit.text == "(1) A person commits an offence if - (a) first thing, (b) second thing."
    assert [(part.label, part.text) for part in unit.parts] == [
        ("(1)", "(1) A person commits an offence if -"),
        ("(1)(a)", "(a) first thing,"),
        ("(1)(b)", "(b) second thing."),
    ]


def test_unnumbered_section_text_is_a_single_loose_unit() -> None:
    body = (
        '<P1group><Title>Short title.</Title><P1 id="section-16"><Pnumber>16</Pnumber>'
        "<P1para><Text>This Act may be cited as the Test Act 2000.</Text></P1para></P1></P1group>"
    )
    (unit,) = parse(body).provisions[0].units
    assert (unit.label, unit.text) == ("", "This Act may be cited as the Test Act 2000.")


def test_text_is_clean_ascii_punctuation() -> None:
    dash = chr(0x2014)
    provision = parse(
        section("1", "Dashes", f"A{dash}B and {chr(0x2019)}quoted{chr(0x2019)}")
    ).provisions[0]
    assert provision.units[0].text == "(1) A - B and 'quoted'"


def test_a_document_without_body_or_title_is_rejected() -> None:
    no_body = (
        f'<Legislation xmlns="{NS}" xmlns:dc="{DC_NS}">'
        "<Metadata><dc:title>T</dc:title></Metadata></Legislation>"
    )
    with pytest.raises(ValueError, match="no Body"):
        parse_act(no_body.encode(), WHOLE, TODAY)
    with pytest.raises(ValueError, match="no dc:title"):
        parse_act(document(section("1", "H", "T."), title=None), WHOLE, TODAY)


def test_a_defined_term_with_its_slug_glued_on_keeps_only_the_words() -> None:
    glued = "term-liability-covered-by-the-policy-or-securityliability covered by the policy "
    body = (
        '<P1group><Title>Duty.</Title><P1 id="section-9"><Pnumber>9</Pnumber><P1para><P2>'
        f"<Pnumber>1</Pnumber><P2para><Text>{chr(0x201C)}<Term>{glued}</Term>{chr(0x201D)} means "
        "a liability.</Text></P2para></P2></P1para></P1></P1group>"
    )
    (unit,) = parse(body).provisions[0].units
    assert unit.text == '(1) "liability covered by the policy " means a liability.'
    ordinary = body.replace(glued, "plain term")
    assert parse(ordinary).provisions[0].units[0].text == '(1) "plain term" means a liability.'


def test_a_table_beside_the_provision_paragraph_is_kept() -> None:
    body = (
        '<P1group><Title>Index.</Title><P1 id="section-162"><Pnumber>162</Pnumber>'
        "<P1para><Text>The expressions below are defined.</Text></P1para>"
        "<Tabular><table><tbody><tr><td>Accident</td><td>Section 161(3)</td></tr>"
        "<tr><td>Hospital</td><td>Section 161(1)</td></tr></tbody></table></Tabular></P1></P1group>"
    )
    (unit,) = parse(body).provisions[0].units
    assert unit.text == (
        "The expressions below are defined. Accident Section 161(3) Hospital Section 161(1)"
    )
