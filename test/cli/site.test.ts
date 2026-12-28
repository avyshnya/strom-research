// strom site (core/site.ts): what of the research is on the family tree's web site. The site has no way in for a program:
// what the research finds is entered there by hand, so each fact, name and family has a mark with the value and sources
// it had then — a change since shows by itself — and a file the site exports outweighs what somebody said.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import type { Family, Person } from "../../src/core/model.ts";
import { siteLines, type SiteLine } from "../../src/core/site.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { CLAUDECODE: "1" } };

interface Jan { name?: string; born?: string; more?: string[] }
/** The site's file: Jan, Anna, their son Ivan — each known by the _UID the site gave them. */
const file = (day: string, jan: Jan = {}, records: string[] = [], family: string[] = []) =>
  [
    "0 HEAD", "1 SOUR MYHERITAGE", "2 NAME MyHeritage Family Tree Builder", "1 CHAR UTF-8", `1 DATE ${day}`,
    "0 @I1@ INDI", `1 NAME ${jan.name ?? "Jan /Lhoták/"}`, "1 SEX M", "1 BIRT", `2 DATE ${jan.born ?? "12 MAR 1841"}`, "2 PLAC Lhota", ...(jan.more ?? []), "1 _UID 5F3B2C1A9D8E7F60A1B2C3D4E5F607181A2B", "1 FAMS @F1@",
    "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", "1 _UID 0A1B2C3D4E5F60718293A4B5C6D7E8F9C0DE", "1 FAMS @F1@",
    "0 @I3@ INDI", "1 NAME Ivan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 1868", "1 _UID 9E8D7C6B5A4938271605F4E3D2C1B0A9FFFF", "1 FAMC @F1@",
    "0 @F1@ FAM", "1 HUSB @I1@", "1 WIFE @I2@", "1 CHIL @I3@", ...family, "1 MARR",
    ...records, "0 TRLR", "",
  ].join("\n");

const write = (w: World, name: string, text: string | Buffer) => {
  const f = path.join(w.dir, name);
  fs.writeFileSync(f, text);
  return f;
};
const open = (w: World) => Tree.open(w.cwd, w.env);
const left = (w: World): SiteLine[] => siteLines(open(w)).filter((l) => l.state !== "there");
const states = (w: World) => left(w).map((l) => `${l.owner} ${l.kind} ${l.state}`).sort();
const compare = (w: World, name: string, text: string | Buffer, ...more: string[]) => w.ok(["site", "compare", write(w, name, text), ...more, "--lang", "en"]);

async function world(): Promise<{ w: World; jan: string }> {
  const w = new World();
  await w.withTree("Lhotákovi");
  await w.ok(["intake", write(w, "first.ged", file("1 JAN 2026")), "--lang", "en"], AGENT);
  const jan = open(w).list<Person>("person").find((p) => p.names[0]!.given === "Jan")!.id;
  return { w, jan };
}
const addFact = async (w: World, p: string, ...more: string[]): Promise<string> => (await w.ok(["event", "add", p, ...more, "--json"])).json.event.id;

test("the site's own file: everything of it is there; what the research finds, changes or takes back since is on the list by itself", opts, async () => {
  const { w, jan } = await world();
  try {
    assert.match((await w.ok(["site", "status"])).out, /no file of the site read yet/);
    const head = fs.readdirSync(path.join(w.cwd, "data", "ops"));
    await compare(w, "dry.ged", file("2 JAN 2026"), "--dry-run");
    assert.ok(!fs.existsSync(path.join(w.cwd, "quality", "site.json")), "a dry run writes nothing");
    assert.deepEqual(fs.readdirSync(path.join(w.cwd, "data", "ops")), head);
    const r = await compare(w, "a.ged", file("2 JAN 2026"));
    assert.match(r.out, /3 people, 3 of them the research's; 0 people/);
    assert.deepEqual(states(w), [], "a marriage of nothing is no thing of its own");
    assert.match((await w.ok(["person", "show", jan])).out, /web site: everything is there/);
    // found since
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--date", "1870");
    assert.deepEqual(states(w), [`${jan} OCCU new`]);
    assert.match((await w.ok(["person", "show", jan])).out, new RegExp(`web site: 1 of \\d+ not there as here — strom site list ${jan}`));
    await w.ok(["site", "entered", post]);
    assert.deepEqual(states(w), []);
    assert.deepEqual((await w.ok(["site", "entered", post, "--json"])).json.same, [post], "said twice: nothing changes");
    // changed since, with what the site has
    await w.ok(["event", "edit", post, "--value", "master weaver", "--reason", "the guild's book"]);
    assert.deepEqual(left(w).map((l) => [l.state, l.there]), [["changed", "1870 · weaver"]]);
    await w.ok(["site", "entered", post]);
    // a source found since: the one to add is named
    const s = (await w.ok(["source", "add", "Guild book of Lhota 1870", "--kind", "other", "--json"])).json.source.id;
    await w.ok(["cite", post, s]);
    assert.deepEqual(left(w).map((l) => [l.key, l.state, l.add]), [[post, "sources", [s]]]);
    await w.ok(["site", "entered", post]);
    // taken back here: still there, until it is taken off
    await w.ok(["event", "retract", post, "--reason", "another Jan"]);
    assert.deepEqual(left(w).map((l) => [l.key, l.state]), [[post, "gone"]]);
    assert.match((await w.ok(["site", "entered", post])).out, /taken off the site/);
    assert.deepEqual(states(w), []);
    // never there and taken back: nothing to say of it
    const other = await addFact(w, jan, "OCCU", "--value", "smith");
    await w.ok(["event", "retract", other, "--reason", "another Jan"]);
    assert.deepEqual(states(w), []);
    assert.equal((await w.run(["site", "entered", other])).code, 2);
    await w.ok(["check"]);
  } finally {
    w.cleanup();
  }
});

test("a file of a later day outweighs what was said to be entered; one of the same day only says so, unless --fresh; an older file is refused", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--date", "1870");
    await w.ok(["site", "entered", post]);
    const day = (add: number) => {
      const d = new Date(Date.now() + add * 86_400_000);
      return `${d.getDate()} ${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][d.getMonth()]} ${d.getFullYear()}`;
    };
    assert.match((await compare(w, "b.ged", file(day(0)))).out, /1 said to be entered are not in it \(a file of the same day/);
    assert.deepEqual(states(w), [], "the word stands");
    assert.match((await compare(w, "c.ged", file(day(0)), "--fresh")).out, /are not there — to be entered again/);
    assert.deepEqual(states(w), [`${jan} OCCU new`]);
    await w.ok(["site", "entered", post]);
    assert.match((await compare(w, "d.ged", file(day(1)))).out, /to be entered again/);
    // entered at last, in the site's own words around it: there
    await compare(w, "e.ged", file(day(2), { more: ["1 OCCU Weaver", "2 DATE 1870", "2 PLAC Lhota, Bohemia"] }));
    assert.deepEqual(states(w), []);
    // the site says another date: what is there is said, never taken for the research's
    await compare(w, "f.ged", file(day(3), { born: "1842", more: ["1 OCCU weaver", "2 DATE 1870"] }));
    assert.deepEqual(left(w).map((l) => [l.kind, l.state, l.there]), [["BIRT", "changed", "1842 · Lhota"]]);
    const old = await w.run(["site", "compare", write(w, "old.ged", file("2 JAN 2026"))]);
    assert.equal(old.code, 2);
    assert.match(old.err, /a newer one .* was read already/);
  } finally {
    w.cleanup();
  }
});

