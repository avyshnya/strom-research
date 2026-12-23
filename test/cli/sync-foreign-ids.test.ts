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
import type { Family, Person } from "../../src/core/model.ts";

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
