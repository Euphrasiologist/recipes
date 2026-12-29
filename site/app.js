// Our Recipe Book: renders data/recipes.json (built from the .cook files)
// into a two-page parchment spread. Routes:
//   #/                 title page + contents   (?tag=…&q=… to filter)
//   #/r/<slug>         a recipe

const verso = document.getElementById("verso");
const recto = document.getElementById("recto");
const colophon = document.getElementById("colophon");

let book = { recipes: [], repo: "Euphrasiologist/recipes", branch: "main" };
const servingsBySlug = new Map();
let lastRoute = "";

// ---------------------------------------------------------------- helpers

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function roman(n) {
  const map = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

const METRIC = new Set(["g", "kg", "mg", "ml", "l", "cl", "dl", "gram", "grams", "litre", "litres", "liter", "liters"]);
const FRACTIONS = [[0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [3 / 8, "⅜"], [1 / 2, "½"], [5 / 8, "⅝"], [2 / 3, "⅔"], [3 / 4, "¾"], [7 / 8, "⅞"], [1, ""]];

function fmtNumber(x, unit) {
  if (x == null || Number.isNaN(x)) return "";
  if (METRIC.has((unit || "").toLowerCase())) {
    if (x >= 100) return String(Math.round(x / 5) * 5);
    if (x >= 10) return String(Math.round(x));
    return String(Math.round(x * 10) / 10);
  }
  let whole = Math.floor(x);
  const frac = x - whole;
  for (const [v, glyph] of FRACTIONS) {
    if (Math.abs(frac - v) < 0.04) {
      if (v === 1) { whole += 1; return String(whole); }
      if (!glyph) return String(whole);
      return whole ? `${whole}${glyph}` : glyph;
    }
  }
  return String(Math.round(x * 10) / 10);
}

function fmtQty(q, factor = 1) {
  if (!q) return "";
  const f = q.scalable ? factor : 1;
  let n = "";
  if (q.kind === "number") n = fmtNumber(q.value * f, q.unit);
  else if (q.kind === "range") n = `${fmtNumber(q.from * f, q.unit)}–${fmtNumber(q.to * f, q.unit)}`;
  else if (q.kind === "text") n = q.text;
  return [n, q.unit].filter(Boolean).join(" ");
}

function fmtMinutes(m) {
  if (!m) return "";
  const h = Math.floor(m / 60), min = Math.round(m % 60);
  const parts = [];
  if (h) parts.push(`${h} hour${h > 1 ? "s" : ""}`);
  if (min) parts.push(`${min} min`);
  return parts.join(" ");
}

function timerSeconds(q) {
  if (!q) return null;
  const v = q.kind === "range" ? q.to : q.value;
  if (typeof v !== "number") return null;
  const u = (q.unit || "minutes").toLowerCase();
  if (/^s/.test(u)) return v;
  if (/^h/.test(u)) return v * 3600;
  if (/^d/.test(u)) return v * 86400;
  return v * 60;
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [p, qs] = raw.split("?");
  const parts = (p || "").split("/").filter(Boolean).map(decodeURIComponent);
  return { parts, params: new URLSearchParams(qs || "") };
}

const fleuron = (g = "❦") => `<div class="fleuron" aria-hidden="true">${g}</div>`;
const folio = (num, head) =>
  `<footer class="folio"><span class="num">${esc(num)}</span><span>${esc(head || "")}</span></footer>`;

function paint(versoHTML, rectoHTML, animate = true) {
  verso.innerHTML = versoHTML;
  recto.innerHTML = rectoHTML;
  if (animate) {
    for (const p of [verso, recto]) {
      p.classList.remove("inking");
      void p.offsetWidth;
      p.classList.add("inking");
    }
  }
}

const allTags = () => [...new Set(book.recipes.flatMap((r) => r.tags))].sort();

// ---------------------------------------------------------------- title page + contents

// Little roundels for the diet marks, as on an old menu card.
function dietMarks(r) {
  const out = [];
  if (r.vegan) out.push(`<span class="diet vg" title="Vegan">VG</span>`);
  else if (r.vegetarian) out.push(`<span class="diet v" title="Vegetarian">V</span>`);
  if (r.veganOption) out.push(`<span class="diet vg opt" title="Can be made vegan">VG</span>`);
  return out.join("");
}

const COURSES = ["breakfast", "lunch", "dinner"];
const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());

function matches(r, { tag, q, diet }) {
  if (tag && !r.tags.includes(tag)) return false;
  if (diet === "vegetarian" && !r.vegetarian) return false;
  if (diet === "vegan" && !(r.vegan || r.veganOption)) return false;
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [r.title, r.description, ...r.tags, ...r.course, ...r.diet, ...r.ingredients.map((i) => i.name)]
    .join(" ").toLowerCase().includes(needle);
}

function contentsList(filters) {
  const all = book.recipes.map((r, i) => ({ r, page: 2 * i + 1 }));
  const shown = all.filter(({ r }) => matches(r, filters));
  const filtering = filters.tag || filters.q.trim() || filters.diet;

  // Breakfast, lunch, dinner first; then any other course (pudding, …); then the rest.
  const others = [...new Set(book.recipes.flatMap((r) => r.course))].filter((c) => !COURSES.includes(c)).sort();
  const groups = [...COURSES, ...others].map((c) => ({
    name: titleCase(c),
    items: shown.filter(({ r }) => r.course.includes(c)),
  }));
  groups.push({ name: "Sundries", items: shown.filter(({ r }) => !r.course.length) });

  const entry = ({ r, page }) => `
    <li><a href="#/r/${encodeURIComponent(r.slug)}">
      <span class="t">${esc(r.title)}${dietMarks(r)}</span><span class="dots"></span><span class="pg">${page}</span></a>
      ${r.description ? `<p class="blurb">${esc(r.description)}${r.minutes ? ` · ${esc(fmtMinutes(r.minutes))}` : ""}</p>` : ""}
    </li>`;

  const body = groups
    .filter((g) => g.items.length || (!filtering && COURSES.includes(g.name.toLowerCase())))
    .map((g) => `
      <section class="course">
        <h3>${esc(g.name)}</h3>
        ${g.items.length ? `<ol class="toc">${g.items.map(entry).join("")}</ol>` : `<p class="none">Nothing written here yet.</p>`}
      </section>`)
    .join("");

  const count = filtering ? `<p class="found">${shown.length} of ${all.length} recipe${all.length === 1 ? "" : "s"}</p>` : "";
  if (!shown.length) return `${count}<p class="empty">No recipe in this book answers to that.</p>`;
  return count + body;
}

function renderIndex(params, animate) {
  const filters = { tag: params.get("tag") || "", q: params.get("q") || "", diet: params.get("diet") || "" };
  const n = book.recipes.length;
  const tags = allTags();

  const v = `
    <div class="title-page">
      <img class="knot-band" src="knots/band.svg" alt="" aria-hidden="true">
      <p class="kicker">being a collection of</p>
      <h1>Our Recipe Book</h1>
      <p class="sub">Receipts tried, tasted &amp; set down for keeping</p>
      <div class="medallion" aria-hidden="true">
        <img class="knot-ring" src="knots/ring.svg" alt="">
        <img class="knot-heart" src="knots/triquetra.svg" alt="">
      </div>
      ${tags.length ? `
        <h3>Index of subjects</h3>
        <ul class="tags">${tags
          .map((t) => `<li><button class="tag" data-tag="${esc(t)}" aria-pressed="${t === filters.tag}">${esc(t)}</button></li>`)
          .join("")}</ul>` : ""}
      <img class="knot-band flip" src="knots/band.svg" alt="" aria-hidden="true">
    </div>
    ${folio("i", `${n} recipe${n === 1 ? "" : "s"}`)}`;

  const r = `
    <img class="knot-corner tl" src="knots/corner.svg" alt="" aria-hidden="true">
    <img class="knot-corner tr" src="knots/corner.svg" alt="" aria-hidden="true">
    <h2>Contents</h2>
    <div class="finder">
      <input class="search" id="search" type="search" placeholder="Seek a dish or an ingredient…" value="${esc(filters.q)}" aria-label="Search recipes">
      <div class="diet-filter" role="group" aria-label="Diet">
        ${[["", "All recipes"], ["vegetarian", "Vegetarian"], ["vegan", "Vegan"]]
          .map(([d, label]) => `<button class="tag" data-diet="${d}" aria-pressed="${d === filters.diet}">${
            d === "vegetarian" ? `<span class="diet v">V</span>` : d === "vegan" ? `<span class="diet vg">VG</span>` : ""}${label}</button>`)
          .join("")}
      </div>
    </div>
    <div id="contents">${contentsList(filters)}</div>
    <p class="legend"><span class="diet v">V</span> vegetarian <span class="diet vg">VG</span> vegan <span class="diet vg opt">VG</span> can be made vegan</p>
    ${folio("ii", "Contents")}`;

  paint(v, r, animate);

  const hashFor = (f) => {
    const p = new URLSearchParams();
    if (f.tag) p.set("tag", f.tag);
    if (f.diet) p.set("diet", f.diet);
    if (f.q) p.set("q", f.q);
    return `#/${p.size ? "?" + p : ""}`;
  };
  const search = document.getElementById("search");
  search.addEventListener("input", () => {
    filters.q = search.value;
    history.replaceState(null, "", hashFor(filters));
    lastRoute = location.hash;
    document.getElementById("contents").innerHTML = contentsList(filters);
  });
  verso.querySelectorAll(".tag[data-tag]").forEach((b) =>
    b.addEventListener("click", () => {
      location.hash = hashFor({ ...filters, q: search.value, tag: b.dataset.tag === filters.tag ? "" : b.dataset.tag });
    }),
  );
  recto.querySelectorAll(".tag[data-diet]").forEach((b) =>
    b.addEventListener("click", () => {
      location.hash = hashFor({ ...filters, q: search.value, diet: b.dataset.diet });
    }),
  );
}

// ---------------------------------------------------------------- a recipe

// The same ingredient used at several stages becomes one line in the list.
// Amounts in the same unit are added; different units are shown as "1 tbsp + 2 tsp".
function combineIngredients(list) {
  const byName = new Map();
  for (const ing of list) {
    const key = ing.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, { name: ing.name, qtys: [], notes: [], unmeasured: 0 });
    const line = byName.get(key);
    if (ing.note && !line.notes.includes(ing.note)) line.notes.push(ing.note);
    if (!ing.qty) { line.unmeasured++; continue; }
    const q = { ...ing.qty };
    if (q.kind === "number") { q.from = q.to = q.value; }
    const same = q.kind !== "text" && line.qtys.find((x) =>
      x.kind !== "text" && x.scalable === q.scalable && (x.unit || "").toLowerCase() === (q.unit || "").toLowerCase());
    if (!same) { line.qtys.push(q); continue; }
    same.from += q.from;
    same.to += q.to;
    same.value = same.from;
    if (q.kind === "range") same.kind = "range";
  }
  return [...byName.values()].map((l) => {
    // Measured in one step, "to taste" in another.
    if (l.qtys.length && l.unmeasured) l.notes.push("plus extra");
    return l;
  });
}

