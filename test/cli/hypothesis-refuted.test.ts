// An argument of a hypothesis found wrong (src/core/refuted.ts): a note "Refuted A/support/1a2b3c: why" takes its force.
// strom hypothesis show prints it apart, with why; what was argued stays written as it was. A support so refuted gives
// an agent's decision no cited record and no source to the tree; an objection so refuted still leaves a big branch to
// the user. The Strom app's file: no source of it, the argument marked below what still speaks against the variant.

import { test } from "node:test";
import assert from "node:assert/strict";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import { argumentId, refutedArguments, standing } from "../../src/core/refuted.ts";
import { citedInSupport } from "../../src/core/hypolinks.ts";
import { exportGedcom } from "../../src/gedcom/export.ts";
import { hasGedErrors, validateGedcom } from "../../src/gedcom/validate.ts";
import type { Hypothesis } from "../../src/core/model.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { AI_AGENT: "1" } };

const RIGHT = "S0002 names Jan at No. 3";
const WRONG = "S0001 calls Jan a son of Vaclav";
const OBJECTION = "S0002 gives Jan another age";
const V = { label: "A", claim: "a son of Vaclav", support: [WRONG, RIGHT], against: [OBJECTION] };
const id = (side: "support" | "against", text: string) => argumentId(V, side, text);
const h = (...notes: string[]) =>
  ({ variants: [V, { label: "B", claim: "of another family", support: [WRONG], against: [] }], notes: notes.map((text) => ({ text })) }) as unknown as Hypothesis;
const refuted = (...notes: string[]) => refutedArguments(h(...notes)).map((r) => `${r.argument}: ${r.why}`);

test("a note refutes the argument it begins with, and no other", () => {
  const [wrong, objection] = [id("support", WRONG), id("against", OBJECTION)];
  assert.match(wrong, /^A\/support\/[0-9a-f]{6}$/u);
  const why = "the entry is of another Jan, born 1832";
  assert.deepEqual(refuted(`Refuted ${wrong}: ${why}`), [`${wrong}: ${why}`]);
  assert.deepEqual(refuted(`Спростовано ${wrong}: ${why}`), [`${wrong}: ${why}`]);
  assert.deepEqual(refuted(`Refuted H0001/${wrong}: ${why}`), [`${wrong}: ${why}`]);
  // when and by what it was checked, before the colon — a colon inside the brackets is not the note's
  assert.deepEqual(refuted(`Refuted ${wrong} (12 May 2026, read again: image 40 (left)): ${why}`), [`${wrong}: ${why}`]);
  assert.deepEqual(refuted(`Refuted also ${wrong} and ${objection}: ${why}`), [`${wrong}: ${why}`, `${objection}: ${why}`]);
  // a long note kept in parts
  assert.deepEqual(refuted("something else", `(1/2) Refuted ${wrong}: ${why}`, "(2/2) and died a child"), [`${wrong}: ${why} and died a child`]);
  // an argument named after the colon is only spoken of
  assert.deepEqual(refuted(`Refuted ${wrong}: ${why}; ${objection} holds`), [`${wrong}: ${why}; ${objection} holds`]);
});

test("no refutation: no reason, another argument, not at the note's start", () => {
  const wrong = id("support", WRONG);
  const why = "the entry is of another Jan, born 1832";
  assert.deepEqual(refuted(`Refuted ${wrong}`), []);
  assert.deepEqual(refuted(`Refuted ${wrong}: wrong`), []);
  assert.deepEqual(refuted(`Refuted A/support/000000: ${why}`), []);
  assert.deepEqual(refuted(`Not yet refuted ${wrong}: ${why}`), []);
  // the same words argued for another variant hold there
  const x = h(`Refuted ${wrong}: ${why}`);
  assert.deepEqual(standing(x, x.variants[0]!, "support"), [RIGHT]);
  assert.deepEqual(standing(x, x.variants[1]!, "support"), [WRONG]);
  assert.deepEqual(standing(x, x.variants[0]!, "against"), [OBJECTION]);
});

