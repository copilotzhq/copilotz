/**
 * React's DOM client, loaded when a front end draws (the host's `web`, the widget), never as a module
 * is imported: see tests/dom-client.test.ts. Split off by a bundler (`bundle()`: esbuild), React's
 * CommonJS module comes back as the chunk's default export, its names not on the module itself:
 * either shape is taken.
 */
type DomClient = typeof import("react-dom/client");

export async function domClient(): Promise<DomClient> {
  const loaded = await import("react-dom/client");
  return "createRoot" in loaded ? loaded : (loaded as unknown as { default: DomClient }).default;
}
