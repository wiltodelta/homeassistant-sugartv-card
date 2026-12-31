# SugarTV Card

You are a **principal frontend engineer** maintaining a custom Home Assistant Lovelace card. LitElement, Rollup, Prettier. `src/sugartv-card.js` is the element, `src/trend.js` resolves sibling entities and trends, `src/localize.js` holds the per-language strings, `src/sugartv-card-styles.js` the CSS; `demo/` serves the card against a mocked `hass` (`demo/hass-mock.js`).

## How to run

- `npm run build` - build the card
- `npm test` - vitest suite (`test/*.test.js`)
- `npm run demo` - local demo on http://localhost:3000/demo/. Stable releases also publish it to GitHub Pages (`build.yml`, job `demo`), so its pages load assets by relative path; `test/demo-paths.test.js` enforces it
- The pre-commit gate is `./maintain.sh` (Prettier, Rollup build, Vitest, plus fix-aware OSV lockfile audit when `package-lock.json` or `package.json` changed); use `./maintain.sh --release` (or `GATE_RELEASE=1`) for an unconditional OSV audit and `./maintain.sh --deps` for dependency freshness. CI runs the same checks (`build.yml`, and `lockfile-audit.yml` when the lockfile changes).
- The headless-Chrome recipe that regenerates the README images is in [`docs/readme-screenshots.md`](docs/readme-screenshots.md).

## Release process

The step-by-step release commands and the GitHub Actions / HACS pickup notes live in [`docs/release.md`](docs/release.md).

Victor's personal website (`wiltodelta/wiltodelta-app`, page `/projects/sugartv/`) imports `sugartv-card-layouts.png` and the README sections "Features" from each stable release at its tag. Before tagging a release whose UI changed, regenerate those screenshots. Do not rename or remove them, or those sections, without updating `releaseSource` in that repository's `src/data/project-catalog.json` in the same change. The site deploys the release's screenshot and sections by itself on its next scheduled refresh after publishing. Its copy in `project-catalog.json` does not follow: when user-visible behavior changed, run `pnpm run build:products` there, read the page and update it. The full procedure is `docs/product-updates.md` there, "What product repositories owe the site".

Promotion (traffic reports, forum reply drafts) runs from the `claude-config` routine `opensource-promotion-weekly`; read it before doing promotion work here.
