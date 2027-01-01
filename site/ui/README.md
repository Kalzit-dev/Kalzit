# ui.kalzit.dev

The public documentation of Kalzit's own UI kit (`ui/src/components`), a static Astro site in
English and German. The live examples are the real components from the same commit. Design and
decisions: `docs/design/blueprint/UiSite.dc.html`.

The kit is internal: there is no npm package yet, and the site says so.

## Add a component

A component file without a page stops the build (`tests/coverage.test.ts` names it), so a kit
pull request brings its page. For `ui/src/components/ColorInput.tsx`:

1. `src/data/groups.ts`: put `ColorInput` into a group.
2. `src/examples/ColorInput.spec.ts`: the frame's height, the options to try and the code they
   make. `src/examples/ColorInput.example.tsx`: the component itself. The site draws every value
   of every option as "Variants and states" by itself.
3. `src/content/components/color-input.en.md` and `color-input.de.md`: the lead, keyboard and
   accessibility, do and don't, what fits better. A further component of the file gets a section
   `## Name`.
4. The props come from the types and their comments. A prop without a comment fails
   `tests/props.test.ts`: write the comment in the kit.

A component that is not released yet carries `since: "0.9.2"`; the note "not released yet" goes
by itself with the release notes of that version. A line under `## Kit` in the release fragment
(`docs/releases/unreleased/README.md`) shows on the page Changes.

## Commands

```
npm ci
npm run check        Biome
npm run typecheck
npm test
npm run build        into dist/; fails on a component without a page, anything loaded from
                     outside, a dead internal link or a page without its other language
npm run e2e          Playwright on the built site (Chromium)
npm run dev          http://127.0.0.1:8792
```

## Deployment

A static host serves `dist/`. The build needs the whole repository, not only this folder: it
reads `ui/src` and `docs/releases`. Node 26; install with `npm ci --include=dev`. Every page
carries its own Content-Security-Policy with the hashes of its scripts, so the host must not add
one.
