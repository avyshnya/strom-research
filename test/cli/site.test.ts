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
/** A register, as the research and the site's file have it. */
const REGISTER = "Register of Lhota 1841-1870";
const itsRecord = ["0 @S1@ SOUR", `1 TITL ${REGISTER}`];
const register = async (w: World): Promise<string> => (await w.ok(["source", "add", REGISTER, "--kind", "baptism", "--information", "primary", "--json"])).json.source.id;
const stage = (w: World, key: string) => { const l = siteLines(open(w)).find((x) => x.key === key); return l && [l.stage, l.why ?? ""]; };
const next = async (w: World) => (await w.ok(["site", "next", "--json"])).json.next as { owner: string; ids: string[]; add?: { as: string; of: string[] }[]; lines: (SiteLine & { todo: string[] })[]; left: { things: number } } | null;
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
    // changed, then rejected here: the site still has what the import said — to be taken off, with why
    const birth = siteLines(open(w)).find((l) => l.owner === jan && l.kind === "BIRT")!.key;
    await w.ok(["event", "edit", birth, "--date", "BEF 1830", "--reason", "his son's age", "--cite", s]);
    await w.ok(["event", "retract", birth, "--reason", "no record says it"]);
    await compare(w, "z.ged", file("3 JAN 2026"));
    assert.deepEqual(left(w).map((l) => [l.key, l.state, l.stage, l.there]), [[birth, "gone", "enter", "12 MAR 1841 · Lhota"]]);
    assert.match((await w.ok(["site", "next"])).out, /take off: 12 MAR 1841 · Lhota\n    why: rejected \d{4}-\d\d-\d\d: no record says it/);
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

