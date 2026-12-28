// The family tree as it stands on a web site (MyHeritage, Ancestry …) beside the research: what of the research is there
// already, what is not yet. The site has no way in for a program, so what the research finds is entered there by hand;
// without a mark nobody knows what is left, and a second list of it outside the research is soon wrong.
//
// A mark is kept for each thing that can be entered on its own — a fact (E…), the name of a person's identity (P….N),
// another name (P….N-<mark>), who belongs to a family (F…) — with the value and the sources it had then. So a value
// changed since, or a source found since, shows by itself: nothing has to be remembered. A thing with a mark that was
// taken back in the research is still on the site. A person's own state is only ever counted from theirs.
//
// Two ways to a mark: `strom site entered` (whoever entered it says so) and `strom site compare` (a fresh file exported
// from the site says so — it outweighs the word: what was said to be entered and is not in a later file is to be entered
// again). Kept in <tree>/quality/site.json, written whole as a sealed operation of the tree like quality/offline.json:
// nothing of the records themselves changes, the history and strom history back take it back.

import { createHash } from "node:crypto";
import path from "node:path";
import { UsageError } from "./errors.ts";
import { idOrder } from "./idorder.ts";
import { readJsonIfExists, stringifyCanonical } from "./json.ts";
import type { Citation, Event, Family, Name, Person, Source } from "./model.ts";
import { nameEid } from "./namestatus.ts";
import { displayName, familiesAsPartner, primaryName } from "./people.ts";
import { citedWords, kindOf, ONE, siteSnapshot, treeFileText, type SCite, type SFact, type Snapshot, type SPerson } from "./sync.ts";
import type { Tree } from "./tree.ts";

export const SITE_FILE = "quality/site.json";

/** What is known of one thing on the site. */
export interface SiteMark {
  /** When somebody said it was entered; none: the site's own file has it (SiteFile.file). */
  entered?: string;
  /** The value there, in short — the research's own then (itemMark); "" where the site says another one. */
  mark: string;
  /** The value there, to read. */
  said: string;
  /** The sources of the research that are cited there (none: none). */
  cites?: string[];
}

export interface SiteFile {
  marks: Record<string, SiteMark>;
  /** The last file of the site read: when, its own day. */
  file?: { at: string; day?: string };
}

/** new: not there; changed: another value there; sources: a source of it is not there; gone: taken back here, still there. */
export type SiteState = "there" | "new" | "changed" | "sources" | "gone";

export interface SiteItem {
  key: string;
  /** The person or the family it is of. */
  owner: string;
  kind: string;
  said: string;
  mark: string;
  /** How sure the research is of it. */
  status?: string;
  cites: string[];
  /** Taken back in the research. */
  gone?: true;
}

export interface SiteLine extends SiteItem {
  state: SiteState;
  /** What the site has, where it is not what the research has. */
  there?: string;
  /** The sources to add there. */
  add?: string[];
  /** When somebody said it was entered, and no file has borne it out yet. */
  entered?: string;
}

const short = (parts: readonly string[]) => createHash("sha256").update(JSON.stringify(parts.map((p) => p.normalize("NFC")))).digest("hex").slice(0, 16);
const live = (r: { retracted?: unknown; mergedInto?: unknown }) => !r.retracted && !r.mergedInto;

/** The sources a fact cites that can be entered: never the family tree of an import itself (it is the site's own). */
function sourcesOf(tree: Tree, cites: readonly Citation[] | undefined): string[] {
  return [...new Set((cites ?? []).map((c) => c.source))].filter((id) => {
    const s = tree.get<Source>(id);
    return !!s && live(s) && !s.imported;
  }).sort(idOrder);
}

const saidOf = (e: Pick<Event, "date" | "place" | "house" | "value" | "label"> | SFact) => [e.label, e.date, e.place, e.house, e.value].filter(Boolean).join(" · ");
const nameSaid = (n: Pick<Name, "given" | "surname">) => `${n.given} ${n.surname}`.replace(/\s+/gu, " ").trim();

function factItem(tree: Tree, owner: string, e: Event): SiteItem {
  return {
    key: e.id, owner, kind: e.kind, said: saidOf(e), cites: sourcesOf(tree, e.citations),
    mark: short([e.kind, e.date ?? "", e.place ?? "", e.house ?? "", e.value ?? "", e.label ?? ""]),
    ...(e.status ? { status: e.status } : {}),
    ...(e.retracted ? { gone: true as const } : {}),
  };
}

