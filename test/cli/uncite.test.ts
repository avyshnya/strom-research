// `strom uncite`: one citation taken off a fact, a person's name or a family — the source, the value and the other
// citations stay, the status goes as low as what is left carries. An agent never takes off what is the user's.
// Made-up people (Lhoták, Lhota).

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import { confirmName } from "../../src/core/namestatus.ts";
import type { Event, Family, Person, Source } from "../../src/core/model.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { CLAUDECODE: "1" } };
const PERSON = { tty: true };
const open = (w: World) => Tree.open(w.cwd, w.env);
const jan = (w: World) => open(w).get<Person>("P0001")!;
const birth = (w: World): Event => jan(w).events[0]!;
const sources = (list: { source: string }[] | undefined) => (list ?? []).map((c) => c.source);

/** Jan Lhoták (P0001, born: E0001), his family F0001; S0001 his baptism (original, primary), S0002 a copy, S0003 another man's entry. */
async function lhotaci(): Promise<World> {
  const w = new World();
  await w.ready("uncite", async () => {
    await w.withTree("Lhotákovi");
    await w.ok(["person", "add", "Jan /Lhoták/", "--sex", "M"]);
    await w.ok(["event", "add", "P0001", "BIRT", "--date", "1850"]);
    await w.ok(["source", "add", "Křest Jana Lhotáka 1850", "--kind", "baptism", "--information", "primary"]);
    await w.ok(["source", "add", "Opis křtu Jana Lhotáka", "--kind", "baptism", "--form", "derivative", "--information", "primary"]);
    await w.ok(["source", "add", "Křest Jakuba Lhotáka 1850", "--kind", "baptism", "--information", "primary"]);
    await w.ok(["family", "add", "--partner", "P0001"]);
  });
  return w;
}

