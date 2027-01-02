// An argument of a hypothesis found wrong. What was argued stays written for good: a note on the hypothesis takes its
// force (strom hypothesis refute writes it) — "Refuted A/support/1a2b3c: why" (its variant, its side, and the first six digits of its own fingerprint, as
// strom hypothesis show prints it). Such an argument supports nothing and speaks against nothing: it is shown apart,
// with why; its sources are not cited by a decision. The note taken back (strom note retract), it holds again.

import { createHash } from "node:crypto";
import { addNote } from "./actions.ts";
import { UsageError } from "./errors.ts";
import type { Hypothesis, HypothesisVariant } from "./model.ts";
import type { Tree } from "./tree.ts";

export type ArgumentSide = "support" | "against";

export interface RefutedArgument {
  /** A/support/1a2b3c */
  argument: string;
  variant: string;
  side: ArgumentSide;
  text: string;
  /** The word the note says it with, in its language. */
  word: string;
  why: string;
}

/** An argument's ID: it changes when its words do, so a note never speaks of another one. */
export function argumentId(v: Pick<HypothesisVariant, "label">, side: ArgumentSide, text: string): string {
  return `${v.label}/${side}/${createHash("sha1").update(JSON.stringify(text)).digest("hex").slice(0, 6)}`;
}

const ID = String.raw`(?:H\d{4,}/)?[^\s/]+/(?:support|against)/[0-9a-f]{6}`;
/** "Refuted A/support/1a2b3c (12 May, read again) and B/against/4d5e6f: why" — said of these arguments alone, at the note's start. */
const REFUTING = new RegExp(String.raw`^\s*(Refuted|Спростовано)\s+(?:(?:also|також)\s+)?(${ID}(?:\s*(?:,|and|і|й|та)\s*${ID})*)\s*(?:\((?:[^()]|\([^()]*\))*\))?\s*:\s*(\S.*)$`, "su");
/** A reason in words; "Refuted A/support/1a2b3c: no" says none. */
const WHY_WORDS = 5;

/** What the notes refute, by the argument's ID. */
function refuting(h: Pick<Hypothesis, "notes">): Map<string, { word: string; why: string }> {
  const out = new Map<string, { word: string; why: string }>();
  const notes = h.notes ?? []; // a note taken back is not among them (retractedNotes)
  notes.forEach((n, i) => {
    // a long note is kept as several, "(1/2) …" and "(2/2) …"
    const part = /^\((\d+)\/(\d+)\)\s*/u.exec(n.text);
    if (part && part[1] !== "1") return;
    let text = part ? n.text.slice(part[0].length) : n.text;
    for (let k = 2; part && k <= Number(part[2]); k++) {
      const next = notes[i + k - 1]?.text;
      const head = `(${k}/${part[2]})`;
      if (!next?.startsWith(head)) break;
      text += ` ${next.slice(head.length).trim()}`;
    }
    const m = REFUTING.exec(text);
    if (!m || (m[3]!.match(/[\p{L}\p{N}]+/gu) ?? []).length < WHY_WORDS) return;
    for (const id of m[2]!.match(new RegExp(ID, "gu")) ?? []) out.set(id.replace(/^H\d{4,}\//u, ""), { word: m[1]!, why: m[3]!.trim() });
  });
  return out;
}

/** A note that means to refute an argument, in whatever form. */
export const saysRefuted = (text: string): boolean => /^\s*(?:\(1\/\d+\)\s*)?(?:Refuted|Спростовано)(?![\p{L}\p{N}])[^:]*\/(?:support|against)\//iu.test(text);

/** Take the force of arguments found wrong: the note that says so, in the one form that is read. */
export function refute(tree: Tree, id: string, refs: readonly string[], said: string | undefined): RefutedArgument[] {
  const why = said?.replace(/\s+/gu, " ").trim() ?? "";
  if ((why.match(/[\p{L}\p{N}]+/gu) ?? []).length < WHY_WORDS) throw new UsageError("say what is wrong with it, in a few words: --why", { code: "source.body" });
  return tree.withTreeLock(() => {
    const h = tree.get<Hypothesis>(id);
    if (!h || h.type !== "hypothesis" || h.retracted) throw new UsageError(`no hypothesis ${id}`, { code: "record.none", params: { kind: "hypothesis", id } });
    const all = h.variants.flatMap((v) => (["support", "against"] as const).flatMap((side) => v[side].map((text) => argumentId(v, side, text))));
    const ids = [...new Set(refs.map((x) => x.trim().replace(/^H\d{4,}\//iu, "")))];
    const none = ids.filter((x) => !all.includes(x));
    if (none.length) throw new UsageError(`${id} has no argument ${none.join(", ")}`, { hint: `strom hypothesis show ${id} prints them: ${all.slice(0, 12).join(", ")}${all.length > 12 ? " …" : ""}`, code: "record.none", params: { kind: "argument", id: none.join(",") } });
    const already = refutedArguments(h).filter((r) => ids.includes(r.argument));
    if (already.length) throw new UsageError(`refuted already: ${already.map((r) => `${r.argument} — ${r.why}`).join("; ")}`, { hint: `strom note list ${id}`, code: "source.body" });
    addNote(tree, id, `${tree.lang === "uk" ? "Спростовано" : "Refuted"} ${ids.join(", ")}: ${why}`, { whole: true });
    return refutedArguments(tree.get<Hypothesis>(id)!).filter((r) => ids.includes(r.argument));
  });
}

/** The arguments found wrong, in the order they were argued. */
export function refutedArguments(h: Pick<Hypothesis, "notes" | "variants">): RefutedArgument[] {
  const said = refuting(h);
  if (!said.size) return [];
  return h.variants.flatMap((v) =>
    (["support", "against"] as const).flatMap((side) =>
      v[side].flatMap((text) => {
        const argument = argumentId(v, side, text);
        const by = said.get(argument);
        return by ? [{ argument, variant: v.label, side, text, ...by }] : [];
      }),
    ),
  );
}

/** The arguments of a variant that still hold. */
export function standing(h: Pick<Hypothesis, "notes">, v: HypothesisVariant, side: ArgumentSide): string[] {
  const said = refuting(h);
  return said.size ? v[side].filter((text) => !said.has(argumentId(v, side, text))) : v[side];
}
