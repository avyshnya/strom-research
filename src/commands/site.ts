// strom site status · next · number · entered · failed · compare · list — what of the research is on the family tree's web site (MyHeritage …)
// already and what is to be entered there by hand (core/site.ts).

import fs from "node:fs";
import { register } from "../cli/registry.ts";
import { lines, table, truncate } from "../cli/format.ts";
import { UsageError } from "../core/errors.ts";
import type { Family, Person, Source } from "../core/model.ts";
import { isNew, ownerSaid, readSite, siteCite, siteCompare, siteCount, siteEntered, siteFailed, siteLines, siteNamed, siteNext, siteNumber, type SiteFields, type SiteLine, type SiteStage, type SiteStand, type SiteState } from "../core/site.ts";
import { HOME_NAME } from "../core/labelkind.ts";
import type { Tree } from "../core/tree.ts";

const SAID: Record<SiteState, string> = { there: "there", new: "to enter", changed: "to change", sources: "to add the source", gone: "to take off" };
/** People listed at most, unless --all. */
const LISTED = 20;

const STAGE: Record<SiteStage, string> = { enter: "to enter", entered: "entered, no file of the site has said so yet", confirmed: "confirmed", none: "not to enter" };

function lineOf(l: SiteStand & { stage?: SiteStage; why?: string }): string[] {
  const was = l.state === "changed" ? `there: ${truncate(l.there || "(nothing)", 100)}` : "";
  return [`  ${l.key}`, l.kind, l.stage === "none" ? `not to enter: ${l.why}` : l.stage && l.state === "there" ? STAGE[l.stage] : SAID[l.state], l.status ?? "", truncate(l.said || "(nothing more)", 120), [was, l.add?.length ? `sources: ${l.add.join(", ")}` : ""].filter(Boolean).join(" · ")];
}

const byOwner = (all: readonly SiteLine[]) => {
  const out = new Map<string, SiteLine[]>();
  for (const l of all) out.set(l.owner, [...(out.get(l.owner) ?? []), l]);
  return out;
};

const countSaid = (ls: readonly SiteLine[]) => {
  const c = siteCount(ls);
  return c.left ? `${c.left} of ${c.all} not on the site as here` : `all ${c.all} on the site`;
};

const FIELD: Record<keyof SiteFields, string> = { date: "date", place: "place", house: "house", value: "text", label: "name of the fact" };

/** The members of a family in words, from "child P0003, partner P0001". */
const membersSaid = (tree: Tree, said: string) => said.split(", ").filter(Boolean).map((x) => { const [as, id] = x.split(" "); return `${as} ${ownerSaid(tree, id!)}`; });

/** How far a source can be trusted, in words: a memory is a source too, said to be one. */
const reliable = (s: Source | undefined) =>
  [s?.kind === "family-memory" ? "somebody's memory" : s?.kind === "family-tree" ? "somebody's family tree" : `${s?.form ?? "unknown"} record`, `${s?.information ?? "unknown"} information`].join(", ");

/** The surnames of a person or a couple, then their given names: where a long record speaks of them. */
function namesOf(tree: Tree, id: string): string[] {
  const r = tree.get<Person | Family>(id);
  const people = r?.type === "family" ? r.partners.map((p) => tree.get<Person>(p)) : [r];
  const names = people.flatMap((p) => p?.names ?? []);
  const surnames = names.map((n) => n.surname).filter(Boolean);
  return surnames.length ? surnames : names.map((n) => n.given.split(" ")[0]!);
}

