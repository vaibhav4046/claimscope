import { describe, expect, it, vi } from "vitest";

/**
 * zod is imported dynamically and only after zod-client, so these tests see the order the browser
 * sees: the flag is set first, then zod loads. This file must not import zod statically.
 */
async function loadZod() {
  await import("./zod-client");
  return (await import("zod")).z;
}

describe("zod client configuration", () => {
  it("is read by the installed zod as jitless", async () => {
    const z = await loadZod();
    expect(z.config().jitless).toBe(true);
  });

  it("builds and runs object schemas without probing new Function", async () => {
    const z = await loadZod();
    const probes: unknown[][] = [];
    vi.stubGlobal(
      "Function",
      new Proxy(Function, {
        construct(target, args: unknown[], newTarget) {
          probes.push(args);
          return Reflect.construct(target, args, newTarget);
        },
      }),
    );
    try {
      const Shape = z.object({ id: z.string(), tags: z.array(z.number()) });
      expect(Shape.parse({ id: "a", tags: [1, 2] })).toEqual({ id: "a", tags: [1, 2] });
      expect(Shape.safeParse({ id: 1 }).success).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(probes).toEqual([]);
  });

  it("sets the flag on the object zod already created instead of replacing it", async () => {
    const z = await loadZod();
    const shared = z.config();
    delete shared.jitless;
    vi.resetModules();
    await import("./zod-client");
    expect(z.config()).toBe(shared);
    expect(shared.jitless).toBe(true);
  });
});