function plural(name) {
  if (/s$/i.test(name)) return name;
  if (/leaf$/i.test(name)) return name.replace(/f$/i, "ves");
  if (/(tomato|potato|x|ch|sh)$/i.test(name)) return `${name}es`;
  if (/[^aeiou]y$/i.test(name)) return name.replace(/y$/i, "ies");
  return `${name}s`;
}

function ingredientLine(line, factor) {
  const amt = line.qtys.map((q) => fmtQty(q, factor)).filter(Boolean).join(" + ");
  // Things counted rather than measured: "1 lemon", "2 lemons".
  const [q] = line.qtys;
  const counted = line.qtys.length === 1 && !q.unit && q.kind !== "text";
  const name = counted && q.to * (q.scalable ? factor : 1) > 1 ? plural(line.name) : line.name;
  return `<li>${amt ? `<span class="amt">${esc(amt)}</span> ` : ""}${esc(name)}${
    line.notes.length ? `<span class="note">, ${esc(line.notes.join("; "))}</span>` : ""}</li>`;
}

function stepHTML(items, r, factor) {
  return items
    .map((it) => {
      if (it.type === "text") return esc(it.value);
      if (it.type === "ingredient") {
        const ing = r.ingredients[it.index];
        if (!ing) return "";
        const amt = fmtQty(ing.qty, factor);
        return `<span class="ing">${esc(ing.name)}${amt ? `<span class="amt">${esc(amt)}</span>` : ""}</span>`;
      }
      if (it.type === "cookware") {
        const c = r.cookware[it.index];
        return c ? `<span class="tool">${esc(c.name)}</span>` : "";
      }
      if (it.type === "timer") {
        const t = r.timers[it.index];
        if (!t) return "";
        const label = fmtQty(t.qty) || t.name || "timer";
        const secs = timerSeconds(t.qty);
        return secs
          ? `<button class="timer" data-secs="${secs}" data-label="${esc(t.name || label)}" title="Start a ${esc(label)} timer">${esc(label)}</button>`
          : `<em>${esc(label)}</em>`;
      }
      if (it.type === "inlineQuantity") {
        const q = r.inline?.[it.index];
        // "200°C" and "5mm" read better without the space; "2 cm" style units keep it.
        return q ? esc(fmtQty(q).replace(/^([\d.,½¼¾⅓⅔⅛⅜⅝⅞–-]+) (°\w|mm|cm|m)$/, "$1$2")) : "";
      }
      return esc(it.value ?? "");
    })
    .join("");
}

