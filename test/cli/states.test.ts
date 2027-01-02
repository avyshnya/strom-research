// A state of a record is said by a command, never by the punctuation of a note (src/core/outside.ts, refuted.ts): a source
// of nobody in the tree, an argument found wrong. A note that begins as one and is none is refused. source.whole yes: no
// source without its document.

import { test } from "node:test";
import assert from "node:assert/strict";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import { outsideNotes } from "../../src/core/outside.ts";
import { argumentId, refutedArguments } from "../../src/core/refuted.ts";
import type { Hypothesis, Source } from "../../src/core/model.ts";

const opts = { skip: !hasGit };
const open = (w: World) => Tree.open(w.cwd, w.env);
const source = (w: World, id: string) => open(w).get<Source>(id)!;

async function world(): Promise<World> {
  const w = new World();
  await w.withTree();
  await w.ok(["person", "add", "Jan /Lhoták/", "--sex", "M"]);
  await w.ok(["source", "add", "Křest Jana 1850 v Lhotě", "--kind", "baptism"]);
  await w.ok(["source", "add", "Křest jiného Jana 1870", "--kind", "baptism"]);
  await w.ok(["event", "add", "P0001", "BIRT", "--date", "1850", "--cite", "S0001"]);
  return w;
}

test("source outside: compared with somebody of the tree, or a surname nobody has; why in words; never one the tree cites", opts, async () => {
  const w = await world();
  try {
    const why = ["--why", "another father, born twenty years later"];
    const no = async (...more: string[]) => {
      const r = await w.run(["source", "outside", ...more]);
      assert.equal(r.code, 2, r.out);
      return r.err;
    };
    assert.match(await no("S2", ...why), /whom of the tree was it compared with/);
    assert.match(await no("S2", "--compared", "P1", "--why", "another one"), /say what does not agree/);
    assert.match(await no("S2", "--compared", "P9", ...why), /P0009/);
    assert.match(await no("S2", "--nobody", "lhotak", ...why), /the tree has people named lhotak: Jan Lhoták \[P0001\]/);
    assert.match(await no("S1", "--compared", "P1", ...why), /S0001 is cited by P0001/);
    assert.deepEqual(source(w, "S0002").notes, []);
    await w.ok(["source", "outside", "S2", "--compared", "P1", "--nobody", "Novotný", ...why]);
    assert.deepEqual(outsideNotes(source(w, "S0002")).map((n) => n.text), ["Outside the tree: compared with Jan Lhoták (P0001); nobody named «Novotný» in the tree: another father, born twenty years later"]);
    await w.ok(["check"]);
  } finally {
    w.cleanup();
  }
});

test("a note that begins as a state and is none: refused with the command; one in the right form is a note", opts, async () => {
  const w = await world();
  try {
    await w.ok(["hypothesis", "add", "Čí syn je Jan?", "--about", "P1", "--variant", "A: syn Václava", "--variant", "B: z jiné rodiny"]);
    await w.ok(["hypothesis", "argue", "H1", "A", "--for", "S0001 calls Jan a son of Vaclav"]);
    const arg = argumentId({ label: "A" }, "support", "S0001 calls Jan a son of Vaclav");
    for (const [id, text, hint] of [
      ["S2", "Поза деревом, доки не доведено: інший Ян", /strom source outside S0002 --compared/],
      ["S2", "Поза деревом: інший чоловік, не наш, це видно", /strom source outside/],
      ["S2", "Outside the tree", /strom source outside/],
      ["H1", "Спростовано A/support/000000: запис про іншого Яна, не нашого", /strom hypothesis refute H0001/],
      ["H1", `Спростовано ${arg} (без пояснення)`, /strom hypothesis refute/],
    ] as const) {
      const r = await w.run(["note", "add", id, text]);
      assert.equal(r.code, 2, text);
      assert.match(r.err, hint, text);
    }
    assert.equal((await w.run(["source", "edit", "S2", "--note", "Поза деревом"])).code, 2);
    assert.equal((await w.run(["source", "add", "Křest třetího Jana", "--note", "Поза деревом"])).code, 2);
    assert.deepEqual([source(w, "S0002").notes.length, open(w).get<Hypothesis>("H0001")!.notes.length, open(w).list("source").length], [0, 0, 2], "nothing written");
    for (const text of ["Поза деревом: порівняно з Яном Лхотаком (P0001): інший батько, на 20 років молодший", "Поза деревом: прізвища Новотний у дереві нема, село теж інше", "Read again: outside the tree of the parish priest"]) await w.ok(["note", "add", "S2", text]);
    await w.ok(["note", "add", "H1", "Not refuted yet: see S0002"]);
    // the command: the argument named as shown, why in words, once
    assert.match((await w.run(["hypothesis", "refute", "H1", "A/support/000000", "--why", "the entry is of another Jan"])).err, new RegExp(`A/support/000000[\\s\\S]*${arg}`));
    assert.match((await w.run(["hypothesis", "refute", "H1", arg, "--why", "wrong"])).err, /say what is wrong with it/);
    assert.match((await w.ok(["hypothesis", "refute", "H1", `H0001/${arg}`, "--why", "the entry is of another Jan"])).out, /counts for nothing/);
    assert.deepEqual(refutedArguments(open(w).get<Hypothesis>("H0001")!).map((r) => [r.argument, r.why]), [[arg, "the entry is of another Jan"]]);
    assert.match((await w.run(["hypothesis", "refute", "H1", arg, "--why", "the entry is of another Jan"])).err, /refuted already/);
  } finally {
    w.cleanup();
  }
});

test("source.whole yes: no source without where it is and what it says; a memory needs its words only", opts, async () => {
  const w = await world();
  try {
    const text = ["--transcript", "Jan, syn Václava Lhotáka"];
    await w.ok(["config", "set", "source.whole", "yes", "--for-tree"]);
    const no = async (want: RegExp, ...more: string[]) => {
      const r = await w.run(["source", "add", "Křest Anny 1852", "--kind", "baptism", ...more]);
      assert.equal(r.code, 2, r.out);
      assert.match(r.err, want);
    };
    await no(/where the document is .*; what it says/);
    await no(/where the document is/, ...text);
    await no(/where the document is/, "--call-number", "Lhota 7", ...text);
    await no(/its document: what it says/, "--url", "https://archive.example.org/view/57");
    assert.equal(open(w).list("source").length, 2);
    await w.ok(["source", "add", "Křest Anny 1852", "--url", "https://archive.example.org/view/57", ...text]);
    await w.ok(["source", "add", "Křest Marie 1854", "--call-number", "Lhota 7", "--image", "12", ...text]);
    await w.ok(["source", "add", "Co řekla teta", "--kind", "family-memory", "--transcript", "Jan byl tkadlec"]);
    await w.ok(["config", "set", "source.whole", "no", "--for-tree"]);
    await w.ok(["source", "add", "Křest Karla 1856"]);
  } finally {
    w.cleanup();
  }
});
