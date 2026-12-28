import { UsageError } from "./errors.ts";

/**
 * What the user said in the conversation, as an agent enters it (conflict resolve --said): a date and their words in
 * quotes, or refused — a decision is never the user's on an agent's bare word that it is.
 */
export function userWords(text: string): string {
  const said = text.trim();
  if (!/\d{4}/u.test(said) || !/["“„«][^"“”„«»]*[\p{L}\p{N}][^"“”„«»]*["”“»]/u.test(said))
    throw new UsageError("--said is the date and the user's own words in quotes", { hint: `--said '2026-01-31: "keep the record"'`, code: "conflict.said" });
  return said;
}
