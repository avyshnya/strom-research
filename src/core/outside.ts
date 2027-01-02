// A record read and found to be of somebody who is not in the tree (`strom source outside`): kept, cited by nothing, and
// said so — else the next one to look takes it up again. The state is a note of the source in one form, "Outside the
// tree: compared with … : why", written by the command alone: what it was compared with is checked when it is written,
// and a note that begins so and says neither is refused (stateNote), never kept as half a state nobody can read.

import { addNote } from "./actions.ts";
import { UsageError } from "./errors.ts";
import type { Family, Hypothesis, Note, Person, Source } from "./model.ts";
import { displayName } from "./people.ts";
import { refutedArguments, saysRefuted } from "./refuted.ts";
import { foldText } from "./text.ts";
import { typeOfId, type Tree } from "./tree.ts";

const WORDS = { en: "Outside the tree", uk: "Поза деревом" };
const SAYS = new RegExp(String.raw`^\s*(?:\(1/\d+\)\s*)?(?:${Object.values(WORDS).join("|")})(?![\p{L}\p{N}])`, "iu");
/** A reason in words. */
export const WHY_WORDS = 5;
export const wordsIn = (t: string): number => (t.match(/[\p{L}\p{N}]+/gu) ?? []).length;

/** The notes of a source that say it is of nobody in the tree. */
export const outsideNotes = (s: Pick<Source, "notes">): Note[] => (s.notes ?? []).filter((n) => SAYS.test(n.text));

const live = (r: { retracted?: unknown; mergedInto?: unknown }) => !r.retracted && !r.mergedInto;

/** Who of the tree cites it. */
function citedBy(tree: Tree, id: string): string[] {
  const of = (list: readonly { source: string }[] | undefined) => !!list?.some((c) => c.source === id);
  const people = tree.list<Person>("person").filter((p) => live(p) && (p.names.some((n) => of(n.citations)) || p.events.some((e) => !e.retracted && of(e.citations))));
  const families = tree.list<Family>("family").filter((f) => live(f) && (of(f.citations) || f.events.some((e) => !e.retracted && of(e.citations))));
  return [...people, ...families].map((r) => r.id);
}

export interface Outside {
  source: string;
  note: string;
}

/** Say of a source that it is of nobody in the tree: whom it was compared with, or which surname the tree has not, and why. */
export function putOutside(tree: Tree, id: string, said: { compared: readonly string[]; nobody: readonly string[]; why: string | undefined }): Outside {
  const why = said.why?.replace(/\s+/gu, " ").trim() ?? "";
  const hint = `strom source outside ${id} --compared <P…> --why "<what does not agree: the year, the father, the village>"`;
  if (wordsIn(why) < WHY_WORDS) throw new UsageError("say what does not agree, in a few words: --why", { hint, code: "source.body" });
  if (!said.compared.length && !said.nobody.length)
    throw new UsageError("whom of the tree was it compared with?", { hint: `${hint} — nobody of that surname there: --nobody "<surname>"`, code: "source.body" });
  return tree.withTreeLock(() => {
    const s = tree.get<Source>(id);
    if (!s || s.type !== "source" || !live(s)) throw new UsageError(`no source ${id}`, { code: "record.none", params: { kind: "source", id } });
    const by = citedBy(tree, id);
    if (by.length) throw new UsageError(`${id} is cited by ${by.slice(0, 5).join(", ")}: it is of somebody in the tree`, { hint: `where it does not belong: strom uncite <E…|P…|F…> ${id} --reason "…"`, code: "source.body" });
    const people = [...new Set(said.compared)].map((x) => {
      const p = tree.get<Person>(x);
      if (!p || p.type !== "person" || !live(p)) throw new UsageError(`${x} is no person of the tree`, { code: "record.none", params: { kind: "person", id: x } });
      return p;
    });
    for (const surname of said.nobody) {
      const key = foldText(surname).trim();
      const there = key ? tree.list<Person>("person").filter((p) => live(p) && p.names.some((n) => foldText(n.surname).trim() === key)) : [];
      if (!key || there.length)
        throw new UsageError(key ? `the tree has people named ${surname}: ${there.slice(0, 5).map((p) => `${displayName(p)} [${p.id}]`).join(", ")}${there.length > 5 ? ` +${there.length - 5}` : ""}` : "--nobody takes a surname", { hint: "compare it with them: --compared <P…>", code: "source.body" });
    }
    const uk = tree.lang === "uk";
    const named = people.map((p) => `${displayName(p)} (${p.id})`).join(", ");
    const none = said.nobody.map((n) => `«${n.trim()}»`).join(", ");
    const parts = [
      ...(named ? [uk ? `порівняно з ${named}` : `compared with ${named}`] : []),
      ...(none ? [uk ? `прізвища ${none} у дереві нема` : `nobody named ${none} in the tree`] : []),
    ];
    const note = `${uk ? WORDS.uk : WORDS.en}: ${parts.join("; ")}: ${why}`;
    addNote(tree, id, note, { whole: true });
    return { source: id, note };
  });
}

/**
 * A note typed by hand that begins as one of the states and is none: refused, with the command that says it. One in the
 * right form (the command's own, an older one) is a note as any other.
 */
export function stateNote(tree: Tree, id: string, text: string): void {
  const type = typeOfId(id);
  if (type === "source" && SAYS.test(text)) {
    const people = [...new Set(text.match(/P\d{4,}/gu) ?? [])].filter((x) => { const p = tree.get<Person>(x); return !!p && live(p); });
    const nobody = /(?<![\p{L}])[ув] (?:нашому )?дереві (?:нема|немає)(?![\p{L}])|nobody named .+ in the tree/iu.test(text);
    if ((people.length || nobody) && wordsIn(text.slice(text.indexOf(":") + 1)) >= WHY_WORDS && /^[^:]{0,40}:/u.test(text.trim())) return;
    throw new UsageError("a note that says a source is outside the tree says whom it was compared with and why: nothing written", {
      hint: `strom source outside ${id} --compared <P…> --why "<what does not agree>"`,
      code: "source.body",
    });
  }
  if (type === "hypothesis" && saysRefuted(text)) {
    const h = tree.get<Hypothesis>(id);
    const next = h && refutedArguments({ variants: h.variants, notes: [{ text } as Note] });
    if (!h || next?.length) return;
    throw new UsageError("a note that says an argument is refuted names one of this hypothesis and why: nothing written", {
      hint: `strom hypothesis refute ${id} <A/support/1a2b3c> --why "<what is wrong with it>" (the IDs: strom hypothesis show ${id})`,
      code: "source.body",
    });
  }
}