/** What to do at the site for one thing, field by field. */
function toDo(tree: Tree, l: SiteLine): string[] {
  const head = `  ${l.key}  ${l.kind}${l.status ? ` (${l.status})` : ""}`;
  const why = l.because ? [`    why: ${l.because}`] : [];
  if (l.state === "gone") return [`${head}  take off: ${l.there || l.said}`, ...why];
  const out: string[] = [];
  if (l.kind === "FAMILY") {
    const [here, there] = [l.said, l.there ?? ""].map((x) => x.split(", ").filter(Boolean)) as [string[], string[]];
    const list = (word: string, xs: string[]) => (xs.length ? [`    ${word}: ${membersSaid(tree, xs.join(", ")).join("; ")}`] : []);
    out.push(`${head}  who belongs to the family`, ...list("there and right", here.filter((x) => there.includes(x))), ...list("add", here.filter((x) => !there.includes(x))), ...list("take out of the family (never delete the person)", there.filter((x) => !here.includes(x))));
  } else if (l.state === "changed" && l.fields && l.has) {
    out.push(`${head}  change`);
    for (const k of Object.keys(FIELD) as (keyof SiteFields)[])
      if ((l.fields[k] ?? "") !== (l.has[k] ?? "")) out.push(`    ${FIELD[k]}: ${l.has[k] || "(empty)"} → ${l.fields[k] || "(empty)"}`);
  } else if (l.state === "changed") out.push(`${head}  change`, `    ${l.there || "(empty)"} → ${l.said}`);
  else if (l.state === "sources") out.push(`${head}  there: ${l.said || "(nothing more)"} — add only the source`);
  else if (l.fields) out.push(`${head}  new`, ...(l.kind === "RESI" ? [`    no such kind on the site's list: an own one, named exactly «${HOME_NAME}»`] : []), ...(Object.keys(FIELD) as (keyof SiteFields)[]).filter((k) => l.fields![k]).map((k) => `    ${FIELD[k]}: ${l.fields![k]}`));
  else out.push(`${head}  new`, `    ${l.said}`);
  if (l.state === "changed") out.push(...why);
  const names = namesOf(tree, l.owner);
  for (const id of l.add ?? []) {
    const c = siteCite(tree, id, names);
    out.push(
      `    source ${id}, field by field:`,
      c.source ? `      source: choose “${c.source}”` : `      source: choose the one on the site's list for this, else make it: ${c.of}`,
      `      text: ${c.text}`,
      ...(c.page ? [`      page: ${c.page}`] : []),
      `      how reliable: ${c.quay} of 3 — ${reliable(tree.get<Source>(id))}`,
    );
  }
  return out;
}

const never = (tree: Tree) => !Object.keys(readSite(tree).marks).length;
const FIRST = "no file of the site read yet: strom site compare <its GEDCOM export> says what is there already";