function renderRecipe(slug, animate) {
  const idx = book.recipes.findIndex((r) => r.slug === slug);
  if (idx < 0) return renderMissing();
  const r = book.recipes[idx];
  const base = r.servings;
  const serves = servingsBySlug.get(slug) ?? base;
  const factor = base ? serves / base : 1;
  const prev = book.recipes[idx - 1], next = book.recipes[idx + 1];
  const page = 2 * idx + 1;

  const listed = r.ingredients.filter((i) => i.listed);
  const main = listed.filter((i) => !i.optional);
  const optional = listed.filter((i) => i.optional);
  const tools = r.cookware.filter((c) => c.listed);

  const v = `
    <a class="back" href="#/">← Contents</a>
    <p class="kicker">Recipe the ${esc(roman(idx + 1))}</p>
    <h1>${esc(r.title)}</h1>
    ${fleuron()}
    ${r.description ? `<p class="lede">${esc(r.description)}</p>` : ""}
    <div class="meta">
      ${dietMarks(r) ? `<span class="diet-line">${dietMarks(r)}</span>` : ""}
      ${r.minutes ? `<span><span class="label">Time:</span> ${esc(fmtMinutes(r.minutes))}</span>` : ""}
      ${base ? `
        <span class="serves"><span class="label">Serves</span>
          <button class="stepper" data-d="-1" aria-label="Fewer servings" ${serves <= 1 ? "disabled" : ""}>−</button>
          <output aria-live="polite">${serves}</output>
          <button class="stepper" data-d="1" aria-label="More servings">+</button>
          ${serves !== base ? `<button class="reset">as written (${base})</button>` : ""}
        </span>` : ""}
    </div>
    ${r.source || r.author ? `<p class="provenance">${r.author ? `By ${esc(r.author)}` : ""}${r.author && r.source ? " · " : ""}${
      r.source ? (r.source.url ? `<a href="${esc(r.source.url)}" target="_blank" rel="noopener">${esc(r.source.name || "Source")}</a>` : esc(r.source.name)) : ""}</p>` : ""}
    ${r.tags.length ? `<ul class="tags recipe-tags">${r.tags.map((t) => `<li><a class="tag" href="#/?tag=${encodeURIComponent(t)}">${esc(t)}</a></li>`).join("")}</ul>` : ""}

    <h2>Ingredients</h2>
    <ul class="ingredients">${combineIngredients(main).map((i) => ingredientLine(i, factor)).join("")}</ul>
    ${optional.length ? `<h3>To serve, if you like</h3><ul class="ingredients">${combineIngredients(optional).map((i) => ingredientLine(i, factor)).join("")}</ul>` : ""}
    ${tools.length ? `<h3>You will need</h3><ul class="ingredients">${tools.map((c) => `<li>${esc(c.name)}${c.note ? `<span class="note">, ${esc(c.note)}</span>` : ""}</li>`).join("")}</ul>` : ""}
    ${folio(page, r.title)}`;

  const method = r.sections
    .map((s) => `
      ${s.name ? `<h3 class="section-name">${esc(s.name)}</h3>` : ""}
      ${s.content
        .map((c) =>
          c.type === "note"
            ? `<p class="note-block">${esc(c.text)}</p>`
            : `<div class="step"><span class="n">${c.number}</span><p style="margin:0">${stepHTML(c.items, r, factor)}</p></div>`,
        )
        .join("")}`)
    .join("");

  const editURL = `https://github.com/${book.repo}/edit/${book.branch}/recipes/${encodeURIComponent(r.file)}`;
  const rp = `
    <h2>Method</h2>
    ${fleuron("❧")}
    ${method}
    ${fleuron("✥")}
    <nav class="page-nav">
      <span>${prev ? `<a href="#/r/${encodeURIComponent(prev.slug)}">← ${esc(prev.title)}</a>` : ""}</span>
      <span><a href="#/">Contents</a></span>
      <span>${next ? `<a href="#/r/${encodeURIComponent(next.slug)}">${esc(next.title)} →</a>` : ""}</span>
    </nav>
    <p class="amend"><a href="${esc(editURL)}" target="_blank" rel="noopener">✎ Amend this recipe</a></p>
    ${folio(page + 1, "Method")}`;

  paint(v, rp, animate);
  document.title = `${r.title} · Our Recipe Book`;

  verso.querySelectorAll(".stepper").forEach((b) =>
    b.addEventListener("click", () => {
      servingsBySlug.set(slug, Math.max(1, serves + Number(b.dataset.d)));
      renderRecipe(slug, false);
      verso.querySelector(`.stepper[data-d="${b.dataset.d}"]`)?.focus();
    }),
  );
  verso.querySelector(".reset")?.addEventListener("click", () => {
    servingsBySlug.delete(slug);
    renderRecipe(slug, false);
  });
}

