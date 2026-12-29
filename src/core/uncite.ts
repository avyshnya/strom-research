// One citation taken off a fact, the name of a person's identity or a family (`strom uncite`): the source, the value and
// every other citation stay; a status the citations left no longer carry is lowered, as when a source is deleted
// (sourceretract.ts carriedStatus). For a record cited where it does not belong. An agent takes off only what the
// research cited: never what the user confirmed against the scan, chose as the main record or brought in themselves
// (their family tree, a source of the Strom app). One operation of the history, with its reason.

import { findEventOwner, notRetracted, replaceEvent } from "./actions.ts";
import { removedByUser } from "./citeorder.ts";
import { UsageError } from "./errors.ts";
import type { Citation, Event, Family, Name, Person, Source, UncitedEntry, ValueOrigin } from "./model.ts";
import { withNameStatus } from "./namestatus.ts";
import { gedcomName, primaryName } from "./people.ts";
import { carriedStatus } from "./sourceretract.ts";
import { now, type Tree } from "./tree.ts";

export interface Uncited {
  record: Person | Family;
  event?: Event;
  /** The citation taken off, as it was: strom cite puts it back. */
  citation: Citation;
  /** The status before, when it was lowered. */
  was?: string;
}

const place = (l: string | undefined) => (l ?? "").normalize("NFC").trim();

/** The one citation meant: of the source, at the place asked for; several and none asked for: refused. */
function pick(list: readonly Citation[] | undefined, what: string, source: string, locator: string | undefined): Citation {
  const all = list ?? [];
  const of = all.filter((c) => c.source === source);
  const said = of.map((c) => `"${c.locator ?? ""}"`).join(", ");
  if (!of.length)
    throw new UsageError(`${what} does not cite ${source}`, { hint: all.length ? `its citations: ${all.map((c) => `${c.source}${c.locator ? ` (${c.locator})` : ""}`).join(", ")}` : "it cites nothing", code: "uncite.notCited", params: { what, source } });
  const picked = locator === undefined ? of : of.filter((c) => place(c.locator) === place(locator));
  if (!picked.length) throw new UsageError(`${what} does not cite ${source} at "${locator}"`, { hint: `its places in ${source}: ${said}`, code: "uncite.notCited", params: { what, source } });
  if (picked.length > 1) throw new UsageError(`${what} cites ${source} at ${picked.length} places: which one?`, { hint: `--locator "<where>" — ${said}`, code: "uncite.which", params: { what, source } });
  return picked[0]!;
}

/** What is the user's is taken off by nobody but them. */
function refuseUsers(tree: Tree, what: string, c: Citation, of: { confirmed?: unknown; origin?: ValueOrigin<string> | undefined }): void {
  if (tree.personWrites) return;
  const s = tree.get<Source>(c.source);
  const why = of.confirmed
    ? "the user confirmed it against the scan"
    : c.main
      ? "the user chose it as the main record"
      : s?.imported || of.origin?.source === c.source
        ? "it is the family tree the value came from"
        : s?.app
          ? "the source is the user's own, from the Strom app"
          : undefined;
  if (why) throw new UsageError(`${c.source} is not taken off ${what} by an agent: ${why}`, { hint: "tell the user what is wrong with it", code: "uncite.person", params: { what, source: c.source } });
}

/** Take one citation off a fact (E…), the name of a person's identity (P…) or a family (F…). */
export function uncite(tree: Tree, id: string, source: string, reason: string | undefined, locator?: string): Uncited {
  const why = reason?.trim();
  if (!why) throw new UsageError("taking a citation off needs --reason", { hint: "why the record does not belong there", code: "retract.needs-reason" });
  const line = (what: string, before: string | undefined, after: string | undefined) => `${what} cites no more ${source}${after !== before ? ` — ${after}` : ""}: ${why}`;
  return tree.withTreeLock(() => {
    if (id.startsWith("E")) {
      notRetracted(tree, id, "edit");
      const { event: before } = findEventOwner(tree, id);
      const gone = pick(before.citations, before.id, source, locator);
      refuseUsers(tree, before.id, gone, before);
      const event = replaceEvent(
        tree,
        id,
        (e) => {
          const citations = e.citations.filter((c) => !(c.source === gone.source && c.locator === gone.locator));
          // the user's own removal is kept on the fact, so that no agent cites it there again (spec 095 K3)
          const mark: UncitedEntry[] = tree.personWrites && !removedByUser(e, source, gone.locator) ? [{ source, ...(gone.locator ? { locator: gone.locator } : {}), at: now(), by: "user" }] : [];
          return { ...e, citations, status: carriedStatus(tree, e.status, citations), ...(mark.length ? { uncited: [...(e.uncited ?? []), ...mark] } : {}) };
        },
        { op: "event.cite", summary: (e) => line(e.id, before.status, e.status), reason: why },
      );
      return { record: findEventOwner(tree, id).owner, event, citation: gone, ...(event.status !== before.status ? { was: before.status } : {}) };
    }
    const rec = tree.get<Person | Family>(id);
    if (!rec || (rec.type !== "person" && rec.type !== "family")) throw new UsageError(`no person or family ${id}`, { code: "record.none", params: { kind: "person or family", id } });
    if (rec.retracted || rec.mergedInto) throw new UsageError(`${id} is ${rec.mergedInto ? `merged into ${rec.mergedInto}` : "retracted"}`, { code: "record.retracted" });
    if (rec.type === "family") {
      const gone = pick(rec.citations, id, source, locator);
      refuseUsers(tree, id, gone, {});
      const { citations, ...rest } = rec;
      const left = (citations ?? []).filter((c) => c !== gone);
      const record: Family = { ...rest, ...(left.length ? { citations: left } : {}), updated: now() };
      tree.put(record, { op: "family.cite", targets: [id], summary: line(id, undefined, undefined), reason: why });
      return { record, citation: gone };
    }
    const name = primaryName(rec);
    const gone = pick(name.citations, `the name of ${id} (${gedcomName(name)})`, source, locator);
    refuseUsers(tree, `the name of ${id}`, gone, name);
    const { citations, ...bare } = name;
    const left = (citations ?? []).filter((c) => c !== gone);
    const rest: Name = { ...bare, ...(left.length ? { citations: left } : {}) };
    // (as sourceretract.ts: a name brought in by an import, or the user's own, keeps its status)
    const next = name.status && !name.origin && !name.confirmed ? withNameStatus(rest, carriedStatus(tree, name.status, left)) : rest;
    const record: Person = { ...rec, names: rec.names.map((n) => (n === name ? next : n)), updated: now() };
    tree.put(record, { op: "person.cite", targets: [id], summary: line(id, name.status, next.status), reason: why });
    return { record, citation: gone, ...(next.status !== name.status && name.status ? { was: name.status } : {}) };
  });
}