register(
  {
    path: ["site", "status"],
    summary: "How much of the research is on the family tree's web site (MyHeritage …) and how much is to be entered there",
    group: "people",
    tree: true, quotes: true,
    examples: ["strom site status", "strom site status --json"],
    run(ctx) {
      const tree = ctx.tree();
      const all = siteLines(tree);
      const n = (s: SiteState) => all.filter((l) => l.state === s).length;
      const owners = byOwner(all.filter((l) => l.state !== "there"));
      const file = readSite(tree).file;
      const fresh = tree.list<Person>("person").filter((p) => !p.retracted && !p.mergedInto && isNew(p)).length;
      const at = (s: SiteStage) => all.filter((l) => l.stage === s).length;
      const stages = { enter: at("enter"), entered: at("entered"), confirmed: at("confirmed"), none: at("none") };
      const why = new Map<string, number>();
      for (const l of all) if (l.why) { const w = l.why.replace(/^not decided: .*/u, "not decided (an open hypothesis or conflict)").replace(/^tried \d+ times.*/su, "tried again and again"); why.set(w, (why.get(w) ?? 0) + 1); }
      const count = { there: n("there"), new: n("new"), changed: n("changed"), sources: n("sources"), gone: n("gone") };
      return {
        text: lines(
          never(tree) ? FIRST : undefined,
          `to enter: ${stages.enter} → entered: ${stages.entered} → confirmed: ${stages.confirmed}`,
          `not to enter: ${stages.none}${why.size ? ` — ${[...why].sort((a, b) => b[1] - a[1]).map(([w, x]) => `${x} ${w}`).join("; ")}` : ""}`,
          `not on the site as here: ${count.new} new · ${count.changed} changed · ${count.sources} without a source · ${count.gone} to take off, of ${[...owners.keys()].filter((o) => o.startsWith("P")).length} people and ${[...owners.keys()].filter((o) => o.startsWith("F")).length} families`,
          fresh ? `new people, with no number of the site yet (nobody there to compare with): ${fresh}` : undefined,
          file ? `the site's last file read: ${file.day ? `of ${file.day}` : file.at.slice(0, 10)}` : undefined,
        ),
        data: { ...count, new_people: fresh, stages, why: Object.fromEntries(why), owners: owners.size, ...(file ? { file } : {}) },
      };
    },
  },
  {
    path: ["site", "next"],
    summary: "The one person (or family) to enter on the family tree's web site now: which field, what stands there, what it is to be",
    group: "people",
    tree: true, quotes: true,
    description:
      "Nothing is to be chosen: strom says who is next and what of theirs. Each fact goes by its own status: proven, probable\n" +
      "or possible to the site with its sources (a memory too, said to be one), a lead never, nor what an open hypothesis or conflict is of; the research's value is the right one. The same one comes\n" +
      "again until it is said to be entered (strom site entered) or not to have worked (strom site failed).",
    examples: ["strom site next", "strom site next --json"],
    run(ctx) {
      const tree = ctx.tree();
      if (never(tree)) return { text: FIRST, data: { next: null } };
      const next = siteNext(tree);
      if (!next) return { text: "nothing is to be entered now (strom site status)", data: { next: null } };
      const page = (x: string) => (next.pages?.[x] ? ` (on the site ${next.pages[x].join(", ")})` : "");
      const relation = (next.add ?? []).map((a) => `${a.as} of ${a.of.map((x) => `${ownerSaid(tree, x)}${page(x)}`).join(" & ")}`);
      return {
        text: lines(
          `${ownerSaid(tree, next.owner)}${next.ids.length ? ` — on the site ${next.ids.join(", ")}` : ""}`,
          next.new ? "  a new person: the site has given them no number, there is nobody there to compare with" : undefined,
          next.add ? `  not on the site yet: add as ${relation.join("; ")}` : undefined,
          !next.add && next.pages ? `  whose pages: ${Object.keys(next.pages).map((x) => `${ownerSaid(tree, x)}${page(x)}`).join("; ")}` : undefined,
          ...next.lines.flatMap((l) => toDo(tree, l)),
          next.new && next.add ? `once they are there, their number first: strom site number ${next.owner} <the address of their page>` : undefined,
          `entered and looked at on the page: strom site entered ${next.lines.map((l) => l.key).join(" ")}`,
          `it did not work: strom site failed <E…|P….N|F…> --why "…"`,
          `after this one: ${next.left.things} things of ${next.left.owners} more`,
        ),
        data: { next: { ...next, lines: next.lines.map((l) => ({ ...l, todo: toDo(tree, l).map((x) => x.trim()) })) } },
      };
    },
  },
  {
    path: ["site", "failed"],
    summary: "Say what could not be entered on the family tree's web site, with why",
    group: "people",
    tree: true,
    writes: true,
    description: "It is tried again after the rest; twice in vain, and strom hands it out no more until the research has another value.",
    args: [{ name: "what", description: "facts (E…), names (P….N), families (F…) or whole people (P…)", required: true, variadic: true }],
    options: [{ name: "why", type: "string", value: "text", description: "what happened" }],
    examples: ['strom site failed E0001 --why "the site takes no such date"'],
    run(ctx, { args, opts }) {
      const why = typeof opts.why === "string" ? opts.why.trim() : "";
      if (!why) throw new UsageError("say what happened: --why \"…\"", { code: "reason.missing" });
      const failed = siteFailed(ctx.tree(), args, why);
      return { text: failed.length ? table(failed.map(lineOf)) : "none of it was to be entered", data: { items: failed } };
    },
  },
  {
    path: ["site", "list"],
    summary: "What is to be entered, changed or taken off on the family tree's web site, person by person",
    group: "people",
    tree: true, quotes: true,
    description:
      "A thing is on the site as here when a file of the site had it or somebody said it was entered (strom site\n" +
      "entered) — and nothing of it changed in the research since: another value, a source found later or the thing\n" +
      "taken back puts it on the list by itself. How sure the research is of it stands\n" +
      "beside it: a lead is no fact to enter. Named people, families or facts: all of theirs, with what is there.",
    args: [{ name: "what", description: "people (P…), families (F…), facts (E…) or names (P….N); none: everything that is left", variadic: true }],
    options: [{ name: "all", type: "boolean", description: `every person that is left, not the first ${LISTED}` }],
    examples: ["strom site list", "strom site list P0001", "strom site list --all --json"],
    run(ctx, { args, opts }) {
      const tree = ctx.tree();
      const some = args.length ? siteNamed(tree, args, true) : siteLines(tree).filter((l) => l.state !== "there");
      const owners = [...byOwner(some)];
      const shown = args.length || opts.all || ctx.json ? owners : owners.slice(0, LISTED);
      return {
        text: lines(
          never(tree) ? FIRST : undefined,
          ...(shown.length ? shown.flatMap(([id, ls]) => [`${ownerSaid(tree, id)}: ${countSaid(args.length ? ls : siteLines(tree, [tree.get<Person | Family>(id)!]))}`, table(ls.map(lineOf))]) : ["everything is on the site"]),
          shown.length < owners.length ? `… ${owners.length - shown.length} more: strom site list --all` : undefined,
          shown.length ? "entered there: strom site entered <E…|P….N|F…|P…>" : undefined,
        ),
        data: { items: shown.flatMap(([, ls]) => ls), left: owners.length },
      };
    },
  },
  {
    path: ["site", "entered"],
    summary: "Say what was entered on the family tree's web site (or taken off there): right after it was done",
    group: "people",
    tree: true,
    writes: true,
    description:
      "Each with the value and the sources it has in the research now: say it only of what the site has whole. A person\n" +
      "(P…): their names and facts (a marriage: its E…, who belongs to a family: F…). A thing taken back in the research: taken off the site. The next file of the site\n" +
      "checks it (strom site compare).",
    args: [{ name: "what", description: "facts (E…), names (P….N), families (F…: who belongs to them) or whole people (P…)", required: true, variadic: true }],
    examples: ["strom site entered E0001", "strom site entered P0001"],
    run(ctx, { args }) {
      const tree = ctx.tree();
      const r = siteEntered(tree, args);
      const say = (word: string, ls: SiteLine[]) => ls.map((l) => `${l.key} (${l.owner}): ${word} — ${truncate(l.said || l.kind, 120)}`);
      return {
        text: lines(...say("on the site", r.entered), ...say("taken off the site", r.removed), r.same.length ? `on the site already: ${r.same.map((l) => l.key).join(", ")}` : undefined),
        data: { entered: r.entered, removed: r.removed, same: r.same.map((l) => l.key) },
      };
    },
  },
  {
    path: ["site", "number"],
    summary: "Write down the number the web site gave a person entered there: they are known by it from then on",
    group: "people",
    tree: true,
    writes: true,
    description:
      "Somebody the research found itself has no number of the site. Right after they were entered there: the address of\n" +
      "their page, or the number of the site's file (I…). Without it strom takes no word that they were entered, and\n" +
      "never looks for them by their name.",
    args: [
      { name: "person", description: "the person (P…)", required: true },
      { name: "number", description: "the address of their page on the site, or I… of its file", required: true },
    ],
    examples: ["strom site number P0004 I501245"],
    run(ctx, { args }) {
      const tree = ctx.tree();
      const r = siteNumber(tree, args[0]!, args[1]!);
      return { text: `${ownerSaid(tree, r.person)}: ${r.number} on the site`, data: r };
    },
  },
  {
    path: ["site", "compare"],
    summary: "A fresh file exported from the family tree's web site against the research: what is there, what is not",
    group: "people",
    tree: true,
    writes: true,
    description:
      "Marks what of the research the file has; what somebody said to be entered and a file of a later day has not is to be\n" +
      "entered again (a file of the same day only says so; --fresh: it was made after the last entering). Of\n" +
      "the records only the site's own ID of a person is kept, so that nobody is made twice; what the site has and\n" +
      "the research has not comes in with strom sync.",
    args: [{ name: "file", description: "the GEDCOM file the site exported (the whole tree)", required: true }],
    options: [
      { name: "fresh", type: "boolean", description: "the file was exported after the last thing was entered there" },
      { name: "by-name", type: "boolean", description: "this once: people the site has under a number nobody wrote down, by their name, birth and a relative; their number is kept" },
    ],
    examples: ["strom site compare family.ged", "strom site compare family.ged --fresh"],
    run(ctx, { args, opts }) {
      const tree = ctx.tree();
      const file = ctx.resolvePath(args[0]!);
      if (!fs.existsSync(file)) throw new UsageError(`there is no file ${args[0]}`, { code: "tree.empty", params: { file: args[0]! } });
      const r = siteCompare(tree, file, { fresh: !!opts.fresh, byName: !!opts["by-name"] });
      return {
        text: lines(
          `${r.day ? `the site's file of ${r.day}` : "the site's file"}: ${r.people.file} people, ${r.people.found} of them the research's; ${r.people.absent} people of the research are not in it${r.people.new ? ` (${r.people.new} new, with no number of the site)` : ""}`,
          r.strangers.length ? `${r.strangers.length} people are on the site and not in the research — add them there first: ${r.strangers.map((x) => `${x.name || "?"} (${x.id})`).join(", ")}` : undefined,
          `${r.confirmed} things are on the site as here`,
          r.unseen.length ? `${r.unseen.length} said to be entered ${r.decided ? "are not there — to be entered again" : "are not in it (a file of the same day: exported after the entering, add --fresh)"}:` : undefined,
          r.unseen.length ? table(r.unseen.map(lineOf)) : undefined,
          "what is left: strom site list",
        ),
        data: { ...r },
      };
    },
  },
);