test("strom hypothesis show: apart and with why; the record of what was argued untouched; the note taken back, it holds again", opts, async () => {
  const w = new World();
  try {
    await w.withTree();
    await w.ok(["person", "add", "Jan /Lhoták/", "--sex", "M"]);
    await w.ok(["source", "add", "Křest Jana 1850 v Lhotě", "--kind", "baptism"]);
    await w.ok(["source", "add", "Sčítání lidu 1857, Lhota č. 3", "--kind", "census"]);
    await w.ok(["hypothesis", "add", "Čí syn je Jan?", "--about", "P1", "--variant", "A: syn Václava", "--variant", "B: z jiné rodiny"]);
    await w.ok(["hypothesis", "argue", "H1", "A", "--for", WRONG]);
    await w.ok(["hypothesis", "argue", "H1", "A", "--against", OBJECTION]);
    const wrong = id("support", WRONG);
    const objection = id("against", OBJECTION);
    const before = await w.ok(["hypothesis", "show", "H1"]);
    assert.ok(before.out.includes(`  + ${WRONG}  [${wrong}]`), before.out);
    assert.ok(before.out.includes(`  − ${OBJECTION}  [${objection}]`), before.out);
    assert.doesNotMatch(before.out, /refuted/u);
    const variants = (await w.ok(["hypothesis", "show", "H1", "--json"])).json.hypothesis.variants;

    await w.ok(["note", "add", "H1", `Refuted ${wrong}: the entry is of another Jan, born 1832`]);
    const shown = await w.ok(["hypothesis", "show", "H1"]);
    assert.ok(!shown.out.includes(`  + ${WRONG}  [${wrong}]\n  −`), shown.out);
    assert.ok(shown.out.includes(`refuted — these count for nothing (1):\n  ✗ + ${WRONG}  [${wrong}]\n      why: the entry is of another Jan, born 1832`), shown.out);
    assert.ok(shown.out.indexOf(`− ${OBJECTION}`) < shown.out.indexOf("refuted —"), shown.out);
    const json = (await w.ok(["hypothesis", "show", "H1", "--json"])).json;
    assert.deepEqual(json.hypothesis.variants, variants, "what was argued stays written");
    assert.deepEqual(json.refuted.map((r: { argument: string }) => r.argument), [wrong]);

    // its source supports nothing: an agent has no cited record to decide on
    const read = () => {
      const tree = Tree.open(w.cwd, w.env);
      const x = tree.get<Hypothesis>("H0001")!;
      return { tree, x, cited: citedInSupport(tree, x, x.variants[0]!) };
    };
    assert.deepEqual(read().cited, []);
    const no = await w.run(["hypothesis", "decide", "H1", "--variant", "A", "--decision", "křest"], AGENT);
    assert.notEqual(no.code, 0);
    assert.match(no.err, /no support of it cites a source/u);

    // the app's file: not its source any more, the argument below the objection that holds, marked
    const file = () => exportGedcom(read().tree, { for: "strom", research: true, hypothesisLinks: true, hypothesisDecider: true, hypothesisPick: { agent: true } } as never).text ?? "";
    const marked = file();
    assert.doesNotMatch(marked, /\n3 SOUR @S0*1@/u, marked);
    assert.match(marked, new RegExp(`\\n3 _AGAINST ${OBJECTION}\\n4 SOUR @S\\d+@\\n3 _AGAINST ✗ Refuted \\(\\+\\): «${WRONG}» — the entry is of another Jan, born 1832`, "u"), marked);
    assert.equal(hasGedErrors(validateGedcom(marked)), false, JSON.stringify(validateGedcom(marked)));

    await w.ok(["note", "retract", "H1", "1", "--reason", "it is our Jan after all"]);
    assert.deepEqual(read().cited, ["S0001"]);
    assert.equal((await w.ok(["hypothesis", "show", "H1"])).out, before.out);
    assert.match(file(), /\n3 SOUR @S0*1@/u);
  } finally {
    w.cleanup();
  }
});
