import { describe, expect, it } from "vitest";
import { httpUrlOrNull } from "./external-url";

describe("httpUrlOrNull", () => {
  it("passes http and https addresses through unchanged", () => {
    expect(httpUrlOrNull("https://www.legislation.gov.uk/ukpga/2006/35/section/2")).toBe(
      "https://www.legislation.gov.uk/ukpga/2006/35/section/2",
    );
    expect(httpUrlOrNull("http://example.org/a?b=1")).toBe("http://example.org/a?b=1");
  });

  it("refuses schemes that can run code or carry data", () => {
    expect(httpUrlOrNull("javascript:alert(1)")).toBeNull();
    expect(httpUrlOrNull("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(httpUrlOrNull("file:///etc/passwd")).toBeNull();
  });

  it("refuses text that is not an address", () => {
    expect(httpUrlOrNull("")).toBeNull();
    expect(httpUrlOrNull("/relative/path")).toBeNull();
    expect(httpUrlOrNull("not a url")).toBeNull();
  });
});
