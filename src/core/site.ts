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
//
// The way of each thing is one line, and only this file says where on it a thing stands (stageOf): to enter → entered
// (somebody entered it and looked) → confirmed (a file of the site has it); not in that file: to enter again. Whatever is
// not to enter is not entered, there is no other list of it: `why` only says what it lacks (a document, a decision), and
// once it has that it is to enter by itself. The research is always right: another value on the site is an old one.

import { createHash } from "node:crypto";
import path from "node:path";
import { UsageError } from "./errors.ts";
import { foldText, htmlText } from "./text.ts";
import { isService, kindOfLabel } from "./labelkind.ts";
import { idOrder } from "./idorder.ts";
import { readJsonIfExists, stringifyCanonical } from "./json.ts";
import type { Citation, Conflict, Event, Family, Hypothesis, Input, Name, Person, RecordSet, Source } from "./model.ts";
import { nameEid } from "./namestatus.ts";
import { joinIds } from "./originalids.ts";
import { displayName, familiesAsPartner, primaryName } from "./people.ts";
import { update } from "./records.ts";
import { citedWords, kindOf as kindOfTag, ONE, siteSnapshot, treeFileText, type SCite, type SFact, type Snapshot, type SPerson } from "./sync.ts";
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
  /** Another value there, by its fields (a fact the site's file says otherwise). */
  has?: SiteFields;
}

/** A fact by the fields it is entered in. */
export interface SiteFields { date?: string; place?: string; house?: string; value?: string; label?: string }

/** Tries that came to nothing, for this value only: another one is tried anew. */
export interface SiteTries { mark: string; n: number; why?: string; /** With these sources: one found since is no vain try yet. */ cites?: string[] }

export interface SiteFile {
  marks: Record<string, SiteMark>;
  /** The last file of the site read: when, its own day. */
  file?: { at: string; day?: string };
  /** What could not be entered, or was said to be and was not in a later file. */
  tries?: Record<string, SiteTries>;
  /** People the site has of whom nothing has a mark (without a name there): on it all the same. */
  there?: string[];
  /** The titles of the sources the site has, for one of them to be chosen there and none made twice. */
  sources?: string[];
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
  /** A fact by its fields. */
  fields?: SiteFields;
  /** Why the research took it back or changed what the import said: the day, the reason, the sources. */
  because?: string;
}

/** Where a thing is on its way to the site: to enter, entered (said), confirmed (a file of the site); none: not to enter. */
export type SiteStage = "enter" | "entered" | "confirmed" | "none";

export interface SiteLine extends SiteStand {
  stage: SiteStage;
  /** What it lacks to be entered. */
  why?: string;
}

export interface SiteStand extends SiteItem {
  state: SiteState;
  /** What the site has, where it is not what the research has. */
  there?: string;
  /** The sources to add there. */
  add?: string[];
  /** What the site has by its fields, where a file of it said so. */
  has?: SiteFields;
  /** When somebody said it was entered, and no file has borne it out yet. */
  entered?: string;
}

/** The kind of a fact, whichever way it is entered: an event of its own named as a kind is of that kind. */
const kindOf = (f: Pick<Event, "kind" | "label"> | SFact): string => {
  if (f.kind !== "EVEN" || !f.label) return kindOfTag(f.kind);
  const kind = isService(f) ? "MILI" : kindOfLabel(f.label);
  // (never a birth or a marriage: there is one of each, this one is beside it)
  return kind && !ONE.has(kind) ? kind : f.kind;
};

const short = (parts: readonly string[]) => createHash("sha256").update(JSON.stringify(parts.map((p) => p.normalize("NFC")))).digest("hex").slice(0, 16);
const live = (r: { retracted?: unknown; mergedInto?: unknown }) => !r.retracted && !r.mergedInto;

/** The sources a fact cites that can be entered, a memory too: where it is known from. Never the site's tree itself (an import, a file taken in by strom sync). */
function sourcesOf(tree: Tree, cites: readonly Citation[] | undefined): string[] {
  return [...new Set((cites ?? []).map((c) => c.source))].filter((id) => {
    const s = tree.get<Source>(id);
    return !!s && live(s) && !s.imported && !(s.kind === "family-tree" && s.input && tree.get<Input & { sync?: unknown }>(s.input)?.sync);
  }).sort(idOrder);
}

const saidOf = (e: Pick<Event, "date" | "place" | "house" | "value" | "label"> | SFact) => [e.label, e.date, e.place, e.house, e.value].filter(Boolean).join(" · ");
const nameSaid = (n: Pick<Name, "given" | "surname">) => `${n.given} ${n.surname}`.replace(/\s+/gu, " ").trim();

const fieldsOf = (e: SiteFields): SiteFields => Object.fromEntries((["date", "place", "house", "value", "label"] as const).filter((k) => e[k]).map((k) => [k, e[k]]));

