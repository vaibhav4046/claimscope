import { describe, expect, it } from "vitest";
import { UNKNOWN_CLIENT, rateLimitKey } from "./client-key";

describe("rateLimitKey", () => {
  it.each([
    ["9.9.9.9", "9.9.9.9"],
    ["  203.0.113.7  ", "203.0.113.7"],
    ["198.51.100.4:51234", "198.51.100.4"],
    ["001.002.003.004", "1.2.3.4"],
  ])("keeps IPv4 address %s as %s", (raw, key) => {
    expect(rateLimitKey(raw)).toBe(key);
  });

  it("collapses every address inside one IPv6 /64 to the same key", () => {
    const a = rateLimitKey("2001:db8:aaaa:bbbb:1111:2222:3333:4444");
    const b = rateLimitKey("2001:DB8:aaaa:bbbb:ffff:0:0:1");
    const c = rateLimitKey("2001:db8:aaaa:bbbb::");
    expect(a).toBe("2001:db8:aaaa:bbbb::/64");
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it("separates different /64 prefixes", () => {
    expect(rateLimitKey("2001:db8:aaaa:bbbb::1")).not.toBe(rateLimitKey("2001:db8:aaaa:bbbc::1"));
    expect(rateLimitKey("2001:db8:aaaa:bbbb::1")).not.toBe(rateLimitKey("2001:db9:aaaa:bbbb::1"));
  });

  it("expands :: correctly so compressed and full forms agree", () => {
    expect(rateLimitKey("2001:db8::1")).toBe(rateLimitKey("2001:0db8:0000:0000:0000:0000:0000:0001"));
    expect(rateLimitKey("::1")).toBe("0:0:0:0::/64");
    expect(rateLimitKey("::")).toBe("0:0:0:0::/64");
    expect(rateLimitKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("strips brackets and ports from IPv6", () => {
    expect(rateLimitKey("[2001:db8:1:2::9]:8443")).toBe("2001:db8:1:2::/64");
    expect(rateLimitKey("[2001:db8:1:2::9]")).toBe("2001:db8:1:2::/64");
  });

  it("maps IPv4-mapped IPv6 back to the IPv4 address", () => {
    expect(rateLimitKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(rateLimitKey("::ffff:cb00:7109")).toBe("203.0.113.9");
  });

  it.each([
    "",
    "   ",
    "unknown",
    "not-an-ip",
    "999.1.1.1",
    "1.2.3",
    "1.2.3.4.5",
    "2001:db8::1::2",
    "2001:db8:1:2:3:4:5:6:7",
    "2001:db8:1:2:3:4:5",
    "2001:zz8::1",
    "12345::1",
    "[2001:db8::1",
    "::ffff:300.1.1.1",
  ])("sends %j to the shared unknown bucket", (raw) => {
    expect(rateLimitKey(raw)).toBe(UNKNOWN_CLIENT);
  });

  it("treats a missing header as unknown", () => {
    expect(rateLimitKey(null)).toBe(UNKNOWN_CLIENT);
    expect(rateLimitKey(undefined)).toBe(UNKNOWN_CLIENT);
  });

  it("does not let garbage mint fresh keys", () => {
    const keys = new Set(Array.from({ length: 50 }, (_, i) => rateLimitKey(`spoof-${i}`)));
    expect([...keys]).toEqual([UNKNOWN_CLIENT]);
  });
});
