/**
 * Six abridged statute excerpts for fixtures. The text is shortened and paraphrased close to
 * the statute and is marked as such, so it must never be quoted as the authoritative wording.
 * The index uses the reference tokeniser (no stemming); the real law library may stem, so this
 * index is for fixtures only.
 */
import type { LawChunk, LawIndex } from "../../lib/contracts";
import { BM25_B, BM25_K1, lawTokens } from "../../tests/fixtures/reference-deps";
import { FIXED_DATE, FIXED_TIME } from "./rng";

const NOTE = "[Abridged excerpt for a test fixture, not the authoritative text.]";
const BASE = "https://www.legislation.gov.uk";

interface Seed {
  readonly act: string;
  readonly title: string;
  readonly path: string;
  readonly section: string;
  readonly heading: string;
  readonly text: string;
}

const SEEDS: readonly Seed[] = [
  {
    act: "ukpga-2006-35", title: "Fraud Act 2006", path: "ukpga/2006/35", section: "1", heading: "Fraud",
    text: "A person is guilty of fraud if he is in breach of section 2 (fraud by false representation), section 3 (fraud by failing to disclose information) or section 4 (fraud by abuse of position). On conviction on indictment the maximum penalty is imprisonment for a term not exceeding 10 years or a fine, or both.",
  },
  {
    act: "ukpga-2006-35", title: "Fraud Act 2006", path: "ukpga/2006/35", section: "2", heading: "Fraud by false representation",
    text: "A person is in breach of this section if he dishonestly makes a false representation and intends, by making the representation, to make a gain for himself or another, or to cause loss to another or expose another to a risk of loss. A representation is false if it is untrue or misleading and the person making it knows that it is, or might be, untrue or misleading.",
  },
  {
    act: "ukpga-2015-4", title: "Insurance Act 2015", path: "ukpga/2015/4", section: "12", heading: "Remedies for fraudulent claims",
    text: "If the insured makes a fraudulent claim under a contract of insurance, the insurer is not liable to pay the claim, may recover from the insured any sums paid in respect of the claim, and may by notice to the insured treat the contract as having been terminated with effect from the time of the fraudulent act.",
  },
  {
    act: "ukpga-2018-29", title: "Civil Liability Act 2018", path: "ukpga/2018/29", section: "3", heading: "Whiplash injuries: tariff damages",
    text: "The amount of damages for pain, suffering and loss of amenity caused by a whiplash injury that lasts no more than two years is the amount set out in regulations made by the Lord Chancellor, the tariff, which depends on the duration of the injury and on whether there is a minor psychological injury.",
  },
  {
    act: "ukpga-1988-52", title: "Road Traffic Act 1988", path: "ukpga/1988/52", section: "143", heading: "Users of motor vehicles to be insured or secured against third-party risks",
    text: "A person must not use a motor vehicle on a road or other public place unless there is in force a policy of insurance or security in respect of third-party risks that complies with this Part of the Act. A person must not cause or permit any other person to use a motor vehicle on a road or other public place unless such a policy or security is in force.",
  },
  {
    act: "ukpga-2002-29", title: "Proceeds of Crime Act 2002", path: "ukpga/2002/29", section: "328", heading: "Arrangements",
    text: "A person commits an offence if he enters into or becomes concerned in an arrangement which he knows or suspects facilitates, by whatever means, the acquisition, retention, use or control of criminal property by or on behalf of another person.",
  },
];

export function buildLawChunks(): LawChunk[] {
  return SEEDS.map((s) => ({
    id: `${s.act}:s.${s.section}`,
    actId: s.act,
    actTitle: s.title,
    citation: `${s.title}, s.${s.section}`,
    path: ["fixture excerpt"],
    heading: s.heading,
    text: `${NOTE} ${s.text}`,
    url: `${BASE}/${s.path}/section/${s.section}`,
    retrievedOn: FIXED_DATE,
  }));
}

export function buildLawIndex(chunks: readonly LawChunk[]): LawIndex {
  const docs = chunks.map((c) => lawTokens(`${c.heading} ${c.text}`));
  const postings = new Map<string, [number, number][]>();
  docs.forEach((tokens, docIndex) => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const [term, count] of tf) postings.set(term, [...(postings.get(term) ?? []), [docIndex, count]]);
  });
  const acts = new Map<string, LawIndex["acts"][number]>();
  for (const s of SEEDS) {
    acts.set(s.act, { actId: s.act, title: s.title, url: `${BASE}/${s.path}`, licence: "Open Government Licence v3.0" });
  }
  return {
    version: "fixture-1",
    builtAt: FIXED_TIME,
    params: { k1: BM25_K1, b: BM25_B },
    docCount: chunks.length,
    avgDocLength: docs.reduce((sum, d) => sum + d.length, 0) / docs.length,
    docLengths: docs.map((d) => d.length),
    postings: Object.fromEntries([...postings].sort(([a], [b]) => a.localeCompare(b))),
    acts: [...acts.values()],
  };
}
