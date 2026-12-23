// strom sync of a file of the family tree the research was made of, from another program (MyHeritage, Ancestry, Family
// Tree Builder): its people carry no ID of the research (no REFN P…) — the research knows them by the IDs that program
// gave them, which the import kept on them (spec 066 K3.2: _UID, RIN, EXID …). Found by those, the same file is nothing
// new, and a newer file of the same tree is only what was added there; without them every person of the file is a
// stranger, so the file is refused as another family tree (--force: everybody again beside themselves, their parents a
// conflict). Found on real data 2026-12-23: a tree of over a thousand people taken in by intake, its own file gave
// two hundred "new people".

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { World, hasGit } from "../helpers.ts";
import { Tree } from "../../src/core/tree.ts";
import type { Family, Person, Source } from "../../src/core/model.ts";

const opts = { skip: !hasGit };
const AGENT = { env: { CLAUDECODE: "1" } };

const open = (w: World) => Tree.open(w.cwd, w.env);
const people = (w: World) => open(w).list<Person>("person").filter((p) => !p.retracted && !p.mergedInto);
const ged = (lines: string[]) => [...lines, "0 TRLR", ""].join("\n");
const write = (w: World, name: string, text: string) => {
  const f = path.join(w.dir, name);
  fs.writeFileSync(f, text);
  return f;
};

const MH_HEAD = ["0 HEAD", "1 SOUR MYHERITAGE", "2 NAME MyHeritage Family Tree Builder", "2 VERS 8.0", "1 CHAR UTF-8"];
const JAN_UID = "5F3B2C1A9D8E7F60A1B2C3D4E5F607181A2B"; // 32 hex + a 4-hex checksum, as MyHeritage writes it
const ANNA_UID = "0A1B2C3D4E5F60718293A4B5C6D7E8F9C0DE";
const IVAN_UID = "{9e8d7c6b-5a49-3827-1605-f4e3d2c1b0a9}";
const FAM_UID = "77777777777777777777777777777777ABCD";
/** A MyHeritage-like tree: _UID with its checksum, RIN, no ID of the research anywhere. */
const MH = ged([
  ...MH_HEAD,
  "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota", `1 _UID ${JAN_UID}`, "1 RIN MH:I1", "1 FAMS @F1@",
  "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", "2 PLAC Horní Lhota", `1 _UID ${ANNA_UID}`, "1 RIN MH:I2", "1 FAMS @F1@",
  "0 @I3@ INDI", "1 NAME Иван /Лхотак/", "1 SEX M", "1 BIRT", "2 DATE 1868", `1 _UID ${IVAN_UID}`, "1 RIN MH:I3", "1 FAMC @F1@",
  "0 @F1@ FAM", "1 HUSB @I1@", "1 WIFE @I2@", "1 CHIL @I3@", "1 MARR", "2 DATE 1865", `1 _UID ${FAM_UID}`, "1 RIN MH:F1",
]);

/** A research of that tree, taken in by intake (its source S0001, the import's key R1). */
async function intaken(): Promise<World> {
  const w = new World();
  await w.withTree("Lhotákovi");
  await w.ok(["intake", write(w, "lhotakovi.ged", MH), "--lang", "en"], AGENT);
  return w;
}

test("sync of the very file the research was taken in from: its people found by the IDs that program gave them — nothing new, nobody twice", opts, async () => {
  const w = await intaken();
  try {
    const before = people(w).map((p) => p.id);
    assert.equal(before.length, 3, "the three of the file are in the research");
    // the same file again (the research has read it before: --again): nothing of it is new, nobody is a stranger
    const r = await w.ok(["sync", write(w, "znovu.ged", MH), "--lang", "en"]);
    assert.match(r.out, /nothing new — the research has everything in it/);
    assert.doesNotMatch(r.out, /new person/);
    assert.doesNotMatch(r.out, /another family tree|does not look like the family tree/);
    assert.deepEqual(people(w).map((p) => p.id), before, "nobody added, nobody renamed away");
  } finally {
    w.cleanup();
  }
});

