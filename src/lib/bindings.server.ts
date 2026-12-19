/**
 * The Cloudflare bindings of the running Worker, in one place.
 *
 * A Worker only ever receives its env as an argument to `fetch`. Nitro's Workers entry parks
 * it on `globalThis.__env__`; the Pages entry hands it to the request instead, so
 * `server/plugins/cloudflare-bindings.ts` copies it onto `__cloudflare_bindings__` and its
 * context (for `waitUntil`) onto `__cloudflare_context__`. Everything that needs a binding
 * reads it from here, so the two entries stay interchangeable.
 */

/** The part of Cloudflare's KV API this module uses. */
export type KVLike = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  /** A real namespace has it; a minimal test double may not, so callers check first. */
  delete?(key: string): Promise<void>;
};

const ENV_KEY = "__cloudflare_bindings__";
const CONTEXT_KEY = "__cloudflare_context__";

let explicitEnv: unknown;
let explicit = false;

/**
 * Binds the env from the outside: tests use it, and so would a host that hands its bindings
 * over some other way. Passing null means "this deployment has no store".
 */
export function attachBindings(env: unknown): void {
  explicit = true;
  explicitEnv = env;
}

/** The env `attachBindings` received, else whatever the Cloudflare entry parked on the global. */
export function bindingsEnv(): unknown {
  if (explicit) return explicitEnv;
  const globals = globalThis as Record<string, unknown>;
  return globals[ENV_KEY] ?? globals["__env__"];
}

/** The first of `names` that is a KV namespace, or null when the host bound none of them. */
export function kvBinding(names: readonly string[]): KVLike | null {
  const bindings = (bindingsEnv() ?? {}) as Record<string, unknown>;
  for (const name of names) {
    if (isKV(bindings[name])) return bindings[name];
  }
  return null;
}

export function isKV(value: unknown): value is KVLike {
  const candidate = value as Partial<KVLike> | null | undefined;
  return !!candidate && typeof candidate.get === "function" && typeof candidate.put === "function";
}

/** The part of Cloudflare's D1 API this module uses. */
export type D1Result<T = unknown> = { results?: T[]; meta?: { changes?: number } };

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  run(): Promise<D1Result>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
};

export type D1Like = { prepare(query: string): D1Statement };

/** The first of `names` that is a D1 database, or null when the host bound none of them. */
export function d1Binding(names: readonly string[] = ["TRENDING_DB", "DB"]): D1Like | null {
  const bindings = (bindingsEnv() ?? {}) as Record<string, unknown>;
  for (const name of names) {
    const value = bindings[name];
    if (isD1(value)) return value;
  }
  return null;
}

export function isD1(value: unknown): value is D1Like {
  const candidate = value as Partial<D1Like> | null | undefined;
  return !!candidate && typeof candidate.prepare === "function";
}

/**
 * Runs work after the response has gone out. Cloudflare cancels a floating promise once the
 * handler returns, so the request's context is used where the host handed one over.
 */
export function waitUntil(work: Promise<unknown>): void {
  const context = (globalThis as Record<string, unknown>)[CONTEXT_KEY] as
    { waitUntil?: (promise: Promise<unknown>) => void } | undefined;
  if (context && typeof context.waitUntil === "function") {
    try {
      context.waitUntil(work);
      return;
    } catch {
      // A context that already closed still lets the promise run as a plain float below.
    }
  }
  void work.catch(() => {});
}