function renderMissing() {
  paint(
    `<h1>A Torn Leaf</h1>${fleuron()}<p class="lede">This page seems to have been torn from the book. Perhaps the recipe was renamed.</p>${folio("?", "")}`,
    `<h2>Turn back</h2>${fleuron("❧")}<p style="text-align:center"><a href="#/">Return to the contents</a></p>${folio("?", "")}`,
  );
}

// ---------------------------------------------------------------- timers

const timers = [];
const timerBox = document.getElementById("timers");
let tick = null;

function chime() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = [880, 660, 880][i];
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.32);
    });
  } catch { /* no audio */ }
}

const clock = (s) => {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
};

function drawTimers() {
  const now = Date.now();
  for (const t of timers) {
    if (!t.done && now >= t.end) { t.done = true; chime(); }
  }
  timerBox.hidden = !timers.length;
  timerBox.innerHTML = timers
    .map((t) => `
      <div class="t ${t.done ? "done" : ""}">
        <span class="clock">${t.done ? "Done" : clock((t.end - now) / 1000)}</span>
        <span class="what">${esc(t.label)}</span>
        <button data-id="${t.id}" aria-label="Dismiss timer">×</button>
      </div>`)
    .join("");
  if (!timers.length) { clearInterval(tick); tick = null; }
}