test("a record of another man off a name: the name, its status, its other citation and the source stay; the reason is in the history; it may be cited again", opts, async () => {
  const w = await lhotaci();
  try {
    await w.ok(["cite", "P0001", "S0001", "--locator", "fol. 1", "--status", "proven"], AGENT);
    await w.ok(["cite", "P0001", "S0003", "--locator", "fol. 2"], AGENT);
    const r = await w.ok(["uncite", "P0001", "S0003", "--reason", "the entry is Jakub's", "--json"], AGENT);
    assert.deepEqual([r.json.citation.source, r.json.was], ["S0003", undefined]);
    const n = jan(w).names[0]!;
    assert.deepEqual([n.given, n.status, sources(n.citations)], ["Jan", "proven", ["S0001"]]);
    assert.equal(open(w).get<Source>("S0003")!.retracted, undefined, "the source stays");
    assert.match(execFileSync("git", ["log", "-1", "--format=%B"], { cwd: w.cwd, encoding: "utf8" }), /P0001 cites no more S0003: the entry is Jakub's/u);
    await w.ok(["cite", "P0001", "S0003", "--locator", "fol. 2"], AGENT);
    // the last one gone: a name nothing says is a lead, with no list of citations left
    await w.ok(["uncite", "P0001", "S0003", "--reason", "the entry is Jakub's"], AGENT);
    await w.ok(["uncite", "P0001", "S0001", "--reason", "misread"], AGENT);
    assert.deepEqual([jan(w).names[0]!.status, jan(w).names[0]!.citations], ["lead", undefined]);
  } finally {
    w.cleanup();
  }
});

test("off a fact: as sure as what is left carries — proven, probable on the copy, a lead on nothing; a dry run writes nothing", opts, async () => {
  const w = await lhotaci();
  try {
    await w.ok(["cite", "E0001", "S0001", "--status", "proven"], AGENT);
    await w.ok(["cite", "E0001", "S0002"], AGENT);
    await w.ok(["uncite", "E0001", "S0001", "--reason", "misread", "--dry-run"], AGENT);
    assert.deepEqual(sources(birth(w).citations), ["S0001", "S0002"]);
    const r = await w.ok(["uncite", "E0001", "S0001", "--reason", "misread"], AGENT);
    assert.match(r.out, /proven → probable/u);
    assert.deepEqual([birth(w).status, sources(birth(w).citations), birth(w).date], ["probable", ["S0002"], "1850"]);
    await w.ok(["uncite", "E0001", "S0002", "--reason", "misread"], AGENT);
    assert.deepEqual([birth(w).status, birth(w).citations, birth(w).uncited], ["lead", [], undefined], "an agent's mistake put right is no removal of the user's");
    await w.ok(["cite", "E0001", "S0002"], AGENT);
  } finally {
    w.cleanup();
  }
});

test("off a family; one of several places of a source by --locator alone", opts, async () => {
  const w = await lhotaci();
  try {
    await w.ok(["cite", "F0001", "S0001", "--locator", "fol. 1"], AGENT);
    await w.ok(["cite", "F0001", "S0001", "--locator", "fol. 9"], AGENT);
    const which = await w.run(["uncite", "F0001", "S0001", "--reason", "misread"], AGENT);
    assert.notEqual(which.code, 0);
    assert.match(which.err, /fol\. 1.*fol\. 9/u);
    assert.notEqual((await w.run(["uncite", "F0001", "S0001", "--locator", "fol. 5", "--reason", "misread"], AGENT)).code, 0);
    await w.ok(["uncite", "F0001", "S0001", "--locator", "fol. 9", "--reason", "misread"], AGENT);
    assert.deepEqual(open(w).get<Family>("F0001")!.citations?.map((c) => c.locator), ["fol. 1"]);
    await w.ok(["uncite", "F0001", "S0001", "--reason", "misread"], AGENT);
    assert.equal(open(w).get<Family>("F0001")!.citations, undefined);
  } finally {
    w.cleanup();
  }
});

test("refused: no reason, a source not cited; to an agent what is the user's — confirmed, their main record, the family tree of the value, a source of the app", opts, async () => {
  const w = await lhotaci();
  try {
    const refused = async (args: string[], said: RegExp) => {
      const before = JSON.stringify(jan(w));
      const r = await w.run(["uncite", ...args], AGENT);
      assert.notEqual(r.code, 0, args.join(" "));
      assert.match(r.err + r.out, said);
      assert.equal(JSON.stringify(jan(w)), before, "nothing written");
    };
    await w.ok(["cite", "E0001", "S0001"], AGENT);
    await w.ok(["cite", "E0001", "S0002"], AGENT);
    await w.ok(["cite", "P0001", "S0001"], AGENT);
    await refused(["E0001", "S0001"], /--reason/u);
    await refused(["E0001", "S0003", "--reason", "x"], /does not cite S0003/u);
    await w.ok(["event", "main", "E0001", "S0001"], PERSON);
    await refused(["E0001", "S0001", "--reason", "x"], /main record/u);
    const set = (change: (t: Tree) => void) => {
      const t = open(w);
      t.personWrites = true;
      t.withTreeLock(() => {
        change(t);
        t.commit("set");
      });
    };
    const edit = (t: Tree, id: string, more: Partial<Source>) => t.put({ ...t.get<Source>(id)!, ...more }, { op: "source.edit", targets: [id], summary: id });
    set((t) => edit(t, "S0002", { app: { read: true } }));
    await refused(["E0001", "S0002", "--reason", "x"], /Strom app/u);
    set((t) => {
      const { app: _a, ...s } = t.get<Source>("S0002")!;
      t.put({ ...s, imported: { key: "k" } }, { op: "source.edit", targets: ["S0002"], summary: "S0002" });
    });
    await refused(["E0001", "S0002", "--reason", "x"], /family tree/u);
    set((t) => confirmName(t, "P0001", true, { day: "2026-01-15" }));
    await refused(["P0001", "S0001", "--reason", "x"], /confirmed/u);
    // the user may, and what they took off no agent cites there again on its own
    await w.ok(["uncite", "E0001", "S0001", "--reason", "not him"], PERSON);
    assert.deepEqual(birth(w).uncited?.map((u) => [u.source, u.by]), [["S0001", "user"]]);
    assert.notEqual((await w.run(["cite", "E0001", "S0001"], AGENT)).code, 0);
  } finally {
    w.cleanup();
  }
});
