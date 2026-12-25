/**
 * Who may publish, and how the site remembers it.
 *
 * The admin page writes into the owner's Notion database, so it cannot be open. The identity is a
 * GitHub account — no password to store, no user table to keep — and the only account accepted is
 * the owner's: anyone else who signs in is refused before a session exists, rather than allowed
 * in and then filtered somewhere later.
 *
 * The session is a signed cookie: an expiry and an HMAC over it, signed with the OAuth client
 * secret. Nothing else is in it, so a stolen cookie can only do what the page does — and it dies
 * after a week. Same-site, HttpOnly and Secure, so a script on another origin cannot read it.
 */

export const ADMIN_LOGIN = "bnjmnbrmr";
export const SESSION_COOKIE = "tf_admin";

/** A week: long enough to not re-authorise daily, short enough that a lost laptop expires. */
const SESSION_SECONDS = 7 * 24 * 60 * 60;

const encoder = new TextEncoder();

function secret(): string {
  const value = process.env["GITHUB_CLIENT_SECRET"];
  if (!value) throw new Error("GITHUB_CLIENT_SECRET is not set");
  return value;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function key(usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

/** A cookie value for now: the expiry, signed. */
export async function issueSession(now: number = Date.now()): Promise<string> {
  const expiry = String(Math.floor(now / 1000) + SESSION_SECONDS);
  const signature = await crypto.subtle.sign("HMAC", await key("sign"), encoder.encode(expiry));
  return `${expiry}.${base64url(new Uint8Array(signature))}`;
}

export async function verifySession(
  value: string | undefined,
  now: number = Date.now(),
): Promise<boolean> {
  if (!value) return false;
  const [expiry, signature] = value.split(".");
  if (!expiry || !signature) return false;
  const seconds = Number(expiry);
  if (!Number.isFinite(seconds) || seconds * 1000 < now) return false;
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await key("verify"),
      fromBase64url(signature),
      encoder.encode(expiry),
    );
  } catch {
    return false;
  }
}

export function sessionCookie(session: string | null): string {
  if (!session) {
    return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  }
  return `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`;
}

/** The value of one cookie out of a request's header. */
export function cookieValue(
  header: string | null,
  name: string = SESSION_COOKIE,
): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
}

/** Where the browser goes to let GitHub say who it is. */
export function authorizeUrl(clientId: string, redirectUri: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    // Only the identity is needed; the token is never used to touch the account.
    scope: "read:user",
    allow_signup: "false",
  });
  return `https://github.com/login/oauth/authorize?${params.toString()}`;
}

/** The code from the callback turned into an access token. */
export async function exchangeCode(code: string, redirectUri: string): Promise<string> {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({
      client_id: process.env["GITHUB_CLIENT_ID"],
      client_secret: secret(),
      code,
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
  };
  if (!response.ok || !payload.access_token) {
    throw new Error(payload.error_description || `GitHub refused the code (${response.status})`);
  }
  return payload.access_token;
}

/** The login behind a token. Anything else — a token without a login — is not an identity. */
export async function githubLogin(token: string): Promise<string> {
  const response = await fetch("https://api.github.com/user", {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "tweetfolio",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const payload = (await response.json()) as { login?: string };
  return payload.login ?? "";
}
