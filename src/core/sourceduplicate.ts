// A record entered a second time (`strom source duplicate <S…> --of <S…>`): the newer of the two is taken off, merged
// into the older one, which stays. Deleting a source is the person's alone (sourceretract.ts); this is less: another
// record of the same document stays, everything the newer one was cited for cites it already, and nothing it says is
// said by it alone. An agent takes off only what an agent entered, and never what is the person's. What was taken off is
// kept in the source, as when one is deleted: --undo puts it back.

import { UsageError } from "./errors.ts";
import { userReading } from "./readers.ts";
import { plan, restoreSources, type Restored } from "./sourceretract.ts";
import type { AnyRecord, Citation, DeletedCitation, Family, Person, Source, Task } from "./model.ts";
import { now, sourceWrites, type Tree } from "./tree.ts";

export interface Duplicate {
  source: Source;
  of: Source;
  /** The citations taken off (each fact, name or family cites the record that stays). */
  citations: number;
  /** The tasks given up or left without it. */
  tasks: { id: string; becomes: "dropped" | "narrowed" }[];
  /** The records whose words still name it. */
  named: string[];
}

const said = (v: string | undefined) => (v ?? "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const both = (a: string | undefined, b: string | undefined) => !!said(a) && !!said(b);
const same = (a: string | undefined, b: string | undefined) => both(a, b) && said(a) === said(b);

/** Why the two are not known to be one entry of one book (undefined: they are). Doubt is a reason: the records are completed first. */
export function notSameDocument(a: Source, b: Source): string | undefined {
  const entry = (s: Source) => [s.folio, s.locator].filter(Boolean).join(" ");
  if (a.kind !== b.kind) return `one is ${a.kind}, the other ${b.kind}`;
  if (a.recordset && b.recordset ? a.recordset !== b.recordset : !same(a.callNumber, b.callNumber) && !(a.url && a.url === b.url)) return "they are not of the same book (record set, call number or link)";
  if (!both(entry(a), entry(b))) return `${said(entry(a)) ? b.id : a.id} does not say which entry it is (locator)`;
  if (!same(entry(a), entry(b))) return `they are different entries: "${entry(a)}", "${entry(b)}"`;
  for (const [what, x, y] of [["image", a.image, b.image], ["date", a.date, b.date]] as const) if (both(x, y) && !same(x, y)) return `the ${what} differs: ${x}, ${y}`;
  if (!same(a.image, b.image) && !same(a.date, b.date) && !(a.url && a.url === b.url)) return "nothing but the entry number is the same: no image, date or link they both have";
  return undefined;
}

/** What the record that goes says and the one that stays does not. */
function onlyIn(s: Source, of: Source): string[] {
  const out = (["callNumber", "image", "date", "transcript", "translation", "url", "repository", "author"] as const).filter((k) => s[k] && !of[k] && !(k === "callNumber" && of.recordset)) as string[];
  if ((s.media ?? []).some((m) => !of.media?.includes(m)) || (s.clips?.length && !of.clips?.length)) out.push("media");
  return out;
}

/** Why an agent does not take it off (undefined: it may). */
function persons(tree: Tree, s: Source): string | undefined {
  if (s.app) return "it is the user's own, from the Strom app";
  if (s.imported) return "it is an imported family tree";
  if (s.input) return "it is of the family's own material";
  if (userReading(s)) return "the user read it themselves";
  if (s.reading || s.readings?.length) return "the user confirmed a reading of it";
  const made = sourceWrites(tree).find((o) => o.op === "source.add" && o.targets.includes(s.id));
  return !made || made.by === "user" ? "it was not entered by an agent" : undefined;
}

/** The fact, name or family a citation is on, and its citations. */
function citedOn(tree: Tree, c: DeletedCitation): { what: string; list: Citation[]; of: { confirmed?: unknown; origin?: { source?: string } | undefined } } {
  const owner = tree.get<Person | Family>(c.owner)!;
  if (c.event) {
    const e = owner.events.find((x) => x.id === c.event)!;
    return { what: e.id, list: e.citations, of: e };
  }
  if (c.name) {
    const n = (owner as Person).names[c.name.index]!;
    return { what: `the name of ${owner.id}`, list: n.citations ?? [], of: n };
  }
  return { what: owner.id, list: (owner as Family).citations ?? [], of: {} };
}

const theSource = (tree: Tree, id: string): Source => {
  const s = tree.get<Source>(id);
  if (!s || s.type !== "source") throw new UsageError(`no source ${id} in the research`, { hint: "strom source list", code: "source.unknown", params: { id } });
  return s;
};

/** Take off a record entered twice: `id`, the newer one, merged into `ofId`. */
export function takeDuplicate(tree: Tree, id: string, ofId: string, reason: string | undefined): Duplicate {
  const why = reason?.trim().normalize("NFC");
  if (!why) throw new UsageError("taking off a duplicate needs --reason", { hint: "how you know it is the same document", code: "retract.needs-reason" });
  return tree.withTreeLock(() => {
    const s = theSource(tree, id);
    const of = theSource(tree, ofId);
    const refuse = (what: string, hint: string, code: string) => new UsageError(`${id} is not taken off as a duplicate of ${ofId}: ${what}`, { hint, code, params: { id, of: ofId } });
    if (id === ofId) throw refuse("it is the same record", "--of names the record that stays", "duplicate.same");
    for (const x of [s, of]) if (x.retracted) throw refuse(`${x.id} is retracted already${x.mergedInto ? ` (merged into ${x.mergedInto})` : ""}`, "strom source list", "source.retracted");
    if (s.created < of.created || (s.created === of.created && s.id < of.id)) throw refuse(`${id} is the older of the two, and the older stays`, `strom source duplicate ${ofId} --of ${id}`, "duplicate.older");
    const mine = tree.personWrites ? undefined : persons(tree, s);
    if (mine) throw refuse(mine, "tell the user about the two records", "duplicate.person");
    const differs = notSameDocument(s, of);
    if (differs) throw refuse(differs, "two documents: leave both; one document: put its record right first (strom source edit … --reason)", "duplicate.differs");
    const only = onlyIn(s, of);
    if (only.length) throw refuse(`${ofId} does not have its ${only.join(", ")}`, `write it there first: strom source edit ${ofId} … --reason`, "duplicate.only");

    const at = now();
    const { impacts, changed, deletions } = plan(tree, [s], at, { reason: why });
    const impact = impacts[0]!;
    const kept = deletions.get(id)!;
    const missing = new Set<string>();
    for (const c of kept.cites) {
      const { what, list, of: on } = citedOn(tree, c);
      if (!tree.personWrites && (c.citation.main || on.confirmed || on.origin?.source === id)) throw refuse(`the user confirmed or chose it on ${what}`, "tell the user about the two records", "duplicate.person");
      if (!list.some((x) => x.source === ofId)) missing.add(c.event ?? c.owner);
    }
    if (missing.size) throw refuse(`${[...missing].join(", ")} cite${missing.size === 1 ? "s" : ""} it and not ${ofId}`, `cite the one that stays first: strom cite ${[...missing][0]} ${ofId}`, "duplicate.cited");
    if (impact.lowered.length) throw refuse(`${ofId} does not carry ${impact.lowered.map((l) => `${l.event ?? l.owner} (${l.from})`).join(", ")} as it does`, `say what ${ofId} is: strom source edit ${ofId} --form … --information … --reason`, "duplicate.lowers");
    const conflicts = impact.conflicts.filter((c) => c.becomes === "review").map((c) => c.id);
    if (conflicts.length) throw refuse(`${conflicts.join(", ")} stands on it`, "tell the user about the two records", "duplicate.conflict");

    const gone: Source = { ...s, retracted: { at, reason: `merged into ${ofId}: ${why}` }, mergedInto: ofId, deleted: { ...kept, by: tree.personWrites ? "user" : "agent" }, updated: at };
    const records: AnyRecord[] = [...changed.values()].map((r) => ({ ...r, updated: at }) as AnyRecord);
    tree.putMany([...records, gone], [], {
      op: "source.merge",
      targets: [id, ofId, ...changed.keys()],
      summary: `${id} merged into ${ofId}, the same document: ${kept.cites.length} citation(s), ${impact.tasks.length} task(s)`,
      reason: why,
    });
    return { source: gone, of, citations: kept.cites.length, tasks: impact.tasks.map((t) => ({ id: t.id, becomes: t.becomes })), named: stillNaming(tree, id) };
  });
}

/** The records of the research whose words name the source (an argument, a finding, a story, work not ended). */
function stillNaming(tree: Tree, id: string): string[] {
  const it = new RegExp(`(?<![\\p{L}\\p{N}])${id}(?![\\p{L}\\p{N}])`, "u");
  return (["hypothesis", "search", "person", "family", "task"] as const).flatMap((type) =>
    tree
      .list<AnyRecord>(type)
      .filter((r) => !r.retracted && (type !== "task" || !["done", "dropped"].includes((r as Task).state)) && it.test(JSON.stringify(r)))
      .map((r) => r.id),
  );
}

/** Put a duplicate taken off back as it was. What the person took off an agent leaves. */
export function undoDuplicate(tree: Tree, id: string): Restored {
  return tree.withTreeLock(() => {
    const s = theSource(tree, id);
    if (!s.retracted || !s.mergedInto || !s.deleted) throw new UsageError(`${id} was not taken off as a duplicate`, { hint: `strom source show ${id}`, code: "source.notRestorable", params: { id, why: "other" } });
    if (!tree.personWrites && s.deleted.by !== "agent") throw new UsageError(`the user took ${id} off: only they put it back`, { hint: "tell the user", code: "duplicate.person", params: { id, of: s.mergedInto } });
    return restoreSources(tree, [s.id], s.mergedInto);
  });
}