/** A marriage of which nothing is known but that they were a couple: the family says it, nothing to enter on its own. */
const bare = (e: Event) => e.kind === "MARR" && !saidOf(e);

const noName = (n: Pick<Name, "given" | "surname">) => !/[\p{L}\p{N}]/u.test(nameSaid(n));

function nameItems(tree: Tree, p: Person): { item: SiteItem; name: Name }[] {
  const first = primaryName(p);
  return p.names.filter((n) => !noName(n)).map((name) => {
    const mark = short(["NAME", name.given, name.surname, name.prefix ?? "", name.suffix ?? "", name.kind === "married" ? "married" : ""]);
    return { name, item: { key: name === first ? nameEid(p) : `${nameEid(p)}-${mark}`, owner: p.id, kind: "NAME", said: nameSaid(name), mark, cites: sourcesOf(tree, name.citations), ...(name.status ? { status: name.status } : {}) } };
  });
}

/** Everyone of a family, each by what they are there ("child P0003"). */
const membersOf = (tree: Tree, f: Family): string[] => {
  const here = (id: string) => {
    const p = tree.get<Person>(id);
    return !!p && live(p);
  };
  return [...f.partners.filter(here).map((p) => `partner ${p}`), ...f.children.map((c) => c.person).filter(here).map((p) => `child ${p}`)].sort();
};

function familyItem(tree: Tree, f: Family): SiteItem {
  const said = membersOf(tree, f).join(", ");
  return { key: f.id, owner: f.id, kind: "FAMILY", said, mark: short([said]), cites: [], ...(live(f) ? {} : { gone: true as const }) };
}

/** Everything of a person or a family that can be entered on the site on its own. */
export function siteItems(tree: Tree, r: Person | Family): SiteItem[] {
  const gone = !live(r);
  const items = [
    ...(r.type === "person" ? nameItems(tree, r).map((x) => x.item) : [familyItem(tree, r)]),
    // (the entry of a fact taken back stays on the record)
    ...r.events.filter((e) => !bare(e)).map((e) => factItem(tree, r.id, e)),
  ];
  return gone ? items.map((i) => ({ ...i, gone: true as const })) : items;
}

export function readSite(tree: Tree): SiteFile {
  const f = readJsonIfExists<Partial<SiteFile>>(path.join(tree.root, ...SITE_FILE.split("/")));
  return { marks: f?.marks && typeof f.marks === "object" ? f.marks : {}, ...(f?.file ? { file: f.file } : {}) };
}

function writeSite(tree: Tree, next: SiteFile, op: { op: string; targets: string[]; summary: string }): void {
  tree.putFile(SITE_FILE, stringifyCanonical(next), op);
}

/** How a thing of the research stands on the site by its mark. */
export function siteLine(item: SiteItem, m: SiteMark | undefined): SiteLine | undefined {
  if (item.gone) return m ? { ...item, state: "gone", there: m.said, ...(m.entered ? { entered: m.entered } : {}) } : undefined;
  if (!m) return { ...item, state: "new", ...(item.cites.length ? { add: item.cites } : {}) };
  const add = item.cites.filter((c) => !m.cites?.includes(c));
  const rest = { ...(m.entered ? { entered: m.entered } : {}), ...(add.length ? { add } : {}) };
  if (m.mark !== item.mark) return { ...item, ...rest, state: "changed", there: m.said };
  return { ...item, ...rest, state: add.length ? "sources" : "there" };
}

/** Of these people and families (none: all) everything, each with how it stands on the site. */
export function siteLines(tree: Tree, of?: readonly (Person | Family)[]): SiteLine[] {
  const { marks } = readSite(tree);
  const all = of ?? [...tree.list<Person>("person"), ...tree.list<Family>("family")].filter((r) => !r.mergedInto).sort((a, b) => idOrder(a.id, b.id));
  const out: SiteLine[] = [];
  const seen = new Set<string>();
  for (const r of all) {
    for (const i of siteItems(tree, r)) {
      seen.add(i.key);
      const l = siteLine(i, marks[i.key]);
      if (l) out.push(l);
    }
    // another name of theirs taken back since: only its mark is left
    if (r.type === "person")
      for (const [key, m] of Object.entries(marks))
        if (key.startsWith(`${nameEid(r)}-`) && !seen.has(key)) out.push({ key, owner: r.id, kind: "NAME", said: m.said, mark: "", cites: [], gone: true, state: "gone", there: m.said });
  }
  return out;
}

