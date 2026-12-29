// `strom source duplicate`: a record of a document entered a second time is merged into the older one, which stays; an
// agent takes off only what an agent entered, only the same entry of the same book, losing nothing; --undo puts it back.
// Made-up people (Lhoták, Lhota).

import { test } from "node:test";
import assert from "node:assert/strict";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import { create } from "../../src/core/records.ts";
import type { Conflict, Person, Source, Task } from "../../src/core/model.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { CLAUDECODE: "1" } };
const PERSON = { tty: true };
const open = (w: World) => Tree.open(w.cwd, w.env);
const source = (w: World, id: string) => open(w).get<Source>(id)!;
const birth = (w: World) => open(w).get<Person>("P0001")!.events[0]!;
const cited = (w: World) => [birth(w).status, birth(w).citations.map((c) => c.source)];
const URL = "https://archive.example/scan/12.jpg";
const ENTRY = ["--kind", "baptism", "--information", "primary", "--url", URL, "--date", "1850"];
const WHY = ["--reason", "the same row of the same page"];

/** Jan Lhoták (P0001, born: E0001); S0001 his baptism, S0002 the same entry again, both an agent's. */
async function twice(): Promise<World> {
  const w = new World();
  await w.ready("source-duplicate", async () => {
    await w.withTree("Lhotákovi");
    await w.ok(["person", "add", "Jan /Lhoták/", "--sex", "M"]);
    await w.ok(["event", "add", "P0001", "BIRT", "--date", "1850"]);
    await w.ok(["source", "add", "Křest Jana Lhotáka", ...ENTRY, "--image", "12", "--locator", "no. 4", "--transcript", "4. Jan"], AGENT);
    await w.ok(["source", "add", "Křest: Lhoták Jan", ...ENTRY, "--image", "12", "--locator", "No 4", "--transcript", "4. Joannes", "--note", "written twice"], AGENT);
  });
  return w;
}

/** Refused, saying why, with nothing written. */
async function refused(w: World, args: string[], why: RegExp, who: object = AGENT): Promise<void> {
  const before = JSON.stringify([source(w, "S0001"), source(w, "S0002"), birth(w)]);
  const r = await w.run(["source", "duplicate", ...args], who);
  assert.notEqual(r.code, 0, args.join(" "));
  assert.match(r.err + r.out, why);
  assert.equal(JSON.stringify([source(w, "S0001"), source(w, "S0002"), birth(w)]), before, "nothing written");
}

test("the newer goes into the older: retracted, off the fact that cites the older too, its words kept; undone, all is as it was", opts, async () => {
  const w = await twice();
  try {
    await w.ok(["cite", "E0001", "S0001", "--status", "proven"], AGENT);
    await w.ok(["cite", "E0001", "S0002", "--locator", "row 4"], AGENT);
    const was = birth(w).citations;
    const s = source(w, "S0002");
    await w.ok(["source", "duplicate", "S0002", "--of", "S0001", ...WHY, "--dry-run"], AGENT);
    assert.deepEqual(source(w, "S0002"), s, "a dry run writes nothing");
    const r = await w.ok(["source", "duplicate", "S0002", "--of", "S0001", ...WHY], AGENT);
    assert.match(r.out, /4\. Joannes[^]*4\. Jan/u, "both transcripts are said when they differ");
    const gone = source(w, "S0002");
    assert.deepEqual([gone.mergedInto, gone.retracted?.reason, gone.deleted?.by, gone.notes.length], ["S0001", "merged into S0001: the same row of the same page", "agent", s.notes.length]);
    assert.equal(source(w, "S0001").retracted, undefined);
    assert.deepEqual(cited(w), ["proven", ["S0001"]]);
    assert.match((await w.run(["cite", "E0001", "S0002"], AGENT)).err, /S0001/u, "citing it again names the one that stays");
    assert.match((await w.run(["source", "show", "S0002"], AGENT)).err, /merged into S0001/u);
    assert.match((await w.ok(["source", "list", "--retracted"], AGENT)).out, /merged into S0001[^]*S0002 --undo/u);
    await w.ok(["verify"], AGENT);
    await refused(w, ["S0002", "--of", "S0001", ...WHY], /retracted already/u);
    await w.ok(["source", "duplicate", "S0002", "--undo"], AGENT);
    const { updated: _a, ...back } = source(w, "S0002");
    const { updated: _b, ...then } = s;
    assert.deepEqual(back, then);
    assert.deepEqual([birth(w).status, birth(w).citations], ["proven", was]);
    await refused(w, ["S0002", "--undo"], /not taken off as a duplicate/u);
  } finally {
    w.cleanup();
  }
});

test("a task of it alone is given up and comes back; what names it in words is said", opts, async () => {
  const w = await twice();
  try {
    await w.ok(["task", "add", "Read it again", "--level", "link", "--where", "S0002", "--why", "x", "--done-when", "read", "--anyway"], AGENT);
    await w.ok(["note", "add", "P0001", "see S0002"], AGENT);
    const r = await w.ok(["source", "duplicate", "S0002", "--of", "S0001", ...WHY, "--json"], AGENT);
    assert.deepEqual([r.json.tasks, r.json.named], [[{ id: "T0001", becomes: "dropped" }], ["P0001"]]);
    await w.ok(["source", "duplicate", "S0002", "--undo"], AGENT);
    assert.equal(open(w).get<Task>("T0001")!.state, "open");
  } finally {
    w.cleanup();
  }
});