test("a person entered there by hand under a number nobody wrote down: by name only when asked, once; the family says who is not there yet", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const fam = open(w).list<Family>("family")[0]!.id;
    const marie = (await w.ok(["person", "add", "Marie /Lhotáková/", "--sex", "F", "--json"])).json.person.id;
    await w.ok(["event", "add", marie, "BIRT", "--date", "1870"]);
    await w.ok(["family", "child", fam, marie]);
    assert.deepEqual(states(w), [`${fam} FAMILY changed`, `${marie} BIRT new`, `${marie} NAME new`]);
    const hers = ["0 @I9@ INDI", "1 NAME Marie /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1870", "1 _UID 1234567800000000000000000000ABCD9999", "1 FAMC @F1@"];
    // nobody new is looked for by name
    const alone = await compare(w, "n.ged", file("3 JAN 2026", {}, hers, ["1 CHIL @I9@"]));
    assert.match(alone.out, /4 people, 3 of them the research's; 1 people of the research are not in it \(1 new, with no number of the site\)/);
    assert.match(alone.out, /not in the research — add them there first: Marie Lhotáková \(I9\)/);
    const r = await compare(w, "b.ged", file("3 JAN 2026", {}, hers, ["1 CHIL @I9@"]), "--by-name");
    assert.match(r.out, /4 people, 4 of them the research's/);
    assert.deepEqual(states(w), []);
    // known since by the site's own number: another name, no birth — still her; somebody else there is said by name
    const renamed = ["0 @I9@ INDI", "1 NAME Mariana /Novotná/", "1 SEX F", "1 _UID 1234567800000000000000000000ABCD9999", "0 @I10@ INDI", "1 NAME Karel /Jiný/"];
    const again = await compare(w, "c.ged", file("4 JAN 2026", {}, renamed));
    assert.match(again.out, /5 people, 4 of them the research's/);
    assert.match(again.out, /1 people are on the site and not in the research — add them there first: Karel Jiný \(I10\)/);
    await compare(w, "d.ged", file("5 JAN 2026", {}, hers, ["1 CHIL @I9@"]));
    assert.deepEqual(states(w), []);
    assert.match(JSON.stringify(open(w).get<Person>(marie)!.originalIds), /1234567800000000000000000000ABCD9999.*"xid":true/);
    // and strom sync knows them by it: nobody is made twice
    const sync = await w.ok(["sync", write(w, "e.ged", file("6 JAN 2026", {}, renamed)), "--force", "--json"]);
    assert.deepEqual(sync.json.changes.filter((c: { kind: string }) => c.kind === "person.new").map((c: { name: string }) => c.name), ["Karel /Jiný/"]);
    // a whole person by their number: names and facts, never their marriage unsaid
    await w.ok(["event", "add", jan, "DEAT", "--date", "1901"]);
    await w.ok(["name", "add", jan, "Johann /Lhotak/", "--kind", "alias"]);
    const wed = await addFact(w, fam, "MARR", "--date", "1865");
    await w.ok(["site", "entered", jan]);
    assert.deepEqual(states(w), [`${fam} MARR new`, `${jan} DEAT new`, `${jan} NAME new`], "no source says them: not to enter, and never said to be entered with the rest");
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

test("one line, nobody chooses: to enter → entered → confirmed; not in the site's file → to enter again; twice in vain → no more", opts, async () => {
  const { w, jan } = await world();
  try {
    assert.match((await w.ok(["site", "next"])).out, /no file of the site read yet/);
    await compare(w, "a.ged", file("2 JAN 2026", { born: "1839" }));
    const s = await register(w);
    const birth = left(w).find((l) => l.kind === "BIRT")!.key;
    await w.ok(["cite", birth, s]);
    await w.ok(["event", "edit", birth, "--status", "probable", "--reason", "read in the register"]);
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--date", "1870", "--status", "probable", "--cite", s);
    const guess = await addFact(w, jan, "OCCU", "--value", "smith", "--status", "lead");
    assert.deepEqual(stage(w, guess), ["none", "not sure enough: lead"]);
    // what stands there and what it is to be, field by field; the guess is not in it
    const n = (await next(w))!;
    assert.deepEqual([n.owner, n.ids, n.add, n.lines.map((l) => l.key).sort()], [jan, ["I1"], undefined, [birth, post].sort()]);
    assert.ok(n.lines.find((l) => l.key === birth)!.todo.includes("date: 1839 → 12 MAR 1841"), JSON.stringify(n.lines));
    assert.deepEqual((await next(w))!.owner, jan, "the same one until it is said to be entered");
    // the whole person: only what was to be entered, never the guess
    await w.ok(["site", "entered", jan]);
    assert.deepEqual([stage(w, birth), stage(w, post), stage(w, guess)![0]], [["entered", ""], ["entered", ""], "none"]);
    assert.equal(await next(w), null);
    assert.match((await w.ok(["site", "status"])).out, /to enter: 0 → entered: 2 → confirmed: \d+\nnot to enter: 1 — 1 not sure enough: lead/);
    // the site's file has the birth, not the occupation
    const birthOnly = (day: string) => file(day, { more: ["1 SOUR @S1@"] }, itsRecord);
    await compare(w, "b.ged", birthOnly("3 JAN 2026"), "--fresh");
    assert.deepEqual([stage(w, birth), stage(w, post)], [["confirmed", ""], ["enter", ""]]);
    await w.ok(["site", "entered", post]);
    await compare(w, "c.ged", birthOnly("4 JAN 2026"), "--fresh");
    assert.deepEqual(stage(w, post), ["none", "tried 2 times: the site's file never had it"]);
    await w.ok(["event", "edit", post, "--value", "master weaver", "--reason", "the guild's book"]);
    assert.deepEqual(stage(w, post), ["enter", ""], "another value is tried anew");
    // somebody remembers it: a source, but how sure it is the status says
    const told = (await w.ok(["source", "add", "What her grandson remembers", "--kind", "family-memory", "--transcript", "she was a hard woman", "--json"])).json.source.id;
    await w.ok(["cite", guess, told]);
    assert.deepEqual(stage(w, guess), ["none", "not sure enough: lead"]);
    // surer now: on its way by itself
    await w.ok(["event", "edit", guess, "--status", "possible", "--reason", "he lived with her"]);
    assert.deepEqual(stage(w, guess), ["enter", ""]);
    // the memory goes along as its source, said to be a memory
    const todo = (await next(w))!.lines.find((l) => l.key === guess)!.todo;
    assert.ok(todo.some((x) => x.includes("What her grandson remembers")) && todo.some((x) => x.startsWith("how reliable: 1 of 3 — somebody's memory")), JSON.stringify(todo));
    assert.doesNotMatch(todo.join(" "), /hard woman/, "their words, one by one, are not for the site");
    await w.ok(["check"]);
  } finally {
    w.cleanup();
  }
});

test("not to enter: what an open hypothesis is of, what failed twice; the site's name that is another name here stays", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026", { name: "Johann /Lhoták/" }));
    const name = `${jan}.N`;
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--status", "probable", "--cite", await register(w));
    // it did not work: after the rest, and after the second time no more
    const born = left(w).find((l) => l.kind === "NAME")!;
    assert.equal((await w.run(["site", "failed", post])).code, 2, "never without why");
    const before = fs.readFileSync(path.join(w.cwd, "quality", "site.json"), "utf8");
    await w.ok(["site", "failed", post, "--why", "the site takes no such word", "--dry-run"]);
    assert.equal(fs.readFileSync(path.join(w.cwd, "quality", "site.json"), "utf8"), before);
    await w.ok(["site", "failed", post, "--why", "the site takes no such word"]);
    assert.deepEqual([stage(w, post), born.stage], [["enter", ""], "none"]);
    await w.ok(["site", "failed", post, "--why", "the site takes no such word"]);
    assert.deepEqual(stage(w, post), ["none", "tried 2 times: the site takes no such word"]);
    await w.ok(["event", "edit", post, "--value", "master weaver", "--reason", "the guild's book"]);
    assert.deepEqual(stage(w, post), ["enter", ""]);
    // an open hypothesis of him
    const h = (await w.ok(["hypothesis", "add", "Was Jan the weaver of Lhota?", "--about", jan, "--variant", "yes", "--variant", "no", "--json"])).json.hypothesis.id;
    assert.deepEqual(stage(w, post), ["none", `not decided: ${h}`]);
    assert.equal(await next(w), null);
    // the name of the site is another name of his here
    await w.ok(["hypothesis", "decide", h, "--variant", "A", "--decision", "yes"], { dialog: true });
    assert.deepEqual(stage(w, post), ["enter", ""], "decided: on its way by itself");
    const s = open(w).list<{ id: string; title: string } & Person>("source" as never).find((x) => x.title === REGISTER)!.id;
    await w.ok(["name", "add", jan, "Jan /Lhoták/", "--status", "probable", "--cite", s]);
    assert.deepEqual(stage(w, name), ["enter", ""], "the research's name is the right one");
    await w.ok(["name", "add", jan, "Johann /Lhoták/", "--kind", "alias"]);
    await compare(w, "b.ged", file("3 JAN 2026", { name: "Johann /Lhoták/" }));
    assert.equal(stage(w, name)![0] === "enter" && left(w).some((l) => l.key === name && l.state === "changed"), false, "the site shows him by another of his names: never put the other way round");
  } finally {
    w.cleanup();
  }
});

test("somebody new is added there as a relative of who is there; then the family is whole", opts, async () => {
  const { w } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const fam = open(w).list<Family>("family")[0]!;
    const marie = (await w.ok(["person", "add", "Marie /Lhotáková/", "--sex", "F", "--json"])).json.person.id;
    const s = await register(w);
    const born = await addFact(w, marie, "BIRT", "--date", "1870", "--status", "probable", "--cite", s);
    assert.equal(stage(w, born)![0], "none", "nobody can be entered without a name a document says");
    await w.ok(["name", "add", marie, "Marie /Lhotáková/", "--status", "probable", "--cite", s]);
    assert.equal(await next(w), null, "nobody of hers is there: she waits");
    assert.deepEqual(stage(w, born), ["none", "nobody of theirs is on the site to add them to"]);
    await w.ok(["family", "child", fam.id, marie]);
    const n = (await next(w))!;
    assert.deepEqual([n.owner, n.add], [marie, [{ as: "child", of: [...fam.partners] }]]);
    // new: no number of the site; entered there it has one, and without it nobody's word is taken
    assert.match((await w.ok(["site", "next"])).out, /a new person: .*nobody there to compare with[\s\S]*their number first: strom site number/);
    assert.match((await w.ok(["site", "status"])).out, /new people, with no number of the site yet .*: 1/);
    const early = await w.run(["site", "entered", marie]);
    assert.equal(early.code, 2);
    assert.match(early.err, /new on the site — first the number it gave them/);
    assert.equal((await w.run(["site", "number", marie, "Marie"])).code, 2);
    assert.equal((await w.ok(["site", "number", marie, "https://www.example.org/profile-ABCD-4501245/marie", "--json"])).json.number, "I501245");
    assert.equal((await w.run(["site", "number", fam.partners[0]!, "I501245"])).code, 2, "one number, one person");
    await w.ok(["site", "entered", marie]);
    const f = (await next(w))!;
    assert.equal(f.owner, fam.id);
    assert.ok(f.lines[0]!.todo.some((x) => /^add: child Marie Lhotáková/.test(x)), JSON.stringify(f.lines));
    await w.ok(["site", "entered", fam.id]);
    assert.equal(await next(w), null);
    // the site's file: known by the number whatever the name says there, and the rest of their IDs is kept
    const there = ["0 @I501245@ INDI", "1 NAME Maria /Nová/", "1 SEX F", "1 _UID 1234567800000000000000000000ABCD9999", "1 RIN MH:I501245", "1 FAMC @F1@"];
    const seen = await compare(w, "b.ged", file("3 JAN 2026", {}, there, ["1 CHIL @I501245@"]), "--fresh");
    assert.match(seen.out, /4 people, 4 of them the research's/);
    assert.match(JSON.stringify(open(w).get<Person>(marie)!.originalIds), /MH:I501245.*1234567800000000000000000000ABCD9999/);
  } finally {
    w.cleanup();
  }
});

test("the same document under another address is there already; the site's own source is named by its shelfmark; nothing of the research's own goes along", opts, async () => {
  const { w, jan } = await world();
  try {
    const add = async (title: string, ...more: string[]): Promise<string> => (await w.ok(["source", "add", title, "--kind", "census", "--information", "primary", "--json", ...more])).json.source.id;
    const list = await add("Список виборців, 1921 (P0001)", "--call-number", "ДАПО Р-1111 оп.2 спр.7", "--url", "https://archive.example/static/files/555/555304.jpg", "--locator", "№ 25");
    const act = await add("Акт про смерть № 8", "--call-number", "ДАПО Р-2222 оп.3 спр.9", "--url", "https://archive.example/static/files/555/555999.jpg");
    const talk = await add("What Jan said (P0001)", "--locator", "session 00000000-1111-2222-3333-444444444444");
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--status", "probable", "--cite", list);
    const theirs = ["0 @S1@ SOUR", "1 TITL ДАПО р-1111 оп.2 — протоколи виборів, 1921", "0 @S2@ SOUR", "1 TITL Записи актів про смерть, 1947 — ДАПО ф. Р-2222, оп. 3, спр. 9", "0 @S3@ SOUR", "1 TITL Записи — ДАЧО ф. Р-2222, оп. 3, спр. 9"];
    await compare(w, "a.ged", file("2 JAN 2026", { more: ["1 OCCU weaver", "2 SOUR @S1@", "3 PAGE спр.7, image 555304, №25 — https://archive.example/file-viewer/9974"] }, theirs));
    assert.deepEqual(stage(w, post), ["confirmed", ""], "never cited twice");
    // an image of a film under two addresses: the same entry on it is the same document, another entry is another one
    const born = async (no: string) => addFact(w, jan, "OCCU", "--value", `father ${no}`, "--status", "probable", "--cite", await add(`Birth №${no}`, "--url", "https://film.example/search/film/120?i=373", "--locator", `1948, №${no}`));
    const [ten, eleven] = [await born("10"), await born("11")];
    const cited = ["2 SOUR @S1@", "3 PAGE https://film.example/ark:/1/3:1:ABCD?i=373", "3 DATA", "4 TEXT Запис № 10 від 2 вересня"];
    await compare(w, "i.ged", file("2 JAN 2026", { more: ["1 OCCU weaver", "2 SOUR @S1@", "3 PAGE спр.7, image 555304", "1 OCCU father 10", ...cited, "1 OCCU father 11", ...cited] }, theirs));
    assert.deepEqual([stage(w, ten)![0], stage(w, eleven)![0]], ["confirmed", "enter"]);
    await w.ok(["event", "retract", eleven, "--reason", "tried"]);
    await compare(w, "j.ged", file("2 JAN 2026", { more: ["1 OCCU weaver", "2 SOUR @S1@", "3 PAGE спр.7, image 555304", "1 OCCU father 10", ...cited] }, theirs));
    await w.ok(["cite", post, act]);
    await w.ok(["cite", post, talk]);
    const todo = (await next(w))!.lines.find((l) => l.key === post)!.todo.join("\n");
    assert.match(todo, /source: choose “Записи актів про смерть, 1947 — ДАПО ф\. Р-2222, оп\. 3, спр\. 9”/);
    assert.match(todo, /page: ДАПО Р-2222 оп\.3 спр\.9, https:/);
    assert.match(todo, /text: What Jan said\n/);
    assert.doesNotMatch(todo, /P0001|00000000-1111|555304/);
  } finally {
    w.cleanup();
  }
});

test("a book is known there by its own title, of the same years; the research's remarks on it do not go along", opts, async () => {
  const { w, jan } = await world();
  try {
    const book = async (title: string, years: string) => (await w.ok(["recordset", "add", title, "--years", years, "--json"])).json.recordset.id as string;
    const paper = await book("Edition: «The Weavers' Gazette» (scans, 40 issues) · news, appointments", "1865-1916");
    const old = await book("Edition: «Almanac of the Weavers' Town» 1902 · officials", "1902");
    const told = await book("Edition: A. Author «Paths of the Weavers' Land», 2022 — a file from a friend · families, 1718", "1718");
    const src = async (title: string, ...more: string[]) => (await w.ok(["source", "add", title, "--kind", "other", "--json", ...more])).json.source.id as string;
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--status", "probable", "--cite", await src("Gazette 1872, no. 4", "--recordset", paper, "--locator", "p. 105"));
    await w.ok(["cite", post, await src("Almanac 1902, p. 7", "--recordset", old, "--locator", "p. 7")]);
    await w.ok(["cite", post, await src("Paths, the hamlets", "--recordset", told, "--locator", "line 34")]);
    await w.ok(["cite", post, await src("Baptism of his son", "--locator", "ДАПО ф.33 оп.4 спр.5, 1876, № 55")]);
    await compare(w, "a.ged", file("2 JAN 2026", {}, ["0 @S1@ SOUR", "1 TITL The Weavers' Gazette, 1863–1917 (printed)", "0 @S2@ SOUR", "1 TITL Almanac of the Weavers' Town for 1904"]));
    const todo = (await next(w))!.lines.find((l) => l.key === post)!.todo.join("\n");
    assert.match(todo, /source: choose “The Weavers' Gazette, 1863–1917 \(printed\)”/);
    assert.match(todo, /else make it: Almanac of the Weavers' Town, 1902\n/, "another year's is another book");
    assert.match(todo, /else make it: Paths of the Weavers' Land, 2022\n/);
    assert.match(todo, /else make it: ДАПО ф\. 33, оп\. 4, спр\. 5\n/);
    assert.doesNotMatch(todo, /40 issues|appointments|officials|Edition|friend/);
    await compare(w, "b.ged", file("3 JAN 2026", {}, ["0 @S1@ SOUR", "1 TITL A. Author — «Paths of the Weavers' Land», 2022"]));
    assert.match((await next(w))!.lines.find((l) => l.key === post)!.todo.join("\n"), /source: choose “A\. Author — «Paths of the Weavers' Land», 2022”/);
  } finally {
    w.cleanup();
  }
});

test("a name goes there without the patronymic; the same name with and without it is one name there", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const s = await register(w);
    await w.ok(["name", "add", jan, "Іван Петрович /Лхотський/", "--status", "probable", "--cite", s]);
    await w.ok(["name", "add", jan, "Іван /Лхотський/", "--status", "probable", "--cite", s]);
    await w.ok(["name", "add", jan, "Марко Лука /Лхотський/", "--status", "probable", "--cite", s]);
    const names = () => left(w).filter((l) => l.kind === "NAME").map((l) => l.said);
    assert.deepEqual(names(), ["Іван Лхотський", "Марко Лука Лхотський"]);
    // the site had it with the patronymic: there all the same
    await compare(w, "b.ged", file("3 JAN 2026", { more: ["1 NAME Іван Петрович /Лхотський/", ...["2 SOUR @S1@"]] }, itsRecord));
    assert.deepEqual(names(), ["Марко Лука Лхотський"]);
  } finally {
    w.cleanup();
  }
});

test("a residence entered there as an event of its own comes back as the residence; one person alone is no family to enter; a long record is quoted where it speaks of them", opts, async () => {
  const { w, jan } = await world();
  try {
    await compare(w, "a.ged", file("2 JAN 2026"));
    const long = `${"Kdo přišel a co řekl. ".repeat(60)}Jan Lhoták, tkadlec, bydlí v Lhotě č. 7. ${"A dále nic. ".repeat(60)}`;
    const s = (await w.ok(["source", "add", "List of houses", "--kind", "census", "--information", "primary", "--transcript", long, "--json"])).json.source.id;
    const home = await addFact(w, jan, "RESI", "--date", "1877", "--place", "Lhota", "--status", "probable", "--cite", s);
    const todo = (await next(w))!.lines.find((l) => l.key === home)!.todo.join("\n");
    assert.match(todo, /no such kind on the site's list: an own one, named exactly «Місце проживання»/);
    assert.match(todo, /text: List of houses: «… .*Jan Lhoták, tkadlec, bydlí v Lhotě.* …»/);
    await w.ok(["site", "entered", home]);
    const there = file("3 JAN 2026", { more: ["1 EVEN", "2 TYPE Місце проживання", "2 DATE 1877", "2 PLAC Lhota", "2 SOUR @S1@"] }, ["0 @S1@ SOUR", "1 TITL List of houses"]);
    await compare(w, "b.ged", there, "--fresh");
    assert.deepEqual(stage(w, home), ["confirmed", ""]);
    const sync = await w.ok(["sync", write(w, "c.ged", there), "--force", "--json"]);
    assert.deepEqual(sync.json.changes.filter((c: { kind: string }) => c.kind.startsWith("fact.")), [], "no second one of it");
    // a family of one, with nobody else in it
    const karel = (await w.ok(["person", "add", "Karel /Lhoták/", "--sex", "M", "--json"])).json.person.id;
    const fam = (await w.ok(["family", "add", "--partner", karel, "--json"])).json.family.id;
    assert.equal(stage(w, fam), undefined);
  } finally {
    w.cleanup();
  }
});

test("what the site has is known there: a title in «…» as its pages write it, cut by the export; a military service as its own event; a source found since is no vain try; a person without a name", opts, async () => {
  const { w, jan } = await world();
  try {
    const s = (await w.ok(["source", "add", "Автор «Лхотка: погляд у минуле», с. 190: ткач Ян Лхотський", "--kind", "other", "--locator", "с. 190", "--json"])).json.source.id;
    const post = await addFact(w, jan, "OCCU", "--value", "weaver", "--status", "probable", "--cite", s);
    const war = await addFact(w, jan, "MILI", "--value", "list of the 6th company", "--date", "16 OCT 1863", "--status", "probable", "--cite", s);
    const own = await addFact(w, jan, "EVEN", "--label", "Військова служба", "--date", "OCT 1864", "--status", "probable", "--cite", s);
    const cite = (cut: boolean) => ["2 SOUR @S1@", "3 DATA", `4 TEXT <p>Автор &laquo;Лхотка: погляд у минуле&raquo;, с. 190: ткач Ян ${cut ? "ЛCUTотський" : "Лхотський"}: &laquo;Ткач&raquo;</p>`];
    const there = ["1 OCCU weaver", ...cite(true), "1 EVEN list of the 6th company", "2 TYPE Military Service", "2 DATE 16 OCT 1863", ...cite(false), "1 EVEN", "2 TYPE Military Service", "2 DATE OCT 1864", ...cite(false)];
    const cut = (text: string) => {
      const [a, b] = text.split("CUT") as [string, string];
      // "х" in two halves, each at its side of the end of a line
      return Buffer.concat([Buffer.from(a), Buffer.from([0xd1]), Buffer.from("\n5 CONC "), Buffer.from([0x85]), Buffer.from(b)]);
    };
    const book = ["0 @S1@ SOUR", "1 TITL A book"];
    await compare(w, "a.ged", cut(file("2 JAN 2026", { more: there }, book)));
    assert.deepEqual([stage(w, post), stage(w, war), stage(w, own)], [["confirmed", ""], ["confirmed", ""], ["confirmed", ""]]);
    const sync = await w.ok(["sync", write(w, "s.ged", cut(file("2 JAN 2026", { more: there }, book))), "--force", "--json"]);
    assert.deepEqual(sync.json.changes.filter((c: { kind: string }) => c.kind === "fact.new"), [], "no second service beside ours");

    // tried twice with one source, which the site never had: another one found since is to be added
    const late = await register(w);
    await w.ok(["cite", post, late]);
    for (const day of ["3", "4"]) {
      await w.ok(["site", "entered", post]);
      await compare(w, `${day}.ged`, cut(file(`${day} JAN 2026`, { more: there }, book)), "--fresh");
    }
    assert.deepEqual(stage(w, post), ["none", "tried 2 times: the site's file never had it"]);
    const later = (await w.ok(["source", "add", "Guild book of the weavers", "--kind", "other", "--json"])).json.source.id;
    await w.ok(["cite", post, later]);
    assert.deepEqual(stage(w, post), ["enter", ""]);
    await w.ok(["event", "retract", post, "--reason", "tried"]);
    await w.ok(["site", "entered", post]);

    // a person the site has with no name and no fact: on it, by their number — a name found is entered on their page
    const nobody = ["0 @I501300@ INDI", "1 NAME //", "1 SEX F", "1 RIN MH:I501300"];
    const wife = (await w.ok(["person", "add", "?", "--sex", "F", "--json"])).json.person.id;
    await w.ok(["site", "number", wife, "I501300"]);
    const fam = (await w.ok(["family", "add", "--partner", jan, "--partner", wife, "--json"])).json.family.id;
    await compare(w, "n.ged", file("5 JAN 2026", { more: [...there.slice(3 + 1), "1 FAMS @F9@"].filter((l) => !l.includes("CUT")) }, [...book, ...nobody, "1 FAMS @F9@", "0 @F9@ FAM", "1 HUSB @I1@", "1 WIFE @I501300@"]));
    await w.ok(["name", "add", wife, "Rosa /Nová/", "--status", "probable", "--cite", late]);
    const n = (await next(w))!;
    assert.deepEqual([n.owner, n.ids, n.add], [wife, ["profile 4501300"], undefined], "no «not on the site yet» beside the number of her page");
    assert.doesNotMatch((await w.ok(["site", "next"])).out, /not on the site yet/);
    assert.deepEqual(stage(w, fam), ["confirmed", ""]);

    // a child to add: whose pages it is done on
    const child = (await w.ok(["person", "add", "Karel /Lhoták/", "--sex", "M", "--json"])).json.person.id;
    await w.ok(["name", "add", child, "Karel /Lhoták/", "--status", "probable", "--cite", late]);
    await w.ok(["family", "child", fam, child]);
    await w.ok(["site", "entered", wife]);
    const c = await w.ok(["site", "next"]);
    assert.match(c.out, new RegExp(`not on the site yet: add as child of .*\\[${jan}\\] \\(on the site I1\\) & .*\\[${wife}\\] \\(on the site profile 4501300\\)`));
    assert.match(c.out, /source S\d+, field by field/);
  } finally {
    w.cleanup();
  }
});