/** The person's own state: everything there, or how much of it is not. */
export function siteCount(lines: readonly SiteLine[]): { all: number; left: number } {
  return { all: lines.length, left: lines.filter((l) => l.state !== "there").length };
}

/** The records a reference names: a person, a family, or the owner of a fact or a name — and which of their things. */
function named(tree: Tree, ref: string): { owner: Person | Family; key?: string } {
  const id = ref.trim();
  const none = () => new UsageError(`${id} is no person (P…), family (F…), fact (E…) or name (P….N) of the research`, { code: "site.none", params: { id }, hint: "strom site list" });
  const base = /^(P\p{N}{4,})\.N/u.exec(id)?.[1] ?? id;
  const r = /^[PF]\p{N}{4,}$/u.test(base) ? tree.get<Person | Family>(base) : undefined;
  if (r && (r.type === "person" || r.type === "family")) return { owner: r, ...(base === id && r.type === "person" ? {} : { key: id }) };
  const owner = /^E\p{N}{4,}$/u.test(id) ? tree.factOwners(id).map((o) => tree.get<Person | Family>(o)).find((o) => !!o) : undefined;
  if (!owner) throw none();
  return { owner, key: id };
}

/** What the references name: all of a person's own (`couples`: their marriages too), one fact, one name, who belongs to a family. */
export function siteNamed(tree: Tree, refs: readonly string[], couples = false): SiteLine[] {
  const out = new Map<string, SiteLine>();
  for (const ref of refs) {
    const { owner, key } = named(tree, ref);
    const lines = siteLines(tree, [owner, ...(couples && !key ? familiesAsPartner(tree, owner.id) : [])]).filter((l) => !key || l.key === key || (couples && owner.type === "family" && key === owner.id));
    if (key && !lines.length) throw new UsageError(`${key} was taken back in the research and was never on the site: nothing to say of it`, { code: "site.none", params: { id: key } });
    for (const l of lines) out.set(l.key, l);
  }
  return [...out.values()];
}

/** What was entered on the site by hand (a thing taken back here: taken off there). */
export function siteEntered(tree: Tree, refs: readonly string[]): { entered: SiteLine[]; removed: SiteLine[]; same: SiteLine[] } {
  return tree.withTreeLock(() => {
    const f = readSite(tree);
    const lines = siteNamed(tree, refs);
    const at = new Date().toISOString();
    const [entered, removed, same]: [SiteLine[], SiteLine[], SiteLine[]] = [[], [], []];
    for (const l of lines) {
      if (l.state === "there") same.push(l);
      else if (l.state === "gone") {
        delete f.marks[l.key];
        removed.push(l);
      } else {
        const cites = [...new Set([...(f.marks[l.key]?.cites ?? []), ...l.cites])].sort(idOrder);
        f.marks[l.key] = { mark: l.mark, said: l.said, ...(cites.length ? { cites } : {}), entered: at };
        entered.push(l);
      }
    }
    // (no record changes, so none is a target of it: nothing that reads the operations takes it for work on the person)
    const whose = [...new Set([...entered, ...removed].map((l) => l.owner))].map((o) => ownerSaid(tree, o).replace(/ \[[^\]]*\]$/u, ""));
    if (whose.length)
      writeSite(tree, f, { op: "site.entered", targets: [], summary: `on the site: ${whose.slice(0, 3).join(", ")}${whose.length > 3 ? ` +${whose.length - 3}` : ""} — ${entered.length} entered, ${removed.length} taken off` });
    return { entered, removed, same };
  });
}

// ── a file of the site ──────────────────────────────────────────────────────

