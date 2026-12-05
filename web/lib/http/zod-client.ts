/**
 * Switches zod 4 to its interpreter in the browser, which silences a CSP violation report.
 *
 * By default zod probes `new Function("")` when it builds its first object schema, to decide
 * whether it may compile fast parsers. The production CSP has no 'unsafe-eval', so the probe
 * throws (zod catches it) but Chromium still reports a securitypolicyviolation on every page that
 * builds schemas. With `jitless` zod skips the probe and the compiled path; the schemas here are
 * small enough that the interpreter is not measurable.
 *
 * Two constraints decide how this is written. The flag is read when a schema is constructed, so it
 * must be set before any client module that builds schemas, and `instrumentation-client.ts`
 * imports this file because it runs before hydration, ahead of every client module on every
 * route. But that also means this file is in the first load of pages that never parse anything
 * on the client, and importing zod just to call `z.config()` would add about 28 KB gzipped to each
 * of them. So this sets the flag directly on the object that `z.config()` writes to: zod keeps
 * its configuration on `globalThis.__zod_globalConfig` so that duplicate copies of the library
 * agree. `zod-client.test.ts` checks that contract against the installed zod, so an upgrade that
 * changes it fails the tests instead of silently bringing the violation back.
 */
type ZodSharedConfig = { jitless?: boolean };
type ZodGlobal = { __zod_globalConfig?: ZodSharedConfig };

const scope = globalThis as ZodGlobal;
// Reuse the object when zod has already created it, so zod's own reference stays valid.
const shared = (scope.__zod_globalConfig ??= {});
shared.jitless = true;

// Marks the file as a module; the work above happens on import.
export {};