test("refused: another entry, book, kind, image or date; no entry number; the older one; what only it says; a fact that cites it alone", opts, async () => {
  const w = await twice();
  try {
    const set = (id: string, ...change: string[]) => w.ok(["source", "edit", id, ...change, "--reason", "x"], AGENT);
    const pair = ["S0002", "--of", "S0001", ...WHY];
    await refused(w, ["S0002", "--of", "S0001"], /--reason/u);
    await refused(w, ["S0002", ...WHY], /--of/u);
    await refused(w, ["S0002", "--of", "S0002", ...WHY], /the same record/u);
    await refused(w, ["S0001", "--of", "S0002", ...WHY], /older/u);
    await set("S0002", "--locator", "no. 5");
    await refused(w, pair, /different entries/u);
    await set("S0002", "--locator", "no. 4", "--image", "13");
    await refused(w, pair, /image differs/u);
    await set("S0002", "--image", "12", "--date", "1851");
    await refused(w, pair, /date differs/u);
    await set("S0002", "--date", "1850", "--kind", "burial");
    await refused(w, pair, /burial/u);
    await set("S0002", "--kind", "baptism", "--url", "https://archive.example/scan/99.jpg");
    await refused(w, pair, /same book/u);
    await set("S0002", "--url", URL, "--author", "the parish priest");
    await refused(w, pair, /does not have its author/u);
    await set("S0001", "--author", "the parish priest");
    await w.ok(["cite", "E0001", "S0002"], AGENT);
    await refused(w, pair, /E0001 cites it and not S0001/u);
    await w.ok(["cite", "E0001", "S0001"], AGENT);
    await w.ok(["source", "duplicate", ...pair], AGENT);
    // a record that names no entry is not known to be the same one
    await w.ok(["source", "add", "Křest", ...ENTRY, "--image", "12"], AGENT);
    await refused(w, ["S0003", "--of", "S0001", ...WHY], /S0003 does not say which entry/u);
  } finally {
    w.cleanup();
  }
});

test("to an agent refused what is the user's: entered by them, their main record, of the Strom app, under a conflict; what they took off stays off", opts, async () => {
  const w = await twice();
  try {
    const pair = ["S0002", "--of", "S0001", ...WHY];
    const set = (change: (t: Tree) => void) => {
      const t = open(w);
      t.personWrites = true;
      t.withTreeLock(() => {
        change(t);
        t.commit("set");
      });
    };
    const edit = (t: Tree, s: Source) => t.put(s, { op: "source.edit", targets: [s.id], summary: s.id });
    const plain = source(w, "S0002");
    set((t) => edit(t, { ...plain, app: { read: true } }));
    await refused(w, pair, /Strom app/u);
    set((t) => edit(t, plain));
    await w.ok(["cite", "E0001", "S0001"], AGENT);
    await w.ok(["cite", "E0001", "S0002"], AGENT);
    await w.ok(["event", "main", "E0001", "S0002"], PERSON);
    await refused(w, pair, /confirmed or chose it on E0001/u);
    await w.ok(["event", "main", "E0001", "S0001"], PERSON);
    let x = "";
    set((t) => {
      x = create<Conflict>(t, "conflict", { title: "Narození", fact: "BIRT", subject: ["P0001"], claims: [{ source: "S0002", value: "1850" }, { value: "1851" }], state: "open", notes: [] } as never, (id) => `${id} added`).id;
    });
    await refused(w, pair, new RegExp(`${x} stands on it`, "u"));
    // entered by the user: theirs to take off, and to put back
    await w.ok(["source", "add", "Křest Jana, opět", ...ENTRY, "--image", "12", "--locator", "no. 4"], PERSON);
    await refused(w, ["S0003", "--of", "S0001", ...WHY], /not entered by an agent/u);
    await w.ok(["source", "duplicate", "S0003", "--of", "S0001", ...WHY], PERSON);
    await refused(w, ["S0003", "--undo"], /only they put it back/u);
    await w.ok(["source", "duplicate", "S0003", "--undo"], PERSON);
    assert.equal(source(w, "S0003").retracted, undefined);
  } finally {
    w.cleanup();
  }
});

test("source retract: while the person is asked the others write; their yes holds only for what they saw", opts, async () => {
  const w = await twice();
  try {
    /** A yes given after somebody else ran `meanwhile` (the window's answer is read when it is asked, after a first look at whether there is one). */
    const yesAfter = (meanwhile: () => void) => {
      let looks = 0;
      return {
        env: { STROM_LOCK_WAIT_MS: "0" },
        get dialog() {
          if (looks++ === 1) meanwhile();
          return true;
        },
      };
    };
    const other = (change: (t: Tree) => void) => () => {
      const t = Tree.open(w.cwd, { ...w.env, STROM_LOCK_WAIT_MS: "0" });
      t.withTreeLock(() => {
        change(t);
        t.commit("meanwhile");
      });
    };
    const cite = other((t) => {
      const p = t.get<Person>("P0001")!;
      t.put({ ...p, events: p.events.map((e) => ({ ...e, citations: [{ source: "S0002" }] })) } as Person, { op: "event.cite", targets: ["P0001", "E0001"], summary: "E0001 cites S0002" });
    });
    const changed = await w.run(["source", "retract", "S0002"], yesAfter(cite));
    assert.notEqual(changed.code, 0);
    assert.match(changed.err, /changed while you were asked/u);
    assert.deepEqual([source(w, "S0002").retracted, birth(w).citations.length], [undefined, 1], "what the other wrote stays, nothing deleted");
    await w.ok(["source", "retract", "S0002"], yesAfter(other((t) => t.put({ ...t.get<Source>("S0001")!, author: "the parish priest" }, { op: "source.edit", targets: ["S0001"], summary: "S0001" }))));
    assert.deepEqual([source(w, "S0002").retracted?.reason, source(w, "S0001").author], ["deleted", "the parish priest"]);
  } finally {
    w.cleanup();
  }
});
