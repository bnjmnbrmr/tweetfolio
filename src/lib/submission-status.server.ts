/**
 * The submission record behind the status link, kept in the KV namespace the site already has.
 *
 * Nothing here identifies a person: the record is the link that was typed and the day it came
 * in. The token is the whole key, so an address that was not handed out reads nothing.
 */
import { kvBinding } from "./bindings.server";
import {
  SUBMISSION_TOKEN_DAYS,
  isSubmissionToken,
  type SubmissionRecord,
} from "./submission-status";

/** The same namespaces the archive cache and the search limiter use, so one binding can serve all three. */
const KV_NAMES = ["SUBMIT_KV", "ARCHIVE_KV", "CACHE_KV", "TRENDING_KV", "KV"] as const;

const KEY = (token: string) => `submit:${token}`;

export const submissionStore = () => kvBinding(KV_NAMES);

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Keeps the link and returns the token for its address, or null when the host has no store —
 * in which case the form still works, it just cannot offer a status link.
 */
export async function rememberSubmission(link: string, id: string | null): Promise<string | null> {
  const store = submissionStore();
  if (!store) return null;
  const token = newToken();
  const record: SubmissionRecord = { link, at: new Date().toISOString(), id };
  try {
    await store.put(KEY(token), JSON.stringify(record), {
      expirationTtl: SUBMISSION_TOKEN_DAYS * 24 * 60 * 60,
    });
    return token;
  } catch (error) {
    console.error("submission: could not store the record", error);
    return null;
  }
}

/** The record a token names, or null for an unknown, expired or unreadable one. */
export async function readSubmission(token: string): Promise<SubmissionRecord | null> {
  if (!isSubmissionToken(token)) return null;
  const store = submissionStore();
  if (!store) return null;
  try {
    const raw = await store.get(KEY(token));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SubmissionRecord>;
    if (typeof parsed.link !== "string" || typeof parsed.at !== "string") return null;
    return {
      link: parsed.link,
      at: parsed.at,
      id: typeof parsed.id === "string" ? parsed.id : null,
    };
  } catch {
    return null;
  }
}