// Found on real data 2026-12-23: every tenth person of the file had no name, all known to the research by their _UID.
test("parents the file gives no name (`1 NAME  //` with a _UID): the research's \"?\" by their IDs — not new people, their child no child of other parents", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const nameless = ged([
      ...MH_HEAD,
      "0 @I1@ INDI", "1 NAME  //", "1 SEX M", "1 _UID A1000000000000000000000000000001ABCD", "1 RIN MH:I1", "1 FAMS @F1@",
      "0 @I2@ INDI", "1 NAME  //", "1 SEX F", "1 _UID A1000000000000000000000000000002ABCD", "1 RIN MH:I2", "1 FAMS @F1@",
      "0 @I3@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", `1 _UID ${ANNA_UID}`, "1 RIN MH:I3", "1 FAMC @F1@",
      "0 @I4@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 1841", `1 _UID ${JAN_UID}`, "1 RIN MH:I4", "1 FAMC @F1@",
      "0 @F1@ FAM", "1 HUSB @I1@", "1 WIFE @I2@", "1 CHIL @I3@", "1 CHIL @I4@", `1 _UID ${FAM_UID}`, "1 RIN MH:F1",
    ]);
    await w.ok(["intake", write(w, "bezejmenni.ged", nameless), "--lang", "en"], AGENT);
    assert.equal(people(w).length, 4, "the nameless are in the research too");
    const r = await w.ok(["sync", write(w, "znovu.ged", nameless), "--lang", "en"]);
    assert.doesNotMatch(r.out, /new person/);
    assert.doesNotMatch(r.out, /other parents/);
    assert.match(r.out, /nothing new — the research has everything in it/);
  } finally {
    w.cleanup();
  }
});

test("a newer file of the same tree: only what was added there is new — the people it already had are not strangers, their family is not a second family", opts, async () => {
  const w = await intaken();
  try {
    const before = people(w).length;
    // the tree as it is now: a daughter added in MyHeritage, everybody else untouched
    const newer = ged([
      ...MH_HEAD,
      "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota", `1 _UID ${JAN_UID}`, "1 RIN MH:I1", "1 FAMS @F1@",
      "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", "2 PLAC Horní Lhota", `1 _UID ${ANNA_UID}`, "1 RIN MH:I2", "1 FAMS @F1@",
      "0 @I3@ INDI", "1 NAME Иван /Лхотак/", "1 SEX M", "1 BIRT", "2 DATE 1868", `1 _UID ${IVAN_UID}`, "1 RIN MH:I3", "1 FAMC @F1@",
      "0 @I4@ INDI", "1 NAME Marie /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1870", "1 _UID 1234567800000000000000000000ABCD9999", "1 RIN MH:I4", "1 FAMC @F1@",
      "0 @F1@ FAM", "1 HUSB @I1@", "1 WIFE @I2@", "1 CHIL @I3@", "1 CHIL @I4@", "1 MARR", "2 DATE 1865", `1 _UID ${FAM_UID}`, "1 RIN MH:F1",
    ]);
    const r = await w.ok(["sync", write(w, "novejsi.ged", newer), "--lang", "en"]);
    assert.match(r.out, /new person: Marie/);
    assert.equal(r.out.match(/new person/g)?.length, 1, "only the one the file added");
    assert.doesNotMatch(r.out, /other parents/, "the children it had are in the family the research has");
    await w.ok(["sync", path.join(w.dir, "novejsi.ged"), "--apply", "--lang", "en"]);
    assert.equal(people(w).length, before + 1);
    const fams = open(w).list<Family>("family").filter((f) => !f.retracted);
    assert.equal(fams.length, 1, "the one family of the tree, not a second one beside it");
    assert.equal(fams[0]!.children.length, 2);
  } finally {
    w.cleanup();
  }
});

