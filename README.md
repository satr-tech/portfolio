# Satr Tech portfolio

Next.js, TypeScript, GSAP and a WebGL2 opening. Exported as plain files and served by GitHub Pages.

## Run it

```
npm install
npm run dev        # http://localhost:3000
```

## Build for GitHub Pages

The site lives under `/portfolio` on satr-tech.github.io, so the build needs the base path:

```
NEXT_PUBLIC_BASE_PATH=/portfolio npx next build   # writes ./out
```

Preview the exported files at the same path they will be served from:

```
node serve.mjs     # http://localhost:4321/portfolio/
```

## Deploy

The output is the `out/` folder. Push it to the `gh-pages` branch of satr-tech/portfolio,
or to `main` with Pages set to serve that branch's root:

```
cd out
git init -b gh-pages
git add -A && git commit -m "Deploy"
git push -f git@github.com:satr-tech/portfolio.git gh-pages
```

Then in the repository: Settings → Pages → Source "Deploy from a branch" → `gh-pages` / root.

## Where things live

| What | Where |
| --- | --- |
| Services, steps, email, links | `lib/site.ts` |
| Projects (the data file that makes every project page) | `lib/projects.ts` |
| Screenshots of the live demos | `public/shots/` |
| The WebGL opening | `components/Ground.tsx` |
| Colours, type, layout | `app/globals.css` (top of the file) |
| Arabic copy | `app/ar/page.tsx` |

Adding a project: copy an entry in `lib/projects.ts`, put its screenshots in `public/shots/`,
and its page at `/work/<slug>/` is generated on the next build.

## Honesty rules baked into the copy

Every project is labelled `Live demo` or `Sample`, and each project page has a
"What is real here" note. There are no client names, reviews, or numbers anywhere on the site.