timerBox.addEventListener("click", (e) => {
  const id = e.target.closest("button")?.dataset.id;
  if (!id) return;
  timers.splice(timers.findIndex((t) => String(t.id) === id), 1);
  drawTimers();
});

document.addEventListener("click", (e) => {
  const b = e.target.closest(".timer");
  if (!b) return;
  const r = book.recipes.find((x) => location.hash.includes(x.slug));
  timers.push({
    id: Date.now(),
    label: `${b.dataset.label}${r ? ` · ${r.title}` : ""}`,
    end: Date.now() + Number(b.dataset.secs) * 1000,
    done: false,
  });
  drawTimers();
  tick ??= setInterval(drawTimers, 500);
});

// ---------------------------------------------------------------- routing

function route() {
  const { parts, params } = parseHash();
  const pathOnly = location.hash.split("?")[0];
  const animate = pathOnly !== lastRoute.split("?")[0];
  lastRoute = location.hash;
  if (animate) window.scrollTo({ top: 0 });
  document.title = "Our Recipe Book";
  if (parts[0] === "r" && parts[1]) renderRecipe(parts[1], animate);
  else renderIndex(params, animate);
}

async function start() {
  try {
    const res = await fetch("data/recipes.json", { cache: "no-cache" });
    book = await res.json();
  } catch {
    paint(`<h1>The book is closed</h1>${fleuron()}<p class="lede">The recipes could not be read. Run <code>npm run build</code> and serve the <code>dist/</code> folder.</p>`, "");
    return;
  }
  const when = new Date(book.built).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  colophon.innerHTML = `Bound from ${book.recipes.length} recipe${book.recipes.length === 1 ? "" : "s"} · last rebound ${esc(when)} · <a href="https://github.com/${esc(book.repo)}/tree/${esc(book.branch)}/recipes" target="_blank" rel="noopener">the recipes</a>`;
  window.addEventListener("hashchange", route);
  route();
}

start();
