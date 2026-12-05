/**
 * Turns the client address taken from x-forwarded-for into a rate-limit key.
 *
 * IPv6 addresses collapse to their /64 prefix, because a single subscriber normally holds a whole
 * /64 and can otherwise rotate through 2^64 addresses inside it. IPv4-mapped IPv6 addresses map
 * back to the IPv4 address. Anything that is not an IP literal shares one "unknown" bucket, so
 * garbage values cannot mint a fresh key per request.
 */

export const UNKNOWN_CLIENT = "unknown";

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/i;
const IPV6_GROUPS = 8;
const IPV4_MAPPED_MARKER = 0xffff;
const PREFIX_GROUPS = 4;

function parseIpv4(text: string): number[] | null {
  const match = IPV4_PATTERN.exec(text);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  return octets.every((octet) => octet <= 255) ? octets : null;
}

/** Eight 16-bit groups, or null when the text is not a valid IPv6 literal. */
function parseIpv6(text: string): number[] | null {
  const lastColon = text.lastIndexOf(":");
  let body = text;
  if (text.slice(lastColon + 1).includes(".")) {
    const octets = parseIpv4(text.slice(lastColon + 1));
    if (!octets) return null;
    const high = (octets[0] * 256 + octets[1]).toString(16);
    const low = (octets[2] * 256 + octets[3]).toString(16);
    body = `${text.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = body.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] === "" ? [] : halves[0].split(":");
  const tail = halves.length === 2 && halves[1] !== "" ? halves[1].split(":") : [];
  const missing = IPV6_GROUPS - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const zeros = halves.length === 2 ? Array<string>(missing).fill("0") : [];
  const groups = [...head, ...zeros, ...tail];
  if (!groups.every((group) => HEX_GROUP.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

/** Drops brackets, a trailing port and an IPv6 zone id, which proxies sometimes append. */
function stripDecorations(raw: string): string | null {
  let text = raw.trim();
  if (text.startsWith("[")) {
    const end = text.indexOf("]");
    if (end === -1) return null;
    text = text.slice(1, end);
  } else if (text.split(":").length === 2) {
    text = text.split(":")[0];
  }
  return text.split("%")[0];
}

function isIpv4Mapped(groups: readonly number[]): boolean {
  return groups.slice(0, 5).every((group) => group === 0) && groups[5] === IPV4_MAPPED_MARKER;
}

export function rateLimitKey(raw: string | null | undefined): string {
  const text = raw ? stripDecorations(raw) : null;
  if (!text) return UNKNOWN_CLIENT;
  const octets = parseIpv4(text);
  if (octets) return octets.join(".");
  const groups = parseIpv6(text);
  if (!groups) return UNKNOWN_CLIENT;
  if (isIpv4Mapped(groups)) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  }
  const prefix = groups.slice(0, PREFIX_GROUPS).map((group) => group.toString(16));
  return `${prefix.join(":")}::/64`;
}