/** The letters and digits of a text, for a comparison; a character the file cut in half (U+FFFD) stays, as a gap. */
const words = (s: string | undefined) => (s ?? "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}\uFFFD]+/gu, " ").trim();

/** The site's text is the research's: the same words, or what is left of them where the file cut letters in half. */
function sameWords(ours: string | undefined, theirs: string | undefined): boolean {
  const [a, b] = [words(ours), words(theirs)];
  if (a === b) return true;
  if (!b.includes("\uFFFD")) return false;
  let at = 0;
  for (const piece of b.split(/\uFFFD+/u).filter((x) => x.trim())) {
    const i = a.indexOf(piece, at);
    if (i < 0) return false;
    at = i + piece.length;
  }
  return at > 0;
}

/** A text long enough to be told by, found inside another one. */
const ENOUGH = 12;
const inside = (a: string, b: string) => a.length >= ENOUGH && ` ${b} `.includes(` ${a} `);

/** What a fact of the research says is all said by one of the file (which may say more: another program's own words). */
function saysAll(e: Event, f: SFact): boolean {
  if (kindOf(e.kind) !== kindOf(f.kind) || (e.date ?? "") !== (f.date ?? "")) return false;
  const theirs = [f.value, f.label, f.note, f.remark, f.house, f.place];
  const has = (t: string | undefined) => !words(t) || theirs.some((x) => sameWords(t, x) || inside(words(t), words(x)));
  return (sameWords(e.place, f.place) || has(e.place)) && has(e.value) && has(e.house) && (e.kind !== "EVEN" || has(e.label));
}

/** One of several of the kind that is the same fact with something else in it: the same date, or the same words. */
const near = (e: Event, f: SFact) =>
  kindOf(e.kind) === kindOf(f.kind) && (ONE.has(kindOf(e.kind)) || (!!e.date && e.date === f.date && (e.kind !== "EVEN" || sameWords(e.label, f.label))) || (!!words(e.value) && sameWords(e.value, f.value)));

/** Facts of the research with those of the file that are the same (exact), or the same one said otherwise. */
function pairFacts(events: readonly Event[], facts: readonly SFact[]): { same: Map<string, SFact>; other: Map<string, SFact> } {
  const free = new Set(facts);
  const same = new Map<string, SFact>();
  const other = new Map<string, SFact>();
  const pass = (into: Map<string, SFact>, is: (e: Event, f: SFact) => boolean) => {
    for (const e of events) {
      if (same.has(e.id) || other.has(e.id)) continue;
      const f = [...free].find((x) => is(e, x));
      if (!f) continue;
      free.delete(f);
      into.set(e.id, f);
    }
  };
  // a fact taken back here never takes the place of one that stands
  const stands = (is: (e: Event, f: SFact) => boolean, gone: boolean) => (e: Event, f: SFact) => !!e.retracted === gone && is(e, f);
  pass(same, stands((e, f) => saysAll(e, f) && sameWords(e.place, f.place) && sameWords(e.value, f.value), false));
  pass(same, stands(saysAll, false));
  pass(same, stands((e, f) => saysAll(e, f) && sameWords(e.place, f.place) && sameWords(e.value, f.value), true));
  // a fact of the site's file the reading finds nothing in (an address of parts alone), as the import brought it: that one
  pass(same, stands((e, f) => e.origin?.by === "import" && !e.was && kindOf(e.kind) === kindOf(f.kind) && !words(saidOf(f)), false));
  pass(other, stands(near, false));
  return { same, other };
}

/** Which of the research's sources the file's citations are: made of that source of the site, or of the same record. */
function citedThere(tree: Tree, ids: readonly string[], cites: readonly SCite[], snap: Snapshot): string[] {
  if (!ids.length || !cites.length) return [];
  const program = snap.program?.split(/\s+/)[0]?.toLocaleLowerCase();
  const theirs = cites.map((c) => {
    const s = snap.sources?.get(c.source);
    return { key: c.source, texts: [c.page, citedWords(c), s?.title, s?.text, s?.page, s?.url].map(words).filter(Boolean) };
  });
  return ids.filter((id) => {
    const s = tree.get<Source>(id)!;
    const notes = s.notes.map((n) => n.text.toLocaleLowerCase());
    const mine = [s.title, s.locator, s.callNumber, s.url, s.transcript].map(words).filter((t) => t.length >= ENOUGH);
    return theirs.some((t) => {
      const xref = t.key.replace(/^x:/, "").toLocaleLowerCase();
      if (program && notes.some((n) => new RegExp(`(?<![\\p{L}\\p{N}])${program.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}\\s*:\\s*@?${xref}(?![\\p{L}\\p{N}])`, "u").test(n))) return true;
      return mine.some((a) => t.texts.some((b) => a === b || inside(a, b) || inside(b, a) || (b.includes("\uFFFD") && sameWords(a, b))));
    });
  });
}

/** The day a file says it was made (its header), YYYY-MM-DD. */
export function fileDay(text: string): string | undefined {
  const head = text.slice(0, text.search(/^\s*0\s+@/mu) + 1 || 4000);
  const m = /^\s*1\s+DATE\s+(\d{1,2})\s+([A-Z]{3})\s+(\d{4})/imu.exec(head);
  const month = m ? ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].indexOf(m[2]!.toUpperCase()) + 1 : 0;
  return m && month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : undefined;
}

