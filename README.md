# Our Recipe Book

A recipe website styled as an old parchment book. Each recipe is a plain-text
[Cooklang](https://cooklang.org) file in [`recipes/`](recipes/). That folder is
the database: add or edit a file and the website rebuilds itself.

**Website:** https://euphrasiologist.github.io/recipes/

## Adding a recipe

Pick whichever is easiest:

1. **From the website.** Open *Write a new recipe into the book* on the title
   page, fill in the form and press *Send to the book*. GitHub opens with the
   file ready; press **Commit changes**.
2. **On GitHub.** In `recipes/`, choose *Add file → Create new file*, name it
   `Something Delicious.cook`, and write the recipe.
3. **Locally.** Drop a `.cook` file into `recipes/`, commit and push.

To change a recipe, use the *✎ Amend this recipe* link at the foot of its page,
or edit the file directly.

About a minute after the change reaches `main`, the
[*Bind the book*](../../actions) workflow has checked every recipe and published
the site. If a recipe has a mistake, the workflow fails and says which line;
the website keeps showing the last good version until it's fixed.

### A recipe file

```cooklang
---
title: Smoky Black Bean & Sweet Potato Chilli
servings: 4
tags: [chilli, vegetarian, winter]
time: 1 hour
description: A rich, warming chilli with chipotle, cocoa and cinnamon.
---

> A note to the cook. Notes are not steps.

Heat @olive oil{2%tbsp} in a large #pan{}. Add @onion{1}(diced) and cook
for ~{10%minutes}.

Scatter with @?fresh coriander{} to serve.
```

| Mark | Meaning |
| --- | --- |
| `@salt` | one-word ingredient |
| `@olive oil{2%tbsp}` | multi-word ingredient with quantity and unit |
| `@onion{1}(diced)` | ingredient with a preparation note |
| `@?coriander{}` | optional, listed under "To serve, if you like" |
| `@salt{=1%tsp}` | quantity that doesn't scale with servings |
| `#pan{}` | cookware |
| `~{10%minutes}` | timer (clickable on the website) |
| `> text` | note |
| `== Sauce ==` | section heading |

Leave a blank line between steps. Quantities scale with the servings stepper,
so write them for the `servings` you give. `title`, `servings`, `tags`, `time`
and `description` are standard Cooklang metadata keys; `author`, `source`,
`course`, `cuisine` and `difficulty` are also understood. Full syntax:
https://cooklang.org/docs/spec/

## Working on the site

```bash
npm install
npm run check     # parse every recipe, report problems
npm run build     # write the site into dist/
npm run serve     # build and serve at http://localhost:4173
```

- `scripts/build.mjs` parses the recipes with the official Cooklang parser
  (`@cooklang/cooklang`, the WASM build of `cooklang-rs`) and writes
  `dist/data/recipes.json` next to a copy of `site/`.
- `site/` is the static front end: `index.html`, `style.css`, `app.js`.
  No framework and no build step for the front end.
- `.github/workflows/pages.yml` runs the check and build on every push and
  pull request, and deploys `main` to GitHub Pages.