// MyHeritage cites one source (a register) many times, each citation with its page and the words of the record; the
// research keeps every record as a source of its own and notes which source of that tree it was made of. Found on real
// data 2026-12-23: 99 sources and over six hundred citations came as new, a dozen of them were.
test("the citations of another program's file the research keeps as sources of their own: only a record it has not is new — another page of the same book too", opts, async () => {
  const w = await intaken();
  try {
    const cite = (page: string, text: string) => ["2 SOUR @S500001@", `3 PAGE ${page}`, "3 QUAY 3", "3 DATA", `4 TEXT ${text}`];
    const file = (more: string[] = []) =>
      ged([
        ...MH_HEAD,
        "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota",
        ...cite("fol. 12v, entry 7", "<p>Jan, son of Josef Lhot&aacute;k &amp;lt;br /&amp;gt; of Lhota no. 5</p>"), ...more,
        `1 _UID ${JAN_UID}`, "1 RIN MH:I1", "1 FAMS @F1@",
        "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", "2 PLAC Horní Lhota",
        ...cite("https://archive.example/scan?i=15", "&amp;lt;p&amp;gt;Anna, daughter of a weaver&amp;lt;/p&amp;gt;"),
        `1 _UID ${ANNA_UID}`, "1 RIN MH:I2", "1 FAMS @F1@",
        "0 @F1@ FAM", "1 HUSB @I1@", "1 WIFE @I2@", "1 MARR", "2 DATE 1865", `1 _UID ${FAM_UID}`, "1 RIN MH:F1",
        "0 @S500001@ SOUR", "1 TITL Baptisms of Lhota 1840-1850",
      ]);
    const id = (given: string) => people(w).find((p) => p.names[0]!.given === given)!;
    const jan = id("Jan");
    const anna = id("Anna");
    // the research read the two records: a source each, its note saying what of the tree it was made of
    await w.ok(["source", "add", "Baptism of Jan, fol. 12v, entry 7 — Baptisms of Lhota", "--kind", "baptism"]); // S0002: found by its page
    await w.ok(["source", "add", "Baptism of Anna", "--kind", "baptism", "--transcript", "Anna, daughter of a weaver"]); // S0003: by its words
    const tree = open(w);
    tree.withTreeLock(() => {
      for (const [sid, p] of [["S0002", jan], ["S0003", anna]] as const) {
        const s = tree.get<Source>(sid)!;
        tree.put({ ...s, notes: [...s.notes, { at: "2026-01-01T00:00:00.000Z", by: "agent", text: "From MyHeritage: S500001 · QUAY 3" }] }, { op: "source.update", targets: [sid], summary: "note" });
        const rec = tree.get<Person>(p.id)!;
        const events = rec.events.map((e) => (e.kind === "BIRT" ? { ...e, citations: [...e.citations, { source: sid }] } : e));
        tree.put({ ...rec, events }, { op: "person.update", targets: [p.id], summary: "cite" });
      }
    });
    const same = await w.ok(["sync", write(w, "znovu.ged", file()), "--lang", "en"]);
    assert.doesNotMatch(same.out, /a source:|Baptisms of Lhota/, "the book is no new source, the records no new citations");
    // another record of the same book, of the same person: news, never passed over in silence
    const more = await w.ok(["sync", write(w, "dalsi.ged", file(cite("fol. 40, entry 2", "Jan Lhoták, godfather"))), "--lang", "en"]);
    assert.match(more.out, /a source: “Baptisms of Lhota 1840-1850”/);
    await w.ok(["sync", path.join(w.dir, "dalsi.ged"), "--apply", "--lang", "en"]);
    const cited = open(w).get<Person>(jan.id)!.events.find((e) => e.kind === "BIRT")!.citations;
    assert.ok(cited.some((c) => c.locator?.includes("fol. 40")), "the new record cited, at its page");
    assert.equal(cited.filter((c) => c.locator?.includes("fol. 12v")).length, 0, "the one it had not cited a second time");
    const again = await w.ok(["sync", write(w, "potreti.ged", file(cite("fol. 40, entry 2", "Jan Lhoták, godfather"))), "--lang", "en"]);
    assert.doesNotMatch(again.out, /a source:/, "taken in once");
  } finally {
    w.cleanup();
  }
});