/** The day of a moment on this computer's clock (the header of a file of the site has no zone). */
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** People of the file no ID of theirs tells who they are (entered there by hand): by their name, their birth and a relative. */
function matchByName(tree: Tree, snap: Snapshot): Map<string, string> {
  const at = new Map([...snap.persons.keys()].filter((k) => !k.startsWith("x:")).map((k) => [k, k]));
  const strangers = [...snap.persons.values()].filter((p) => p.key.startsWith("x:"));
  const left = tree.list<Person>("person").filter((p) => live(p) && !at.has(p.id));
  const kin = (key: string) => new Set(snap.families.filter((f) => f.partners.includes(key) || f.children.includes(key)).flatMap((f) => [...f.partners, ...f.children]).filter((k) => k !== key));
  const ours = (id: string) => new Set(tree.list<Family>("family").filter((f) => live(f) && (f.partners.includes(id) || f.children.some((c) => c.person === id))).flatMap((f) => [...f.partners, ...f.children.map((c) => c.person)]).filter((k) => k !== id));
  const is = (p: Person, x: SPerson) => {
    if (!x.names.some((n) => p.names.some((m) => !noName(m) && sameWords(nameSaid(m), n.replace(/\//gu, " "))))) return false;
    const [a, b] = [p.events.find((e) => e.kind === "BIRT" && !e.retracted)?.date, x.facts.find((f) => f.kind === "BIRT")?.date];
    if (a && b) return a === b;
    // no birth to tell by: somebody of theirs is the same on both sides
    const back = new Map([...at].map(([id, key]) => [key, id]));
    const near = ours(p.id);
    return [...kin(x.key)].some((k) => near.has(back.get(k) ?? ""));
  };
  // each found makes their relatives easier to find
  for (let again = true; again; ) {
    again = false;
    for (const p of left) {
      if (at.has(p.id)) continue;
      const taken = new Set(at.values());
      const hits = strangers.filter((x) => !taken.has(x.key) && is(p, x));
      if (hits.length !== 1 || left.some((q) => q !== p && !at.has(q.id) && is(q, hits[0]!))) continue;
      at.set(p.id, hits[0]!.key);
      again = true;
    }
  }
  return at;
}

export interface SiteCompared {
  day?: string;
  /** The people of the file, those of them the research has, those of the research the file has not. */
  people: { file: number; found: number; absent: number };
  /** The things the file has as the research, with every source. */
  confirmed: number;
  /** Said to be entered, not in this file: to be entered again (`decided`), or only not seen (a file of the same day). */
  unseen: SiteLine[];
  decided: boolean;
}

/**
 * A file exported from the site against the research: what of the research it has gets its mark, what it has otherwise is
 * said with the site's own words. A mark somebody's word made and a later file does not bear out goes (`fresh`: the file
 * was made after the last entering, whatever the day). What the site has and the research has not is strom sync's.
 */
export function siteCompare(tree: Tree, file: string, opts: { fresh?: boolean } = {}): SiteCompared {
  const snap = siteSnapshot(tree, file);
  const day = fileDay(treeFileText(file).text);
  return tree.withTreeLock(() => {
    const at = matchByName(tree, snap);
    const people = tree.list<Person>("person").filter(live);
    const known = people.filter((p) => at.has(p.id)).length;
    if (known < Math.max(1, snap.persons.size / 2))
      throw new UsageError(`this does not look like the site's copy of "${tree.config.name}": ${known} of its ${snap.persons.size} people are the research's`, { code: "tree.foreign", params: { matched: String(known), of: String(snap.persons.size), name: tree.config.name }, hint: "export the whole tree from the site (GEDCOM)" });
    const old = readSite(tree);
    if (day && old.file?.day && day < old.file.day)
      throw new UsageError(`the file is of ${day}, a newer one (${old.file.day}) was read already`, { code: "site.older", params: { day, last: old.file.day }, hint: "export the tree from the site again" });
    const now = new Date().toISOString();
    const marks: Record<string, SiteMark> = {};
    const said = (item: SiteItem, there: string | undefined, cites: string[]) => {
      marks[item.key] = { mark: there === undefined ? item.mark : "", said: there ?? item.said, ...(cites.length ? { cites } : {}) };
    };
    const facts = (r: Person | Family, theirs: readonly SFact[], cites: readonly SCite[]) => {
      const { same, other } = pairFacts(r.events, theirs);
      for (const e of r.events.filter((x) => !bare(x))) {
        const item = factItem(tree, r.id, e);
        const f = same.get(e.id) ?? other.get(e.id);
        if (f) said(item, same.has(e.id) ? undefined : saidOf(f), citedThere(tree, item.cites, cites, snap));
      }
    };
    /** The file's families of the research's, by who is in them. */
    const back = new Map([...at].map(([id, key]) => [key, id]));
    const fams = snap.families.map((f) => ({ f, partners: f.partners.map((k) => back.get(k)).filter((x): x is string => !!x), children: f.children.map((k) => back.get(k)).filter((x): x is string => !!x) }));
    const everyCite = (x: { cites?: SCite[]; facts: SFact[] }) => [...(x.cites ?? []), ...x.facts.flatMap((f) => f.cites ?? [])];
    for (const p of tree.list<Person>("person").filter((x) => !x.mergedInto)) {
      const x = snap.persons.get(at.get(p.id) ?? p.id);
      if (!x) continue;
      const couples = fams.filter((f) => f.partners.includes(p.id));
      const cites = [...everyCite(x), ...couples.flatMap((c) => everyCite(c.f))];
      for (const { item, name } of nameItems(tree, p)) {
        const hit = x.names.find((n) => sameWords(nameSaid(name), n.replace(/\//gu, " ")));
        if (hit) said(item, undefined, citedThere(tree, item.cites, cites, snap));
        else if (item.key === nameEid(p) && x.names[0] && words(x.names[0])) said(item, x.names[0].replace(/\//gu, " ").replace(/\s+/gu, " ").trim(), []);
      }
      facts(p, x.facts, cites);
    }
    for (const f of tree.list<Family>("family").filter((x) => !x.mergedInto)) {
      const item = familyItem(tree, f);
      const kids = f.children.map((c) => c.person);
      // the couple itself; one parent alone (or two never entered as one): the family their children are in
      const its = fams.filter((x) => (f.partners.length ? f.partners.every((p) => x.partners.includes(p)) && x.partners.length === f.partners.length : kids.some((k) => x.children.includes(k))));
      const parts = its.length ? its : fams.filter((x) => x.partners.some((p) => f.partners.includes(p)) && x.children.some((k) => kids.includes(k)));
      if (!parts.length) continue;
      const there = [...new Set(parts.flatMap((x) => [...x.partners.map((p) => `partner ${p}`), ...x.children.map((k) => `child ${k}`)]))].sort().join(", ");
      const cites = [...parts.flatMap((x) => everyCite(x.f)), ...f.partners.flatMap((p) => { const x = snap.persons.get(at.get(p) ?? p); return x ? everyCite(x) : []; })];
      said(item, there === item.said ? undefined : there, []);
      facts(f, parts.flatMap((x) => x.f.facts), cites);
    }
    // what somebody said to be entered and the file has not (or has not all of): a later file decides
    const unseen: SiteLine[] = [];
    let decided = true;
    const items = new Map([...tree.list<Person>("person"), ...tree.list<Family>("family")].flatMap((r) => siteItems(tree, r)).map((i) => [i.key, i]));
    for (const [key, m] of Object.entries(old.marks)) {
      const item = items.get(key);
      if (!m.entered || !item || item.gone) continue;
      const got = marks[key];
      if (got && got.mark === m.mark && (m.cites ?? []).every((c) => got.cites?.includes(c) || !item.cites.includes(c))) continue;
      const later = opts.fresh || (!!day && day > dayOf(m.entered));
      unseen.push({ ...item, state: got ? (got.mark === m.mark ? "sources" : "changed") : "new", ...(got && got.mark !== m.mark ? { there: got.said } : {}), entered: m.entered });
      if (!later) {
        marks[key] = m;
        decided = false;
      }
    }
    const confirmed = Object.entries(marks).filter(([key, m]) => !m.entered && siteLine(items.get(key)!, m)?.state === "there").length;
    const next: SiteFile = { marks, file: { at: now, ...(day ? { day } : {}) } };
    writeSite(tree, next, { op: "site.compare", targets: [], summary: `the site's file${day ? ` of ${day}` : ""} compared: ${confirmed} things there` });
    return { ...(day ? { day } : {}), people: { file: snap.persons.size, found: known, absent: people.length - known }, confirmed, unseen, decided };
  });
}

/** A record in words: a person's name, a couple's names. */
export function ownerSaid(tree: Tree, id: string): string {
  const r = tree.get<Person | Family>(id);
  if (!r) return id;
  if (r.type === "person") return `${displayName(r)} [${id}]`;
  return `${r.partners.map((p) => tree.get<Person>(p)).filter((p): p is Person => !!p).map(displayName).join(" & ") || "?"} [${id}]`;
}