/** A Ukrainian or Russian patronymic after a given name. */
const PATRONYMIC = /(?<=\S)\s+\p{Lu}[\p{Ll}'’ʼ]*(?:ович|[еєйо]вич|[ьлм]ич|ліч|[іїое]вна|ична)$/u;
/** A name as the site's own fields have it: the given name alone — whose child they are says the rest. */
const siteName = (n: Pick<Name, "given" | "surname">) => nameSaid({ given: n.given.trim().replace(PATRONYMIC, ""), surname: n.surname });

/** Why a fact is not as the import had it: nothing the research rejected is without its reason. */
function becauseOf(tree: Tree, e: Event): string | undefined {
  if (e.retracted) return `rejected ${e.retracted.at.slice(0, 10)}: ${e.retracted.reason}`;
  if (!e.was) return undefined;
  const by = (e.was.because ?? []).map((id) => `${id} ${tree.get<Source>(id)?.title ?? ""}`.trim());
  return `changed ${e.was.at.slice(0, 10)}${by.length ? ` by ${by.join("; ")}` : ""}`;
}

function factItem(tree: Tree, owner: string, e: Event): SiteItem {
  const because = becauseOf(tree, e);
  return {
    ...(because ? { because } : {}),
    fields: fieldsOf(e),
    key: e.id, owner, kind: e.kind, said: saidOf(e), cites: sourcesOf(tree, e.citations),
    mark: short([e.kind, e.date ?? "", e.place ?? "", e.house ?? "", e.value ?? "", e.label ?? ""]),
    ...(e.status ? { status: e.status } : {}),
    ...(e.retracted ? { gone: true as const } : {}),
  };
}

/** A marriage of which nothing is known but that they were a couple: the family says it, nothing to enter on its own. */
const bare = (e: Event) => e.kind === "MARR" && !saidOf(e);

const noName = (n: Pick<Name, "given" | "surname">) => !/[\p{L}\p{N}]/u.test(nameSaid(n));

const nameMark = (n: Name) => short(["NAME", n.given, n.surname, n.prefix ?? "", n.suffix ?? "", n.kind === "married" ? "married" : ""]);

function nameItems(tree: Tree, p: Person): { item: SiteItem; name: Name }[] {
  const first = primaryName(p);
  const form = (n: Name) => `${words(siteName(n))}|${n.kind === "married" ? "married" : ""}`;
  const names = p.names.filter((n) => !noName(n));
  // two names the site would have alike are one there: the first of them
  return names.filter((n) => n === first || (form(n) !== form(first) && names.find((m) => m !== first && form(m) === form(n)) === n)).map((name) => {
    const mark = nameMark(name);
    return { name, item: { key: name === first ? nameEid(p) : `${nameEid(p)}-${mark}`, owner: p.id, kind: "NAME", said: siteName(name), mark, cites: sourcesOf(tree, name.citations), ...(name.status ? { status: name.status } : {}) } };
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
  return { marks: f?.marks && typeof f.marks === "object" ? f.marks : {}, ...(f?.file ? { file: f.file } : {}), ...(f?.tries ? { tries: f.tries } : {}), ...(f?.there ? { there: f.there } : {}), ...(f?.sources ? { sources: f.sources } : {}) };
}

function writeSite(tree: Tree, next: SiteFile, op: { op: string; targets: string[]; summary: string }): void {
  tree.putFile(SITE_FILE, stringifyCanonical(next), op);
}

/** How a thing of the research stands on the site by its mark. */
export function siteLine(item: SiteItem, m: SiteMark | undefined): SiteStand | undefined {
  if (item.gone) return m ? { ...item, state: "gone", there: m.said, ...(m.entered ? { entered: m.entered } : {}) } : undefined;
  // (one person alone is no family there: nothing to enter)
  if (!m && item.kind === "FAMILY" && !item.said.includes(", ")) return undefined;
  if (!m) return { ...item, state: "new", ...(item.cites.length ? { add: item.cites } : {}) };
  const add = item.cites.filter((c) => !m.cites?.includes(c));
  const rest = { ...(m.entered ? { entered: m.entered } : {}), ...(add.length ? { add } : {}) };
  if (m.mark !== item.mark) return { ...item, ...rest, state: "changed", there: m.said, ...(m.has ? { has: m.has } : {}) };
  return { ...item, ...rest, state: add.length ? "sources" : "there" };
}

/** How sure the research is to be of a fact for the site: each by its own status. */
const SURE = new Set(["proven", "probable", "possible"]);
/** Tried so many times and never on the site: trying again changes nothing. */
const TRIES = 2;
/** What a thing lacks for the site. Its status decides; where nobody said one (a name), more than a memory or a tree is to say it. */
function lacks(tree: Tree, i: SiteItem): string | undefined {
  if (i.status && !SURE.has(i.status)) return `not sure enough: ${i.status}`;
  if (!i.cites.length) return "no source says it";
  const told = (id: string) => ["family-memory", "family-tree"].includes(tree.get<Source>(id)?.kind ?? "");
  return !i.status && i.cites.every(told) ? "only a memory or a family tree says it, with no status of how sure it is" : undefined;
}

/** What the research has not decided: of whom an open hypothesis or an open conflict is. */
function undecided(tree: Tree): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (id: string, by: string) => out.set(id, [...new Set([...(out.get(id) ?? []), by])]);
  for (const h of tree.list<Hypothesis>("hypothesis"))
    if (live(h) && h.state === "open") for (const id of [...h.subject, ...h.variants.flatMap((v) => v.linked ?? [])]) add(id, h.id);
  for (const c of tree.list<Conflict>("conflict")) if (live(c) && c.state === "open") for (const id of c.subject) add(id, c.id);
  return out;
}

const isOn = (f: SiteFile, p: Person) => !!f.marks[nameEid(p)] || p.events.some((e) => f.marks[e.id]) || !!f.there?.includes(p.id);

/** It came to nothing before: the same value with no source that was not tried. */
const inVain = (t: SiteTries | undefined, mark: string, cites: readonly string[]): t is SiteTries => !!t && t.mark === mark && (t.cites ? cites.every((c) => t.cites!.includes(c)) : true);

/** Where a thing is on its way, by rule alone: nobody sets it but by entering, by a file of the site or by a hold. */
function stageOf(tree: Tree, l: SiteStand, r: Person | Family, f: SiteFile, open: Map<string, string[]>): SiteLine {
  if (l.state === "there") return { ...l, stage: l.entered ? "entered" : "confirmed" };
  const not = (why: string): SiteLine => ({ ...l, stage: "none", why });
  const tried = f.tries?.[l.key];
  // (a try noted before its sources were: nobody knows which of them it was)
  if (inVain(tried, l.mark, l.cites) && (tried.cites || l.state !== "sources") && tried.n >= TRIES) return not(`tried ${tried.n} times: ${tried.why ?? "the site's file never had it"}`);
  // whose it is, and for a family whoever is or was put in it
  const whose = l.kind === "FAMILY" ? [l.owner, ...new Set(`${l.said} ${l.there ?? ""}`.match(/P\p{N}{4,}/gu) ?? [])] : [l.owner, l.key];
  const by = [...new Set(whose.flatMap((id) => open.get(id) ?? []))].sort(idOrder);
  if (by.length) return not(`not decided: ${by.join(", ")}`);
  if (!live(r)) return not("the whole record was taken back: taken off the site by hand");
  if (l.state === "gone") return { ...l, stage: "enter" };
  const lack = l.kind === "FAMILY" ? undefined : lacks(tree, l);
  if (lack) return not(lack);
  if (r.type === "person") {
    if (l.key !== nameEid(r) && !isOn(f, r)) {
      const name = nameItems(tree, r)[0]?.item;
      if (!name || lacks(tree, name)) return not("the person is not on the site and their name cannot be entered yet");
    }
  }
  return { ...l, stage: "enter" };
}

/** The relatives of a person by the families nothing open is of. */
function relativesOf(families: readonly Family[], open: Map<string, string[]>, id: string, on: (id: string) => boolean): { as: "child" | "partner"; of: string[] }[] {
  return families.filter((f) => !open.has(f.id)).flatMap((f): { as: "child" | "partner"; of: string[] }[] => {
    const partners = f.partners.filter((p) => p !== id && on(p));
    if (!partners.length) return [];
    return f.partners.includes(id) ? [{ as: "partner", of: partners }] : f.children.some((c) => c.person === id) ? [{ as: "child", of: partners }] : [];
  });
}

/** Everyone who is on the site or can be added there, each as a relative of somebody before them. */
function withinReach(tree: Tree, site: SiteFile, open: Map<string, string[]>): Set<string> {
  const people = tree.list<Person>("person").filter(live);
  const families = tree.list<Family>("family").filter(live);
  const out = new Set(people.filter((p) => isOn(site, p)).map((p) => p.id));
  const waiting = people.filter((p) => {
    const name = out.has(p.id) ? undefined : nameItems(tree, p)[0]?.item;
    const l = name && siteLine(name, site.marks[name.key]);
    return !!l && stageOf(tree, l, p, site, open).stage === "enter";
  });
  for (let again = true; again; ) {
    again = false;
    for (const p of waiting)
      if (!out.has(p.id) && relativesOf(families, open, p.id, (x) => out.has(x)).length) {
        out.add(p.id);
        again = true;
      }
  }
  return out;
}

/** Of these people and families (none: all) everything, each with how it stands on the site. */
export function siteLines(tree: Tree, of?: readonly (Person | Family)[]): SiteLine[] {
  const site = readSite(tree);
  const { marks } = site;
  const open = undecided(tree);
  let reach: Set<string> | undefined;
  const put = (l: SiteStand, r: Person | Family) => {
    const s = stageOf(tree, l, r, site, open);
    // (looked at only for those who are not on the site themselves)
    const far = s.stage === "enter" && (r.type === "person" ? [r.id] : [...r.partners, ...r.children.map((c) => c.person)]).some((id) => {
      const p = tree.get<Person>(id);
      return !!p && live(p) && !isOn(site, p) && !(reach ??= withinReach(tree, site, open)).has(id);
    });
    out.push(far ? { ...s, stage: "none", why: r.type === "person" ? "nobody of theirs is on the site to add them to" : "somebody of the family cannot be on the site yet" } : s);
  };
  const all = of ?? [...tree.list<Person>("person"), ...tree.list<Family>("family")].filter((r) => !r.mergedInto).sort((a, b) => idOrder(a.id, b.id));
  const out: SiteLine[] = [];
  const seen = new Set<string>();
  for (const r of all) {
    for (const i of siteItems(tree, r)) {
      seen.add(i.key);
      const l = siteLine(i, marks[i.key]);
      if (l) put(l, r);
    }
    // another name of theirs taken back since: only its mark is left
    if (r.type === "person") for (const n of r.names) seen.add(`${nameEid(r)}-${nameMark(n)}`);
    if (r.type === "person")
      for (const [key, m] of Object.entries(marks))
        if (key.startsWith(`${nameEid(r)}-`) && !seen.has(key)) put({ key, owner: r.id, kind: "NAME", said: m.said, mark: "", cites: [], gone: true, state: "gone", there: m.said }, r);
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
    // a whole person: what was to be entered of them; a thing that was not, only by its own number
    const own = new Set(refs.map((x) => x.trim()));
    const lines = siteNamed(tree, refs).filter((l) => l.stage !== "none" || own.has(l.key));
    const unknown = siteImport(tree) ? lines.filter((l) => l.state === "new" && l.key === nameEid(tree.get<Person | Family>(l.owner) as Person)).map((l) => tree.get<Person>(l.owner)!).filter(isNew) : [];
    if (unknown.length)
      throw new UsageError(`${unknown.map((p) => ownerSaid(tree, p.id)).join(", ")}: new on the site — first the number it gave them`, { code: "site.number", params: { said: unknown[0]!.id }, hint: `strom site number ${unknown[0]!.id} <the address of their page there>` });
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

/** What could not be entered now, with why: tried again after the rest, and after so many times no more (TRIES). */
export function siteFailed(tree: Tree, refs: readonly string[], why: string): SiteLine[] {
  return tree.withTreeLock(() => {
    const f = readSite(tree);
    const tries = { ...f.tries };
    const lines = siteNamed(tree, refs).filter((l) => l.stage === "enter");
    if (!lines.length) return [];
    for (const l of lines) tries[l.key] = { mark: l.mark, n: (inVain(tries[l.key], l.mark, l.cites) ? tries[l.key]!.n : 0) + 1, why, ...(l.cites.length ? { cites: l.cites } : {}) };
    writeSite(tree, { ...f, tries }, { op: "site.failed", targets: [], summary: `not entered on the site: ${lines.map((l) => l.key).join(", ")} — ${why}` });
    return siteNamed(tree, lines.map((l) => l.key));
  });
}

/** The import the research has the site's tree from: whose numbers the site's are. */
function siteImport(tree: Tree, program?: string): Source | undefined {
  const of = program && foldText(program);
  return tree.list<Source>("source").filter((s) => live(s) && !!s.imported?.program && (of ? foldText(s.imported.program) === of : tree.list<Person>("person").some((p) => p.originalIds?.some((o) => o.source === s.id)))).sort((a, b) => idOrder(a.id, b.id))[0];
}

/** Of the research alone: the site never gave them a number, there is nobody there to compare them with. */
export const isNew = (p: Person): boolean => !(p.originalIds ?? []).length;

/** The number written on a record when the person was entered, until a file of the site gives the rest of their IDs. */
const givenNumber = (p: Person) =>
  (p.originalIds ?? []).filter((o) => o.xid && !o.ids?.some((l) => l.tag.toUpperCase() === "_UID")).flatMap((o) => o.ids ?? []).map((l) => /^MH:I(\d{1,6})$/u.exec(l.value)?.[1]).find(Boolean);

/** Somebody new was entered on the site: the number it gave them, onto their record (I501245, or the address of their page). */
export function siteNumber(tree: Tree, id: string, said: string): { person: string; number: string } {
  return tree.withTreeLock(() => {
    const p = tree.get<Person>(id.trim());
    if (!p || p.type !== "person" || !live(p)) throw new UsageError(`${id} is no person (P…) of the research`, { code: "site.none", params: { id } });
    const t = said.trim();
    const own = /^(?:MH:)?I(\d{1,6})$/u.exec(t)?.[1] ?? /(?:^|-)4(\d{6})(?:$|[/?#])/u.exec(t)?.[1]?.replace(/^0+(?=\d)/u, "");
    if (!own) throw new UsageError(`"${t}" is no number of a person on the site`, { code: "site.number", params: { said: t }, hint: "the address of their page (…-4501245) or the number of the site's file (I501245)" });
    const line = { tag: "RIN", value: `MH:I${own}` };
    const has = (x: Person) => !!x.originalIds?.some((o) => o.ids?.some((l) => l.value === line.value));
    if (has(p)) return { person: p.id, number: `I${own}` };
    const other = tree.list<Person>("person").find((x) => x.id !== p.id && live(x) && has(x));
    if (other) throw new UsageError(`I${own} is ${ownerSaid(tree, other.id)} already`, { code: "site.number", params: { said: t }, hint: "look at the page again: is it the one just entered?" });
    if (!isNew(p)) throw new UsageError(`${ownerSaid(tree, p.id)} has a number of the site already: ${numbersOf(p).join(", ")}`, { code: "site.number", params: { said: t } });
    const site = siteImport(tree);
    if (!site) throw new UsageError("the research has no file of the site taken in: there is nothing its numbers are of", { code: "site.number", params: { said: t } });
    update<Person>(tree, p.id, "person", (x) => ({ ...x, originalIds: joinIds(x.originalIds, [{ source: site.id, ids: [line], xid: true }]).list }), { op: "person.edit", summary: `${p.id} number of the web site: I${own}` });
    return { person: p.id, number: `I${own}` };
  });
}

/** The site's numbers of a person: of the file, and of their page (MyHeritage: 4 and the six digits of the file's). */
function numbersOf(p: Person): string[] {
  const page = (n: string) => `profile 4${n.padStart(6, "0")}`;
  return [...new Set((p.originalIds ?? []).flatMap((o) => {
    const own = o.ids?.map((i) => /^MH:I(\d{1,6})$/u.exec(i.value)?.[1]).find(Boolean);
    return own ? [page(own)] : o.xref ? [o.xref] : [];
  }))];
}

/** One person or family to enter now, with everything of theirs that is to be entered. */
export interface SiteNext {
  owner: string;
  /** The site's own numbers of the person. */
  ids: string[];
  /** The numbers of those they are added to, by their ID here. */
  pages?: Record<string, string[]>;
  /** Of the research alone: no number of the site, nobody there to compare with. */
  new?: true;
  /** Not on the site yet: entered as a relative of these. */
  add?: { as: "child" | "partner"; of: string[] }[];
  lines: SiteLine[];
  /** What waits after this one. */
  left: { things: number; owners: number };
}

/**
 * The next one to enter: people who are on the site first, then those who can be added there as somebody's relative,
 * then the families all of whose people are there. Always the same one until it is said to be entered or to have failed;
 * what failed once comes after the rest.
 */
export function siteNext(tree: Tree): SiteNext | undefined {
  const site = readSite(tree);
  const { tries } = site;
  const on = (id: string) => {
    const p = tree.get<Person>(id);
    return !!p && isOn(site, p);
  };
  const todo = new Map<string, SiteLine[]>();
  for (const l of siteLines(tree)) if (l.stage === "enter") todo.set(l.owner, [...(todo.get(l.owner) ?? []), l]);
  const families = tree.list<Family>("family").filter(live);
  const open = undecided(tree);
  const relatives = (id: string) => relativesOf(families, open, id, on);
  const failed = (id: string) => todo.get(id)!.some((l) => inVain(tries?.[l.key], l.mark, l.cites));
  const ids = [...todo.keys()].sort((a, b) => Number(failed(a)) - Number(failed(b)));
  const people = ids.filter((id) => tree.get<Person | Family>(id)?.type === "person");
  const members = (id: string) => {
    const f = tree.get<Family>(id)!;
    return [...f.partners, ...f.children.map((c) => c.person)].filter((p) => { const x = tree.get<Person>(p); return !!x && live(x); });
  };
  const ready = (x: string) => (!people.includes(x) ? members(x).every(on) : on(x) || (!open.has(x) && relatives(x).length > 0));
  const order = [...people.filter(on), ...people.filter((p) => !on(p)), ...ids.filter((x) => !people.includes(x))].filter(ready);
  const id = order.find((x) => !failed(x)) ?? order[0];
  if (!id) return undefined;
  const r = tree.get<Person | Family>(id)!;
  const lines = todo.get(id)!;
  // whose pages it is done on: of those a person is added to, of everyone in a family
  const others = r.type === "family" ? members(id) : !on(id) ? relatives(id).flatMap((x) => x.of) : [];
  const pages = Object.fromEntries([...new Set(others)].map((p) => [p, numbersOf(tree.get<Person>(p)!)] as const).filter(([, n]) => n.length));
  return {
    owner: id,
    ids: r.type === "person" ? numbersOf(r) : [],
    ...(r.type === "person" && isNew(r) ? { new: true as const } : {}),
    ...(r.type === "person" && !on(id) ? { add: relatives(id) } : {}),
    ...(Object.keys(pages).length ? { pages } : {}),
    lines,
    left: { things: [...todo.values()].flat().length - lines.length, owners: todo.size - 1 },
  };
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
const inside = (a: string, b: string) => a.length >= ENOUGH && (` ${b} `.includes(` ${a} `) || (b.includes("\uFFFD") && insideCut(a, b)));
/** The same where the file cut letters in half: each of them, in two pieces or one, stands for any one letter. */
function insideCut(a: string, b: string): boolean {
  const [x, y] = [[...` ${a} `], [...` ${b.replace(/\uFFFD+/gu, "\uFFFD")} `]];
  for (let i = 0; i + x.length <= y.length; i++) {
    let j = 0;
    while (j < x.length && (x[j] === y[i + j] || (y[i + j] === "\uFFFD" && x[j] !== " "))) j++;
    if (j === x.length) return true;
  }
  return false;
}

/** What a fact of the research says is all said by one of the file (which may say more: another program's own words). */
function saysAll(e: Event, f: SFact): boolean {
  if (kindOf(e) !== kindOf(f) || (e.date ?? "") !== (f.date ?? "")) return false;
  const theirs = [f.value, f.label, f.note, f.remark, f.house, f.place];
  const has = (t: string | undefined) => !words(t) || theirs.some((x) => sameWords(t, x) || inside(words(t), words(x)));
  return (sameWords(e.place, f.place) || has(e.place)) && has(e.value) && has(e.house) && (kindOf(e) !== "EVEN" || has(e.label));
}

/** One of several of the kind that is the same fact with something else in it: the same date, or the same words. */
const near = (e: Event, f: SFact) =>
  kindOf(e) === kindOf(f) && (ONE.has(kindOf(e)) || (!!e.date && e.date === f.date && (kindOf(e) !== "EVEN" || sameWords(e.label, f.label))) || (!!words(e.value) && sameWords(e.value, f.value)));

/** The fact as the import had it, before the research changed it. */
const before = (e: Event): Event => (e.was ? { ...e, ...Object.fromEntries((e.was.parts ?? []).map((k) => [k, e.was![k]])) } : e);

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
  pass(same, stands((e, f) => e.origin?.by === "import" && !e.was && kindOf(e) === kindOf(f) && !words(saidOf(f)), false));
  pass(other, stands((e, f) => !!e.was && saysAll(before(e), f), false));
  pass(other, stands(near, false));
  // rejected here in whatever words, and nothing of the kind stands in its place: the site still has what was rejected
  pass(other, stands((e, f) => !!e.was && saysAll(before(e), f), true));
  pass(other, stands((e, f) => kindOf(e) === kindOf(f) && ONE.has(kindOf(e)) && !events.some((x) => !x.retracted && kindOf(x) === kindOf(e)), true));
  return { same, other };
}

/** The number the archive's own page of an image or a record has, at the end of its address (…/files/55/555304.jpg, …record1234567/). */
const pageNumber = (url: string | undefined) => (url && !url.includes("?") ? /(\d{5,})(?:\.\p{L}+)?\/?$/u.exec(url)?.[1] : undefined);

/** The image of a film an address opens at (…/film/120339044?i=373, …/ark:/61903/3:1:ABCD?i=373): the same number under each of its addresses. */
const imageAt = (t: string | undefined) => /[?&]i=(\d+)/u.exec(t ?? "")?.[1];
/** The numbers of the entries a text names ("№ 10", "№10"). */
const entriesIn = (t: string) => new Set([...t.matchAll(/№\s*(\d+)/gu)].map((m) => m[1]!));

/** A shelfmark in a text: fond, inventory, file ("ф. Р-22, оп. 3, спр. 9", "Р-11 оп.2"). */
function shelfmark(text: string | undefined): { archive?: string; fond: string; file?: string } | undefined {
  const m = /(?:^|[^\p{L}\p{N}])((?:[рp]\s*-?\s*)?\d+)[\s,.]*(?:оп|inv|op)\.?\s*(\d+)(?:[\s,.]*(?:спр|сп|д|од\.?\s*зб|sign|k)\.?\s*(\d+))?/iu.exec(text ?? "");
  if (!m) return undefined;
  const archive = /(?:^|[^\p{L}])(\p{Lu}{4,6})(?=[^\p{L}]|$)/u.exec(text!)?.[1];
  return { ...(archive ? { archive } : {}), fond: `${m[1]!.toLocaleLowerCase().replace("p", "р").replace(/[\s-]/gu, "")}/${m[2]}`, ...(m[3] ? { file: m[3] } : {}) };
}

/** Text of the research's own (its numbers of records, of conversations) is nothing for the site. */
const forSite = (t: string | undefined) => (t && !/[\da-f]{8}-[\da-f]{4}-/iu.test(t) ? t.replace(/\s*\((?:[A-Z]\p{N}{4,}[,;\s]*)+\)/gu, "").trim() : "");

/** A book's or a paper's own title, out of the research's words on it (`Edition: «The Parish Gazette» (scans, 40 issues) · news`). */
const ownTitle = (t: string | undefined) => /[«„“"]([^«»„“”"]{8,})[»“”"]/u.exec(t ?? "")?.[1]?.trim();

const yearsIn = (t: string | undefined) => (t?.match(/(?<!\d)1[5-9]\d\d(?!\d)|(?<!\d)20\d\d(?!\d)/gu) ?? []).map(Number);

/** The years two titles name can be of one book: none named, or their spans meet. */
const yearsMeet = (a: number[], b: number[]) => !a.length || !b.length || (Math.min(...a) <= Math.max(...b) && Math.min(...b) <= Math.max(...a));

/** A source as the fields of the site's citation take it. */
export interface SiteCite {
  /** The site's own source to choose, by the shelfmark (or a title alike); none known: the one it is of, in the research's words. */
  source?: string;
  of: string;
  page: string;
  text: string;
  /** 3 an original's own word, 2 a later or second-hand one, 1 a memory or somebody's family tree. */
  quay: 1 | 2 | 3;
}

/** So much of a record's words goes to the site: from its beginning, or around where it first says one of these names. */
const QUOTED = 600;
function quoted(said: string, about: readonly string[]): string {
  if (said.length <= QUOTED) return said;
  const low = said.toLocaleLowerCase();
  // (a name by its beginning: a record has it in another case, another ending)
  const hits = about.map((n) => n.trim().toLocaleLowerCase()).filter((n) => n.length > 3).map((n) => low.indexOf(n.slice(0, Math.max(4, n.length - 3)))).filter((i) => i >= 0);
  const at = hits.length ? Math.max(0, Math.min(...hits) - QUOTED / 4) : 0;
  const from = at ? said.indexOf(" ", at) + 1 : 0;
  const part = said.slice(from, from + QUOTED);
  return `${from ? "… " : ""}${from + QUOTED < said.length ? `${part.replace(/\s\S*$/u, "")} …` : part}`;
}

/** `about`: the names of whom it is cited for — a long record is quoted where it speaks of them. */
export function siteCite(tree: Tree, id: string, about: readonly string[] = []): SiteCite {
  const s = tree.get<Source>(id)!;
  const set = s.recordset ? tree.get<RecordSet>(s.recordset) : undefined;
  // (a conversation kept in a program: its title says who told it and when, the rest is of the research alone)
  const talk = [s.locator, s.callNumber].some((t) => t && !forSite(t));
  const call = talk ? "" : forSite(s.callNumber || set?.callNumber);
  const title = forSite(s.title) || s.title;
  const mark = shelfmark(call) ?? shelfmark(set?.title) ?? (talk ? undefined : shelfmark(s.locator));
  const book = mark ? undefined : ownTitle(set?.title);
  // (the year it came out, said right after its title; the book's years here can be of what it tells about)
  const out = book ? /^[»“”"][\s,(]*(\d{4}(?:\s*[-–]\s*\d{4})?)(?!\d)/u.exec(set!.title.slice(set!.title.indexOf(book) + book.length))?.[1] : undefined;
  const there = readSite(tree).sources ?? [];
  const same = (exact: boolean) => there.find((t) => {
    const m = shelfmark(t);
    return !!m && !!mark && m.fond === mark.fond && (exact ? !!m.file && m.file === mark.file : !m.file) && (!m.archive || !mark.archive || m.archive === mark.archive);
  });
  const source = same(true) ?? same(false) ?? there.find((t) => words(t) === words(title))
    ?? (book && set ? there.find((t) => inside(words(book), words(t)) && yearsMeet(yearsIn(t), yearsIn(`${set.title} ${set.years ?? ""}`))) : undefined);
  // what somebody told, word for word, is the research's own (of the living, never meant for the family to read): who told it and when goes, their words stay
  const told = talk || s.kind === "family-memory" || s.kind === "family-tree";
  const said = told ? "" : (s.transcript ?? "").replace(/\s+/gu, " ").trim();
  return {
    ...(source ? { source } : {}),
    // (what follows a " · " is a remark of the research's)
    // no book of it here, its file known: that file, one source of the site for all that is cited from it
    of: set ? [book ?? set.title.split(" · ")[0]!.trim(), out ?? set.years].filter(Boolean).join(", ") : mark?.file && mark.archive ? `${mark.archive} ф. ${mark.fond.split("/")[0]!.toLocaleUpperCase()}, оп. ${mark.fond.split("/")[1]}, спр. ${mark.file}` : [title, s.author].filter(Boolean).join(", "),
    page: [call, talk ? "" : forSite(s.locator), s.url].filter(Boolean).join(", "),
    text: said ? `${title}: «${quoted(said, about)}»` : title,
    quay: told ? 1 : s.information === "primary" && s.form === "original" ? 3 : 2,
  };
}

/** Which of the research's sources the file's citations are: made of that source of the site, or of the same record. */
function citedThere(tree: Tree, ids: readonly string[], cites: readonly SCite[], snap: Snapshot): string[] {
  if (!ids.length || !cites.length) return [];
  const program = snap.program?.split(/\s+/)[0]?.toLocaleLowerCase();
  const theirs = cites.map((c) => {
    const s = snap.sources?.get(c.source);
    // (the site keeps its texts as pages: «…» is &laquo;…&raquo; there)
    const said = citedWords(c);
    const text = said && htmlText(said);
    return { key: c.source, image: imageAt(c.page) ?? imageAt(s?.url), entries: entriesIn([c.page, text, s?.title].join(" ")), texts: [c.page, text, s?.title, s?.text, s?.page, s?.url].map(words).filter(Boolean) };
  });
  return ids.filter((id) => {
    const s = tree.get<Source>(id)!;
    const notes = s.notes.map((n) => n.text.toLocaleLowerCase());
    const mine = [s.title, forSite(s.title), s.locator, s.callNumber, s.url, s.transcript].map(words).filter((t) => t.length >= ENOUGH);
    const page = pageNumber(s.url);
    const [image, entries] = [imageAt(s.url), entriesIn([s.title, s.locator].join(" "))];
    return theirs.some((t) => {
      // the same image of a film under another address, and the same entry on it
      if (image && t.image === image && [...entries].some((n) => t.entries.has(n))) return true;
      // the same image or record under another address of the archive's: the number of its page is there
      if (page && t.texts.some((x) => ` ${x} `.includes(` ${page} `))) return true;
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

/**
 * Who of the research is who of the file: by the IDs the site gave them, else by the number written on their record when
 * they were entered there (strom site number). `byName`: those the site has under a number nobody wrote down, once, by
 * their name, their birth and a relative.
 */
function whoIsWho(tree: Tree, snap: Snapshot, byName: boolean): Map<string, string> {
  const at = new Map([...snap.persons.keys()].filter((k) => !k.startsWith("x:")).map((k) => [k, k]));
  for (const p of tree.list<Person>("person")) {
    const own = live(p) && !at.has(p.id) ? givenNumber(p) : undefined;
    if (own && snap.persons.has(`x:I${own}`)) at.set(p.id, `x:I${own}`);
  }
  if (!byName) return at;
  const known = new Set(at.values());
  const strangers = [...snap.persons.values()].filter((p) => p.key.startsWith("x:") && !known.has(p.key));
  const left = tree.list<Person>("person").filter((p) => live(p) && !at.has(p.id));
  const kin = (key: string) => new Set(snap.families.filter((f) => f.partners.includes(key) || f.children.includes(key)).flatMap((f) => [...f.partners, ...f.children]).filter((k) => k !== key));
  const ours = (id: string) => new Set(tree.list<Family>("family").filter((f) => live(f) && (f.partners.includes(id) || f.children.some((c) => c.person === id))).flatMap((f) => [...f.partners, ...f.children.map((c) => c.person)]).filter((k) => k !== id));
  const is = (p: Person, x: SPerson) => {
    if (!x.names.some((n) => p.names.some((m) => !noName(m) && [nameSaid(m), siteName(m)].some((s) => sameWords(s, n.replace(/\//gu, " ")))))) return false;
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

/**
 * Those the site has under a number of its own get all its IDs of them on their record (as the user's own an import
 * joined: `xid`), of the import of the same site: from then on they are known by them, here and by strom sync — never
 * made a second time.
 */
function keepNumbers(tree: Tree, snap: Snapshot, at: ReadonlyMap<string, string>): void {
  const site = siteImport(tree, snap.program);
  if (!site) return;
  for (const [id, key] of at) {
    const lines = key.startsWith("x:") ? (snap.persons.get(key)?.ids ?? []).filter((b) => !b.xid).flatMap((b) => b.ids) : [];
    if (!lines.length) continue;
    const entry = { source: site.id, ids: lines, xid: true as const };
    if (!joinIds(tree.get<Person>(id)?.originalIds, [entry]).changed) continue;
    update<Person>(tree, id, "person", (p) => ({ ...p, originalIds: joinIds(p.originalIds, [entry]).list }), { op: "person.edit", summary: `${id} IDs of the web site: ${key.slice(2)}` });
  }
}

export interface SiteCompared {
  day?: string;
  /** The people of the file, those of them the research has, those of the research the file has not. */
  people: { file: number; found: number; absent: number; new: number };
  /** People the site has and the research has not: to be added to the research first. */
  strangers: { id: string; name: string }[];
  /** The things the file has as the research, with every source. */
  confirmed: number;
  /** Said to be entered, not in this file: to be entered again (`decided`), or only not seen (a file of the same day). */
  unseen: SiteStand[];
  decided: boolean;
}

/**
 * A file exported from the site against the research: what of the research it has gets its mark, what it has otherwise is
 * said with the site's own words. A mark somebody's word made and a later file does not bear out goes (`fresh`: the file
 * was made after the last entering, whatever the day). What the site has and the research has not is strom sync's.
 */
export function siteCompare(tree: Tree, file: string, opts: { fresh?: boolean; byName?: boolean } = {}): SiteCompared {
  const snap = siteSnapshot(tree, file);
  const day = fileDay(treeFileText(file).text);
  return tree.withTreeLock(() => {
    const old = readSite(tree);
    const at = whoIsWho(tree, snap, !!opts.byName);
    const people = tree.list<Person>("person").filter(live);
    const known = people.filter((p) => at.has(p.id)).length;
    if (known < Math.max(1, snap.persons.size / 2))
      throw new UsageError(`this does not look like the site's copy of "${tree.config.name}": ${known} of its ${snap.persons.size} people are the research's`, { code: "tree.foreign", params: { matched: String(known), of: String(snap.persons.size), name: tree.config.name }, hint: "export the whole tree from the site (GEDCOM)" });
    if (day && old.file?.day && day < old.file.day)
      throw new UsageError(`the file is of ${day}, a newer one (${old.file.day}) was read already`, { code: "site.older", params: { day, last: old.file.day }, hint: "export the tree from the site again" });
    const now = new Date().toISOString();
    const marks: Record<string, SiteMark> = {};
    const said = (item: SiteItem, there: string | undefined, cites: string[], has?: SiteFields) => {
      marks[item.key] = { mark: there === undefined ? item.mark : "", said: there ?? item.said, ...(cites.length ? { cites } : {}), ...(has && there !== undefined ? { has: fieldsOf(has) } : {}) };
    };
    const facts = (r: Person | Family, theirs: readonly SFact[], cites: readonly SCite[]) => {
      const { same, other } = pairFacts(r.events, theirs);
      for (const e of r.events.filter((x) => !bare(x))) {
        const item = factItem(tree, r.id, e);
        const f = same.get(e.id) ?? other.get(e.id);
        if (f) said(item, same.has(e.id) ? undefined : saidOf(f), citedThere(tree, item.cites, cites, snap), f);
      }
    };
    /** The file's families of the research's, by who is in them. */
    const ours = new Map([...at].map(([id, key]) => [key, id]));
    const fams = snap.families.map((f) => ({ f, partners: f.partners.map((k) => ours.get(k)).filter((x): x is string => !!x), children: f.children.map((k) => ours.get(k)).filter((x): x is string => !!x) }));
    const everyCite = (x: { cites?: SCite[]; facts: SFact[] }) => [...(x.cites ?? []), ...x.facts.flatMap((f) => f.cites ?? [])];
    for (const p of tree.list<Person>("person").filter((x) => !x.mergedInto)) {
      const x = snap.persons.get(at.get(p.id) ?? p.id);
      if (!x) continue;
      const couples = fams.filter((f) => f.partners.includes(p.id));
      const cites = [...everyCite(x), ...couples.flatMap((c) => everyCite(c.f))];
      for (const { item, name } of nameItems(tree, p)) {
        const hit = x.names.find((n) => [nameSaid(name), siteName(name)].some((s) => sameWords(s, n.replace(/\//gu, " "))));
        // (shown there by another of the names they have here: right too, never put the other way round)
        const known = !hit && item.key === nameEid(p) && !!x.names[0] && p.names.some((n) => n !== name && !noName(n) && [nameSaid(n), siteName(n)].some((s) => sameWords(s, x.names[0]!.replace(/\//gu, " "))));
        if (hit || known) said(item, undefined, citedThere(tree, item.cites, cites, snap));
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
    const unseen: SiteStand[] = [];
    const tries = { ...old.tries };
    let decided = true;
    const items = new Map([...tree.list<Person>("person"), ...tree.list<Family>("family")].flatMap((r) => siteItems(tree, r)).map((i) => [i.key, i]));
    for (const [key, m] of Object.entries(old.marks)) {
      const item = items.get(key);
      if (!m.entered || !item || item.gone) continue;
      const got = marks[key];
      if (got && got.mark === m.mark && (m.cites ?? []).every((c) => got.cites?.includes(c) || !item.cites.includes(c))) {
        delete tries[key];
        continue;
      }
      const later = opts.fresh || (!!day && day > dayOf(m.entered));
      unseen.push({ ...item, state: got ? (got.mark === m.mark ? "sources" : "changed") : "new", ...(got && got.mark !== m.mark ? { there: got.said } : {}), entered: m.entered });
      if (!later) {
        marks[key] = m;
        decided = false;
      } else tries[key] = { mark: m.mark, n: (inVain(tries[key], m.mark, m.cites ?? []) ? tries[key]!.n : 0) + 1, ...(m.cites?.length ? { cites: m.cites } : {}) };
    }
    keepNumbers(tree, snap, at);
    const found = new Set(at.values());
    const strangers = [...snap.persons.values()].filter((x) => x.key.startsWith("x:") && !found.has(x.key)).map((x) => ({ id: x.key.slice(2), name: (x.names[0] ?? "").replace(/\//gu, " ").replace(/\s+/gu, " ").trim() }));
    const confirmed = Object.entries(marks).filter(([key, m]) => !m.entered && siteLine(items.get(key)!, m)?.state === "there").length;
    const there = people.filter((p) => at.has(p.id) && !isOn({ marks }, p)).map((p) => p.id).sort(idOrder);
    const titles = [...new Set([...(snap.sources?.values() ?? [])].map((s) => s.title?.replace(/\s+/gu, " ").trim()).filter((t): t is string => !!t))].sort();
    const next: SiteFile = { marks, file: { at: now, ...(day ? { day } : {}) }, ...(Object.keys(tries).length ? { tries } : {}), ...(there.length ? { there } : {}), ...(titles.length ? { sources: titles } : {}) };
    writeSite(tree, next, { op: "site.compare", targets: [], summary: `the site's file${day ? ` of ${day}` : ""} compared: ${confirmed} things there` });
    return { ...(day ? { day } : {}), people: { file: snap.persons.size, found: known, absent: people.length - known, new: people.filter((p) => !at.has(p.id) && isNew(p)).length }, strangers, confirmed, unseen, decided };
  });
}

/** A record in words: a person's name, a couple's names. */
export function ownerSaid(tree: Tree, id: string): string {
  const r = tree.get<Person | Family>(id);
  if (!r) return id;
  if (r.type === "person") return `${displayName(r)} [${id}]`;
  return `${r.partners.map((p) => tree.get<Person>(p)).filter((p): p is Person => !!p).map(displayName).join(" & ") || "?"} [${id}]`;
}