// MyHeritage writes its notes as pages of HTML; a research has them as text (or as the intake took them). Found on real
// data 2026-12-23: some ninety notes "differed", each by its <p> alone.
test("notes another program writes as HTML: the text of them — the same note is no change, a new one comes in without its tags", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const file = (jan: string, more: string[] = []) =>
      ged([
        ...MH_HEAD,
        "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota", `1 NOTE ${jan}`, ...more, `1 _UID ${JAN_UID}`, "1 RIN MH:I1",
        "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", "1 NOTE <p>She kept the inn &mdash; the &laquo;Bear&raquo;.</p>", `1 _UID ${ANNA_UID}`, "1 RIN MH:I2",
      ]);
    const id = (given: string) => people(w).find((p) => p.names[0]!.given === given)!;
    // Jan's note in the research as text, Anna's as the file has it: neither is a change
    await w.ok(["intake", write(w, "prvni.ged", file("He was a weaver — in Lhota.")), "--lang", "en"], AGENT);
    assert.match(id("Anna").notes[0]!.text, /<p>/, "the intake keeps a note as the file has it");
    const html = "<p style=\"margin: 0px;\">He was a weaver &mdash; in&nbsp;Lhota.</p>";
    const same = await w.ok(["sync", write(w, "znovu.ged", file(html)), "--lang", "en"]);
    assert.match(same.out, /nothing new — the research has everything in it/);
    // a note it has not: its words, a line to a paragraph; a "<" that is no tag stays
    const more = write(w, "dalsi.ged", file(html, ["1 NOTE <p>Moved to Brno &amp; back.<br />Age &lt; 60.</p><p>Buried in &#268;esk&aacute; Lhota</p>"]));
    await w.ok(["sync", more, "--apply", "--lang", "en"]);
    const notes = id("Jan").notes.map((n) => n.text);
    assert.deepEqual(notes, ["He was a weaver — in Lhota.", "Moved to Brno & back.\nAge < 60.\nBuried in Česká Lhota"]);
  } finally {
    w.cleanup();
  }
});

// The research gives its own file no words of an event or a school (they are not the Strom app's), so it has to look
// them up to compare them. Found on real data 2026-12-23: arrests, service and schools the research had, word for word,
// came as new — taken in, each would have stood there twice.
test("events and schools with their words (1 EVEN <text>, 1 EDUC <text>): the research's own — not new; one with other words the same event, to pick", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const file = (service: string, more: string[] = []) =>
      ged([
        ...MH_HEAD,
        "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota",
        `1 EVEN ${service}`, "2 TYPE Military Service", "2 DATE 1866", "1 EVEN Bees", "2 TYPE Hobbies", "1 EDUC Higher", "2 PLAC Praha", ...more,
        `1 _UID ${JAN_UID}`, "1 RIN MH:I1",
      ]);
    await w.ok(["intake", write(w, "prvni.ged", file("Private, 18th regiment")), "--lang", "en"], AGENT);
    const facts = () => people(w)[0]!.events.filter((e) => !e.retracted).map((e) => `${e.label ?? e.kind}: ${e.value ?? ""}`).sort();
    const had = ["BIRT: ", "EDUC: Higher", "Hobbies: Bees", "Military Service: Private, 18th regiment"];
    assert.deepEqual(facts(), had);
    const same = await w.ok(["sync", write(w, "znovu.ged", file("Private, 18th regiment")), "--lang", "en"]);
    assert.match(same.out, /nothing new — the research has everything in it/);
    // the text of the service written on, a hobby added: the one an edit to pick, the other new
    const newer = write(w, "novejsi.ged", file("Private, 18th regiment; wounded at Sadowa", ["1 EVEN Fishing", "2 TYPE Hobbies"]));
    const r = await w.ok(["sync", newer, "--lang", "en"]);
    assert.equal(r.out.match(/: new — /g)?.length, 1, "the hobby alone is new");
    assert.match(r.out, /new — Hobbies Fishing/);
    assert.match(r.out, /wounded at Sadowa.*(pick|propose)/);
    await w.ok(["sync", newer, "--apply", "--lang", "en"]);
    assert.deepEqual(facts(), [...had, "Hobbies: Fishing"].sort(), "no event twice");
  } finally {
    w.cleanup();
  }
});