test("a person entered there by hand has no ID the research knows: found by their name, birth and family; the family says who is not there yet", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const fam = open(w).list<Family>("family")[0]!.id;
    const marie = (await w.ok(["person", "add", "Marie /Lhotáková/", "--sex", "F", "--json"])).json.person.id;
    await w.ok(["event", "add", marie, "BIRT", "--date", "1870"]);
    await w.ok(["family", "child", fam, marie]);
    assert.deepEqual(states(w), [`${fam} FAMILY changed`, `${marie} BIRT new`, `${marie} NAME new`]);
    const hers = ["0 @I9@ INDI", "1 NAME Marie /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1870", "1 _UID 1234567800000000000000000000ABCD9999", "1 FAMC @F1@"];
    const r = await compare(w, "b.ged", file("3 JAN 2026", {}, hers, ["1 CHIL @I9@"]));
    assert.match(r.out, /4 people, 4 of them the research's/);
    assert.deepEqual(states(w), []);
    // a whole person by their number: names and facts, never their marriage unsaid
    await w.ok(["event", "add", jan, "DEAT", "--date", "1901"]);
    await w.ok(["name", "add", jan, "Johann /Lhotak/", "--kind", "alias"]);
    const wed = await addFact(w, fam, "MARR", "--date", "1865");
    await w.ok(["site", "entered", jan]);
    assert.deepEqual(states(w), [`${fam} MARR new`]);
    assert.ok((await w.ok(["site", "list", jan, "--json"])).json.items.some((l: SiteLine) => l.key === wed), "the list of a person says their marriage too");
  } finally {
    w.cleanup();
  }
});

test("letters the export cuts in half are no other value; a source of the site and one entered by its page are there; a file of strangers is refused", opts, async () => {
  const { w, jan } = await world();
  try {
    const s = (await w.ok(["source", "add", "Register of weavers", "--kind", "other", "--locator", "fond 7, file 12, leaf 40", "--json"])).json.source.id;
    const post = await addFact(w, jan, "OCCU", "--value", "писар Лхотської громади", "--cite", s);
    const text = file("2 JAN 2026", { more: ["1 OCCU писар ЛхотсьCUTої громади", "2 SOUR @S1@", "3 PAGE Weavers: fond 7, file 12, leaf 40, line 3"] }, ["0 @S1@ SOUR", "1 TITL Weavers"]);
    const [a, b] = text.split("CUT") as [string, string];
    // "к" cut in two by the end of a line: its first byte alone, then its second
    await compare(w, "a.ged", Buffer.concat([Buffer.from(a), Buffer.from([0xd0]), Buffer.from("\n2 CONC "), Buffer.from([0xba]), Buffer.from(b)]));
    assert.deepEqual(left(w).map((l) => [l.key, l.state, l.there]), []);
    assert.equal(siteLines(open(w)).find((l) => l.key === post)?.state, "there");
    const strangers = ["0 HEAD", "1 SOUR MYHERITAGE", "1 CHAR UTF-8", "0 @I1@ INDI", "1 NAME Karl /Weber/", "0 @I2@ INDI", "1 NAME Rosa /Weber/", "0 TRLR", ""].join("\n");
    const r = await w.run(["site", "compare", write(w, "x.ged", strangers)]);
    assert.equal(r.code, 2);
    assert.match(r.err, /does not look like the site's copy/);
    const none = await w.run(["site", "list", "P9999"]);
    assert.equal(none.code, 2);
  } finally {
    w.cleanup();
  }
});
