// Build the recipe book.
//
// Reads every .cook file in recipes/, parses it with the official Cooklang
// parser, and writes dist/ = site/ + data/recipes.json.
//
//   npm run build          build into dist/
//   npm run check          parse only; fail on any error (used in CI)

import { Parser } from "@cooklang/cooklang";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const recipesDir = path.join(root, "recipes");
const siteDir = path.join(root, "site");
const outDir = path.join(root, "dist");
const checkOnly = process.argv.includes("--check");

const parser = new Parser();

// ---- helpers -------------------------------------------------------------

const slugify = (s) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

function num(n) {
  if (!n) return null;
  if (n.type === "regular") return n.value;
  if (n.type === "fraction") {
    const { whole, num, den } = n.value;
    return whole + num / den;
  }
  return null;
}

// Turn a Cooklang quantity into something simple for the browser:
// { kind: "number", value, unit, scalable } | { kind: "range", from, to, ... }
// | { kind: "text", text, unit }
function quantity(q) {
  if (!q || !q.value) return null;
  const v = q.value;
  const base = { unit: q.unit ?? null, scalable: !!q.scalable };
  if (v.type === "number") return { kind: "number", value: num(v.value), ...base };
  if (v.type === "range")
    return { kind: "range", from: num(v.value.start), to: num(v.value.end), ...base };
  if (v.type === "text") return { kind: "text", text: v.value, ...base };
  return null;
}

function minutes(time) {
  if (time == null) return null;
  if (typeof time === "number") return time;
  if (typeof time === "object") {
    const p = time.prep_time ?? time.prep ?? 0;
    const c = time.cook_time ?? time.cook ?? 0;
    return p + c || null;
  }
  return null;
}

function parseRecipe(file) {
  const text = fs.readFileSync(path.join(recipesDir, file), "utf8");
  const { recipe, metadata, report } = parser.parse(text);
  // The report comes as coloured HTML; turn it back into plain text.
  const problems = String(report ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\[playground\]/g, file)
    .trim();
  // Errors fail the build. So does broken front matter, which would
  // otherwise silently drop the title, servings and tags.
  const hasError = /^Error:/m.test(problems) || /frontmatter/i.test(problems);

  const title = metadata.title || file.replace(/\.cook$/, "");
  const ingredients = recipe.ingredients.map((i) => ({
    name: i.alias || i.name,
    note: i.note,
    optional: (i.modifiers || "").includes("OPT"),
    // References (e.g. @&onion) point back at an earlier definition and
    // should not be listed twice.
    listed: !i.reference && i.relation?.relation?.type !== "reference",
    qty: quantity(i.quantity),
  }));
  const cookware = recipe.cookware.map((c) => ({
    name: c.alias || c.name,
    note: c.note,
    optional: (c.modifiers || "").includes("OPT"),
    listed: c.relation?.type !== "reference",
  }));
  const timers = recipe.timers.map((t) => ({ name: t.name, qty: quantity(t.quantity) }));
  // Quantities written in plain text, e.g. "200°C" or "5mm".
  const inline = (recipe.inline_quantities ?? []).map(quantity);

  // Sections -> blocks of steps and notes.
  const sections = recipe.sections.map((s) => ({
    name: s.name,
    content: s.content.map((c) =>
      c.type === "text"
        ? { type: "note", text: c.value }
        : { type: "step", number: c.value.number, items: c.value.items },
    ),
  }));

  const list = (v) => (v == null ? [] : (Array.isArray(v) ? v : [v])).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const tags = list(metadata.tags);
  const diet = list(metadata.diet);
  const marks = new Set([...tags, ...diet]);
  const vegan = marks.has("vegan");
  const vegetarian = vegan || marks.has("vegetarian");
  const veganOption = !vegan && (marks.has("vegan-option") || marks.has("vegan option"));

  return {
    file,
    slug: slugify(title),
    title,
    description: metadata.description ?? null,
    tags,
    diet,
    vegetarian,
    vegan,
    veganOption,
    servings: typeof metadata.servings === "number" ? metadata.servings : null,
    minutes: minutes(metadata.time),
    author: metadata.author?.name ?? null,
    source: metadata.source ?? null,
    course: list(metadata.course),
    cuisine: metadata.cuisine ?? null,
    difficulty: metadata.difficulty ?? null,
    ingredients,
    cookware,
    timers,
    inline,
    sections,
    problems: problems || null,
    hasError,
  };
}

// ---- main ----------------------------------------------------------------

const files = fs
  .readdirSync(recipesDir)
  .filter((f) => f.endsWith(".cook"))
  .sort((a, b) => a.localeCompare(b));

let failed = false;
const recipes = [];
for (const file of files) {
  let r;
  try {
    r = parseRecipe(file);
  } catch (e) {
    console.error(`✗ ${file}: ${e.message}`);
    failed = true;
    continue;
  }
  if (r.problems) console.warn(`! ${file}:\n${r.problems}`);
  if (r.hasError) failed = true;
  else console.log(`✓ ${file}`);
  const { problems, hasError, ...clean } = r;
  recipes.push(clean);
}

// Slugs must be unique so every recipe gets its own page.
const seen = new Map();
for (const r of recipes) {
  if (seen.has(r.slug)) {
    console.error(`✗ "${r.file}" and "${seen.get(r.slug)}" have the same title`);
    failed = true;
  }
  seen.set(r.slug, r.file);
}

recipes.sort((a, b) => a.title.localeCompare(b.title));

if (failed) {
  console.error("\nBuild failed: fix the recipes above.");
  process.exit(1);
}
console.log(`\n${recipes.length} recipe(s) parsed.`);
if (checkOnly) process.exit(0);

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(siteDir, outDir, { recursive: true });
fs.mkdirSync(path.join(outDir, "data"), { recursive: true });

const repo = process.env.GITHUB_REPOSITORY || "Euphrasiologist/recipes";
const branch = process.env.GITHUB_REF_NAME || "main";
fs.writeFileSync(
  path.join(outDir, "data", "recipes.json"),
  JSON.stringify({ built: new Date().toISOString(), repo, branch, recipes }, null, 1),
);
console.log(`Wrote ${path.relative(root, outDir)}/`);