// Taken in, a file brings nothing the second time. Found on a tree made of real files 2026-12-23: 61 changes were left
// after the sync — the program has one web site as two records alike (each person of the second "without a source" for
// ever), and the notes of facts taken in as HTML.
test("a file taken in whole brings nothing the second time: one source written there twice, a fact's note in HTML; a post of the same words with its date made exact is that post", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const site = (x: string, kind: string) => [`0 @${x}@ SOUR`, "1 AUTH A. Novak", "1 TITL Novak Web Site", "1 TEXT A family tree: 1234-5", `1 _TYPE ${kind}`];
    const file = (dates: string, cited: boolean) =>
      ged([
        ...MH_HEAD,
        "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 NOTE <p>By the book &mdash; of Lhota</p>", "2 SOUR Baptisms of Lhota",
        "1 OCCU Mayor of the village (deputy before)", `2 DATE ${dates}`, ...(cited ? ["1 SOUR @S1@"] : []), `1 _UID ${JAN_UID}`, "1 RIN MH:I1",
        "0 @I2@ INDI", "1 NAME Anna /Lhotáková/", "1 SEX F", "1 BIRT", "2 DATE 1845", ...(cited ? ["1 SOUR @S2@"] : []), `1 _UID ${ANNA_UID}`, "1 RIN MH:I2",
        "0 @I3@ INDI", "1 NAME Petr /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 1871", ...(cited ? ["1 SOUR @S3@"] : []), "1 _UID 5F0C2A7E11D34C0B9A7711223344AA03", "1 RIN MH:I3",
        ...(cited ? [...site("S1", "Discovery"), ...site("S2", "Smart Matching"), "0 @S3@ SOUR", "1 AUTH A. Novak", "1 TITL Novak Web Site"] : []),
      ]);
    await w.ok(["intake", write(w, "prvni.ged", file("BET 1876 AND 1877", false)), "--lang", "en"], AGENT);
    const newer = write(w, "novejsi.ged", file("BET 24 DEC 1876 AND 23 NOV 1878", true));
    const r = await w.ok(["sync", newer, "--lang", "en"]);
    assert.doesNotMatch(r.out, /By the book/, "the note is the research's own");
    assert.doesNotMatch(r.out, /: new — /, "the post is no second one");
    assert.match(r.out, /occupation differs.*(pick|propose)/);
    await w.ok(["sync", newer, "--apply", "--lang", "en"]);
    assert.equal(open(w).list("source").filter((s) => (s as { title?: string }).title === "Novak Web Site").length, 2, "one source of the two alike, and the one with no words");
    const again = await w.ok(["sync", newer, "--again", "--lang", "en"]);
    assert.doesNotMatch(again.out, /source/, "all three cite theirs");
    assert.equal(again.out.match(/^ +\d+\. /gm)?.length, 1, "the date alone, until the user picks it");
  } finally {
    w.cleanup();
  }
});

