// An option that keeps one value, given two: the last was kept and the first lost without a word (two --note of one
// strom source add). A command that writes refuses it and says the line with both in one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { World, hasGit } from "../helpers.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { AI_AGENT: "1" } };

test("two --note of one record: refused, both said in one, nothing written", opts, async () => {
  const w = new World();
  await w.withTree();
  const r = await w.run(["source", "add", "Baptism 1850", "--kind", "baptism", "--note", "margin torn", "--note=second hand"], AGENT);
  assert.equal(r.code, 2);
  assert.match(r.err, /--note given twice: it keeps one value, the others would be lost/);
  assert.match(r.err, /all of it in one: --note "margin torn; second hand"/);
  assert.equal((await w.ok(["source", "list", "--json"])).json.sources.length, 0);
  // both in one, as it was said
  await w.ok(["source", "add", "Baptism 1850", "--kind", "baptism", "--note", "margin torn; second hand"], AGENT);
  const s = await w.ok(["source", "show", "S0001", "--json"]);
  assert.match(JSON.stringify(s.json), /margin torn; second hand/);
});

test("another option of one value, and in a batch: refused too, no line of the batch written", opts, async () => {
  const w = new World();
  await w.withTree();
  const d = await w.run(["source", "add", "Baptism 1850", "--kind", "baptism", "--date", "1850", "--date", "1851", "--date", "1852"], AGENT);
  assert.equal(d.code, 2);
  assert.match(d.err, /--date given 3 times/);
  assert.match(d.err, /strom source add with one --date/);
  // two sources of one fact: the first was lost, and the fact rested on the second alone
  await w.ok(["person", "add", "Jan /Novak/", "--sex", "M"]);
  const c = await w.run(["event", "add", "P1", "RESI", "--place", "Lhota", "--cite", "S1", "--cite", "S2"], AGENT);
  assert.equal(c.code, 2);
  assert.match(c.err, /--cite given twice/);
  assert.match(c.err, /one --cite S1, then each other source: strom cite <E…\|P…> S2/);
  const b = await w.run(["batch", 'source add "First" --kind baptism', 'source add "Second" --kind baptism --note a --note b'], AGENT);
  assert.notEqual(b.code, 0);
  assert.match(b.err, /--note given twice/);
  assert.equal((await w.ok(["source", "list", "--json"])).json.sources.length, 0);
});

test("the same value twice, a repeatable option, a command that only reads: as before", opts, async () => {
  const w = new World();
  await w.withTree();
  await w.ok(["source", "add", "Baptism 1850", "--kind", "baptism", "--note", "one", "--note", "one"], AGENT);
  await w.ok(["source", "add", "Baptism 1851", "--kind", "baptism"], AGENT);
  const q = await w.ok(["search", "add", "Baptisms", "--method", "index", "--result", "found", "--found", "S0001", "--found", "S0002", "--json"], AGENT);
  assert.equal(q.json.search.findings.length, 2);
  await w.ok(["source", "list", "--kind", "burial", "--kind", "baptism"]);
});