// What the review of these changes found lost in silence, or put in the wrong place (2026-12-23).
test("a citation is known by its record, never by its source alone: other words of the page, another page, a source numbered anew are news; a new fact keeps the record the research has", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const cite = (page?: string, text?: string) => ["2 SOUR @S1@", ...(page ? [`3 PAGE ${page}`] : []), ...(text ? ["3 DATA", `4 TEXT ${text}`] : [])];
    const file = (birth: string[], more: string[] = [], title = "Baptisms of Lhota 1840-1850") =>
      ged([...MH_HEAD, "0 @I1@ INDI", "1 NAME Jan /Lhoták/", "1 SEX M", "1 BIRT", "2 DATE 12 MAR 1841", "2 PLAC Lhota", ...birth, ...more, `1 _UID ${JAN_UID}`, "1 RIN MH:I1", "0 @S1@ SOUR", `1 TITL ${title}`]);
    await w.ok(["intake", write(w, "prvni.ged", file([])), "--lang", "en"], AGENT);
    await w.ok(["source", "add", "Baptisms of Lhota", "--kind", "baptism", "--transcript", "Jan, son of Josef, a weaver", "--locator", "fol. 12v"]); // S0002
    const tree = open(w);
    tree.withTreeLock(() => {
      const s = tree.get<Source>("S0002")!;
      tree.put({ ...s, notes: [...s.notes, { at: "2026-01-01T00:00:00.000Z", by: "agent", text: "From MyHeritage: S1" }] }, { op: "source.update", targets: ["S0002"], summary: "note" });
      const p = tree.list<Person>("person")[0]!;
      tree.put({ ...p, events: p.events.map((e) => ({ ...e, citations: [...e.citations, { source: "S0002" }] })) }, { op: "person.update", targets: [p.id], summary: "cite" });
    });
    let n = 0;
    const sync = async (text: string, ...more: string[]) => (await w.ok(["sync", write(w, `s${++n}.ged`, text), "--lang", "en", ...more])).out;
    const known = cite("fol. 12v", "Jan, son of Josef, a weaver");
    assert.match(await sync(file(known)), /nothing new/);
    assert.match(await sync(file(cite("fol. 12v", "Marginal note of 1866: Jan married Anna in Brno"))), /a source:/, "the same page, other words");
    assert.match(await sync(file(cite("fol. 99", "Baptisms of Lhota: Jan godfather of Marie 1870"))), /a source:/, "another page, the book's title in the words");
    assert.match(await sync(file([], ["1 DEAT", "2 DATE 1901", ...cite()], "Gravestones of Vienna")), /a source: “Gravestones/, "its number another source's now");
    // a new fact of the record the research has: it cites the research's source; two new pages: both cited, the new
    // source at the first of them
    await sync(file([...known, ...cite("fol. 40", "Jan godfather"), ...cite("fol. 41", "Jan witness")], ["1 OCCU weaver", ...known]), "--apply");
    const facts = () => people(w)[0]!.events.map((e) => [e.kind, ...e.citations.filter((c) => c.source !== "S0001").map((c) => `${c.source} ${c.locator ?? ""}`.trim())]);
    const book = open(w).list<Source>("source").find((s) => s.title === "Baptisms of Lhota 1840-1850")!;
    assert.equal(book.locator, "fol. 40");
    const had = [["BIRT", "S0002", `${book.id} fol. 40`, `${book.id} fol. 41`], ["OCCU", "S0002 fol. 12v"]];
    assert.deepEqual(facts(), had);
    // a third page later, taken back again: the two before it stay
    const third = await sync(file([...known, ...cite("fol. 40", "Jan godfather"), ...cite("fol. 77", "Jan buys a house")]), "--apply");
    assert.equal(facts()[0]!.length, 5, "the third page cited too");
    await w.ok(["sync", "undo", /strom sync undo (I\d+)/.exec(third)![1]!, "--lang", "en"]);
    assert.deepEqual(facts(), had);
  } finally {
    w.cleanup();
  }
});

test("a person whose name and birth were corrected in the other program is the same person by their ID; of two events of a name the citation goes to the one of its words", opts, async () => {
  const w = new World();
  try {
    await w.withTree("Lhotákovi");
    const file = (name: string, born: string, cited: string[] = []) =>
      ged([...MH_HEAD, "0 @I1@ INDI", `1 NAME ${name}`, "1 SEX M", "1 BIRT", `2 DATE ${born}`, "1 EVEN Bees", "2 TYPE Hobbies", "1 EVEN Fishing", "2 TYPE Hobbies", ...cited, `1 _UID ${JAN_UID}`, "1 RIN MH:I1", ...(cited.length ? ["0 @S1@ SOUR", "1 TITL Club of anglers"] : [])]);
    await w.ok(["intake", write(w, "prvni.ged", file("Jan /Lhoták/", "1841")), "--lang", "en"], AGENT);
    const r = await w.ok(["sync", write(w, "opraveny.ged", file("Johann /Müller/", "1851")), "--lang", "en"]);
    assert.doesNotMatch(r.out, /new person/);
    assert.match(r.out, /birth differs.*(pick|propose)/);
    await w.ok(["sync", write(w, "klub.ged", file("Jan /Lhoták/", "1841", ["2 SOUR @S1@", "3 PAGE p. 3"])), "--apply", "--lang", "en"]);
    const cited = people(w)[0]!.events.filter((e) => e.citations.some((c) => c.locator === "p. 3")).map((e) => e.value);
    assert.deepEqual(cited, ["Fishing"]);
  } finally {
    w.cleanup();
  }
});
