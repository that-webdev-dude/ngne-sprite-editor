# Provenance

Where third-party code in this repository comes from, which version, how each file that names
or derives from it is classified, and the audits of that classification. The licence texts and
copyright lines are in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), which the build
ships; this file is not shipped.

Classes used below: **permissive** (may be ported with its notice), **restricted** (EULA:
behaviour only, from public docs and use of the program), **derived and noticed**,
**behaviour-dictated**, **independent**, **pending** (not yet classified by an audit).

## Upstreams

| Upstream | URL | Version | Licence | Class |
| --- | --- | --- | --- | --- |
| Aseprite Document Library (`src/doc`) | <https://github.com/aseprite/aseprite> | v1.3.18.6, commit `331e898ef405d919539c03fd1675691cfa16c3a3` | MIT (`src/doc/LICENSE.txt`) | Permissive |
| Aseprite application code (the parts its EULA covers, such as `src/app`) | <https://github.com/aseprite/aseprite> | — | Aseprite EULA | Restricted |
| pixman | <https://gitlab.freedesktop.org/pixman/pixman> | 0.46.4 | MIT (`COPYING`) | Permissive |
| Allegro 4 (`src/spline.c`) | <https://github.com/liballeg/allegro5>, branch `4.4` | Licence text of 4.4.3.1, commit `8a386b2754608b66d46f10abf993abf8ab16902d` | Giftware (`docs/src/license._tx`) | Permissive |
| Bresenham curve rasterizing algorithms (Alois Zingl) | <https://github.com/zingl/Bresenham> | commit `ce9002f5aa1d95bdb7d71a39ebdb0987df139db5` | MIT (`LICENSE`) | Permissive |
| Aseprite Render Library (`src/render`) | <https://github.com/aseprite/aseprite> | v1.3.18.6, commit `331e898ef405d919539c03fd1675691cfa16c3a3` | MIT (`src/render/LICENSE.txt`) | Permissive |
| Oklab (Björn Ottosson, "A perceptual color space for image processing") | <https://bottosson.github.io/posts/oklab/> | The article as published on 23 December 2020 (modified 27 January 2021) | Public domain, or MIT (<https://bottosson.github.io/misc/License.txt>) | Permissive |
| mulberry32 (Tommy Ettinger, `mulberry32.c`) | <https://gist.github.com/tommyettinger/46a874533244883189143505d203312c> | Gist revision `fc93b8ad259c09a3635d80ed12a05309120795dc` | CC0 1.0 | Permissive |
| Graphics Gems (`gems/SeedFill.c`, Paul Heckbert) | <https://github.com/erich666/GraphicsGems> | Commit `75a9be5b7f` (the latest change to `SeedFill.c`, 2023-12-26) | The repository's own licence (`LICENSE.md`): use permitted in any program, credit not required | Permissive (owner decision, 2026-11-17) |
| NGNE (the owner's engine repository, `demo/`) | <https://github.com/that-webdev-dude/ngne> | Tag `v0.2.1`, commit `b0cc2ec` | MIT, Copyright (c) 2026 that-webdev-dude, the same holder as this project (owner decision, 2026-11-17) | Owner's own: registered, no notices entry (licenses.md §5) |
| github-slugger (Dan Flettre) | <https://github.com/Flet/github-slugger> | 2.0.0, commit `3461c4350868329c8530904d170358bca1d31448` (the latest; which version was read is not recorded) | ISC, Copyright (c) 2015, Dan Flettre | Permissive |

## How each version was established

Recorded 2026-11-13 from the upstreams' public histories; the ports themselves were made in
October 2026 without recording a version.

- **Aseprite Document Library.** The files used, `src/doc/blend_funcs.cpp`, `src/doc/algo.cpp`
  and `src/doc/LICENSE.txt`, have the same Git blobs (`74b0072`, `03ba12b`, `db7154f`) on
  `main` from 28 April 2026 on and in every release from v1.3.18 to v1.3.18.6, so a reading of
  `main` in October 2026 and v1.3.18.6 give the same text. `blend_funcs.cpp` last changed on
  27 August 2025 (commit `0995e72`, `set_sat`); the transcription in
  `tests/unit/fixtures/se-061-blend-golden.generate.mjs` matches the version after it.
- **pixman.** `pixman/pixman-combine32.h` (blob `59bb247`) and `COPYING` (blob `6168dea`) are
  the same in every release from 0.40.0 to 0.46.4, and in the pixman Aseprite v1.3.18.6 builds
  with (`third_party/pixman`, commit `285b9a907caffeb979322e629d4e57aa42061b5a` of
  <https://github.com/aseprite/pixman>). Which of these copies was read is not recorded; the
  macros used (`MUL_UN8`, `DIV_UN8`) are the same in all of them.
- **Allegro.** Not ported directly: Aseprite's `algo_spline` (Document Library, `algo.cpp`) is
  adapted from Allegro's `_soft_spline` (the sample count: the factor 1.2, the sum of the
  control polygon's sides and at most 64 points) and `calc_spline` (the forward differencing),
  with the comment "Algorightm from Allegro (allegro/src/spline.c)", and records no Allegro
  version; the lower limit of 4 samples is the Document Library's own (checked in `spline.c`
  at `8a386b2` on 2026-11-17). `src/spline.c` refers to Allegro's
  readme for its licence; the text is `docs/src/license._tx`, the same blob (`19bac23`) in
  4.4.3.1 and on branch `4.4`. The licence names no copyright holders; `spline.c` credits
  Seymour Shlien, optimised by Sven Sandberg.
- **Zingl.** Commit `ce9002f` (21 May 2020) is the only revision of `bresenham.c` in that
  repository.
- **Other Document Library and Render Library files**, recorded 2026-11-17 at commit `331e898`:
  `src/doc/algorithm/floodfill.cpp` (blob `adabca8`), `src/doc/color.h` (`0e99679`),
  `src/doc/blend_internals.h` (`e17c6e2`, which includes pixman's `pixman-combine32.h`) and
  `src/render/LICENSE.txt` (`2f96c9d`). Which revision was read in October 2026 is not
  recorded. `floodfill.cpp` credits its flood fill to Shawn Hargreaves (Allegro); Allegro's
  `src/flood.c` at `8a386b2` compares colours by equality only, so the tolerance rule
  `flood.ts` takes is the Document Library's. The golden generator attributes its cel opacity
  to Aseprite's renderer; whether `src/render/render.cpp` was read is not recorded, and the
  generator is listed under the Render Library's notice.
- **Oklab, mulberry32.** Recorded 2026-11-17 from the article and the gist; the versions are
  the ones published when the files were written (October 2026).

## Files

| File | Upstream | Class |
| --- | --- | --- |
| `src/core/composite/blend.ts` | Aseprite Document Library (`blend_funcs.cpp`), pixman | Derived and noticed |
| `tests/unit/fixtures/se-061-blend-golden.generate.mjs` | Aseprite Document Library (`blend_funcs.cpp`), pixman | Derived and noticed |
| `tests/e2e/se-061-support.ts` | Aseprite Document Library (`blend_funcs.cpp`), pixman | Derived and noticed |
| `tests/unit/se-065-raster.test.ts` | Aseprite Document Library (`algo.cpp`), Allegro | Derived and noticed |
| `src/core/raster/line.ts` | Zingl (`plotLine`) | Derived and noticed |
| `src/core/raster/ellipse.ts` | Zingl (`plotEllipseRect`) | Derived and noticed |
| `src/core/raster/brush.ts` | Zingl (`plotEllipseRect`) | Derived and noticed |
| `src/core/selection/shapes.ts` | Zingl (`plotEllipseRect`) | Derived and noticed |
| `src/core/raster/curve.ts` | Aseprite Document Library (`algo.cpp`), Allegro: the sample count of `algo_spline` (factor 1.2, limits 4 and 64, the name `MAX_POINTS`), taken from the source; the samples are evaluated directly, not by forward differencing | Derived and noticed (listed and pointer added 2026-11-17) |
| `src/core/raster/flood.ts` | Heckbert, "A Seed Fill Algorithm" (1990); the colour-match rule from `color_equal_32` of the Document Library (`algorithm/floodfill.cpp`), in its order, with its separate case for tolerance 0 | Derived and noticed (listed and pointer added 2026-11-17; classified behaviour-dictated until then): the colour-match rule; the fill is a span stack, not that file's row flooder |
| `docs/SPEC.md` (§7.1: the magic wand's area; §7.2: Delete and Cut on a float, Flip and Rotate with a selection) | Aseprite application code: behaviour confirmed by reading its source | Behaviour-dictated: no source identifier, file or line reference or step structure found; comparison with the source not checked |
| `src/app/selection/transform/transform.commands.ts` (Flip and Rotate with a selection) | Aseprite application code: behaviour confirmed by reading its source | Behaviour-dictated: as above; comparison with the source not checked |
| `src/core/floating/floating.ts`, `src/app/selection/clipboard.ts`, `tests/unit/se-032-floating.test.ts` (Delete and Cut on a float) | Aseprite application code: behaviour confirmed by reading its source | Behaviour-dictated: as above; comparison with the source not checked |
| `src/app/selection/tools/wand.ts` (the magic wand's area: found in the whole image; Intersect keeps the part inside the selection) | Aseprite application code: behaviour confirmed by reading its source | Behaviour-dictated; the comment of `wand.ts` that described the program's internal handling was reworded to its behaviour on 2026-11-17; comparison with the source not checked. The other files of `src/app/selection/tools/` are independent (row narrowed 2026-11-17) |
| `src/app/selection/selection.commands.ts`, `docs/SPEC.md` §7.2 (Deselect, Select All and Invert land floating pixels first) | Aseprite application code: behaviour confirmed by reading its source | Behaviour-dictated: no source identifier, file or line reference or step structure found; comparison with the source not checked (row added 2026-11-17) |
| `tests/e2e/se-015-pencil.spec.ts` (`line`), `tests/e2e/se-017-support.ts` (`lineTexels`) | Zingl (`plotLine`), the same code as `src/core/raster/line.ts` | Derived and noticed (listed and pointer added 2026-11-17) |
| `src/core/export/writers.ts` (`asepriteJsonText`), `tests/unit/se-051-aseprite.test.ts`, `docs/SPEC.md` §9.5 | Aseprite application code: the members and order of the sprite-sheet JSON confirmed by reading its source | Behaviour-dictated (a file format); the test's reference to a source file was replaced by the format's description on 2026-11-17; comparison with the source not checked |
| `src/core/raster/pixelPerfect.ts` | Aseprite application code: the pixel-perfect rule confirmed by reading its source; the file named a class of that source | Clean-room rewrite, 2026-11-17 (Clean-room records) |
| `docs/SPEC.md` §7.1, `src/core/raster/contour.ts`, `src/app/tools/contour/contour.tools.ts` (Contour: the inside appears at the release) | Aseprite application code: the default named by an application preference key | Behaviour-dictated (the program's default, seen in use); the key was removed on 2026-11-17 |
| `docs/SPEC.md` §7.1 (Spray) | Aseprite application code: its spray rate, stated in constants and steps | The clause on Aseprite's rate was removed on 2026-11-17; `src/core/raster/spray.ts` follows its own rule (independent) |
| `src/core/composite/blend.ts`, `tests/unit/fixtures/se-061-blend-golden.generate.mjs` (the default blend method) | Aseprite application code: the default confirmed from the application's preferences file | Behaviour-dictated (the program's default, seen in its preferences); the key and file name were removed on 2026-11-16 |
| `tests/unit/se-061-blend.test.ts` (`preTicketComposite`) | Aseprite Document Library (`blend_funcs.cpp`, `rgba_blender_normal`), pixman (`MUL_UN8`): the compositor before SE-061, the same code as `blend.ts` | Derived and noticed (listed and pointer added 2026-11-17) |
| `tests/unit/fixtures/se-061-blend-golden.generate.mjs`, `src/core/composite/compositeFrame.ts`, `tests/unit/se-061-blend.test.ts` (cel opacity) | Aseprite Render Library (`render.cpp`): the product of cel and layer opacity, rounded by `MUL_UN8` | Derived and noticed (the generator listed 2026-11-17; `compositeFrame.ts` and `se-061-blend.test.ts` listed and pointers added 2026-11-17, owner decision; whether `render.cpp` was read is not recorded) |
| `src/core/raster/spray.ts` (`createRandom`), `tests/unit/se-030-support.ts`, `tests/unit/se-032-floating.test.ts`, `tests/perf/se-032-move.perf.ts`, `tests/perf/se-033-transform.perf.ts`, `tests/e2e/se-070-soak.spec.ts`, `tests/unit/se-065-raster.test.ts` (a comment quoting its steps) | mulberry32 | Derived and noticed (listed and pointers added 2026-11-17) |
| `src/core/raster/flood.ts` (the span fill) | Graphics Gems (`SeedFill.c`), the code published with Heckbert's "A Seed Fill Algorithm" (1990), which the file cites | Derived and noticed (listed and pointer added 2026-11-17, after the owner classified the Graphics Gems licence permissive): both keep the algorithm's stack of row segments and its pushes toward the parent row; the seeding, the scan of a row and the loop are written differently |
| `tests/unit/se-017-flood.test.ts` (`oracle`) | The colour-match rule `flood.ts` takes from the Document Library (`algorithm/floodfill.cpp`): both pixels transparent, or every channel within the tolerance | Behaviour-dictated: a breadth-first flood written from the rule's result, as the test's reference; no code in common, and no separate case for tolerance 0 (row added 2026-11-17) |
| `tests/unit/se-051-support.ts` (`demoDrawSprite`) | NGNE `demo/sprites.ts` at `v0.2.1`, statement for statement | Derived (owner's own code, same holder: no notices entry) |
| `scripts/check-links.mjs` (heading slugs) | github-slugger (`script/generate-regex.js`, `index.js`): the characters a slug keeps and the numbering of repeated slugs | Derived and noticed (compared in the verification audit of 2026-11-17; listed and pointer added that day). A development script, not shipped |
| `src/app/tools/curve/curve.tools.ts`, `docs/SPEC.md` §7.1 (the curve's three presses) | Aseprite application code: the flow was checked against its source (review record of 2026-10-17 in the history of `docs/REVIEW.md`) | Behaviour-dictated: the present text describes the flow by its behaviour, with no source identifier, file or line reference; comparison with the source not checked |
| `docs/SPEC.md` §7.1 (rail and keys), `docs/DESIGN.md` §5.1 (tool groups) | Aseprite application data, named as the source of the tool groups in the history of `docs/REVIEW.md` | Behaviour-dictated: the groups as the program's toolbar shows them; comparison with the data not checked |
| `tests/unit/se-010-support.ts` (`referencePixel`) | The normal blend as `blend.ts` states it, in floating point | Behaviour-dictated (the formula); no code in common |
| `tests/unit/se-066-fixtures/db32-aseprite.gpl` | The DawnBringer 32 colours of `db32.hex` (Lospec) in the GIMP palette layout Aseprite writes (`#` header, entries `Untitled`) | Independent data: written out again from `db32.hex` on 2026-11-17 in that layout, byte for byte the same file |
| `src/core/palettes/presets.ts`, `src/core/model/defaultPalette.ts` (DawnBringer 32), `tests/unit/se-043-presets.test.ts`, `tests/unit/se-066-fixtures/` | Published palettes (DawnBringer, PICO-8, Sweetie 16, Endesga 32, AAP-64, Game Boy, 1-bit), with their Lospec addresses | Data: colour lists with their sources named |
| Textbook and standard algorithms: CRC-32 (`src/core/png/decode.ts`, `src/core/project/zip.ts`), FNV-1a (`src/core/export/pack.ts`, `tests/unit/se-050-pack.test.ts`), multiplicative hashing (`src/core/import/keyIndex.ts`), Bayer and Floyd-Steinberg (`src/core/import/mapToPalette.ts`), median cut and k-means (`src/core/import/buildPalette.ts`), the LCG constants 1664525 and 1013904223 (`tests/perf/se-043-import.perf.ts`, `tests/unit/se-005-fixtures/make_fixtures.py`, `tests/unit/se-005-png.test.ts`, `tests/unit/se-040-limits.test.ts`, `tests/unit/se-040-support.ts`, `tests/unit/se-043-support.ts`, `tests/unit/se-050-support.ts`, `tests/unit/se-051-support.ts`, `tests/e2e/se-042-support.ts`, `tests/e2e/se-053-documents.ts`, `tests/perf/se-010-dirty-rectangle.perf.ts`, `tests/perf/se-015-stroke-latency.perf.ts`, `tests/perf/se-042-autosave-long-tasks.perf.ts`, `tests/perf/se-054-preview-show.perf.ts`, `tests/perf/se-062-stroke-latency-symmetric.perf.ts`), Knuth's multiplicative constant 2654435761 (`tests/unit/se-060-palette.test.ts`, `tests/e2e/se-053-documents.ts`; `keyIndex.ts` as `0x9e3779b1`), the C standard's example `rand` constants 1103515245 and 12345 (`spikes/ngne/runner/run.ts`), GIF LZW decoding (`tests/unit/se-063-support.ts`), Adler-32 (`tests/unit/se-040-support.ts`) | None named: the algorithms of the standards (PNG, zip, zlib, GIF) and of textbooks | Independent: written in this project from the definitions, with the published constants; no source code named or found in common |

Every other file that names Aseprite does so to identify a file format, a palette or a
behaviour observed in the program. Every tracked file not listed above is independent: see
Inventory sweep.

## Bundled dependencies

- `gifenc` credits its colour quantizer as based on a port of PnnQuant.js. The GIF export does
  not use it: `vite.config.ts` resolves `gifenc` to its ES module build so the bundle keeps only
  the encoder, and the build fails if the quantizer comes back
  (`tests/unit/licences-excluded.test.ts`).
- `gifenc`'s LZW encoder is bundled. It credits gif.js and gif-codec (MIT, both in
  `THIRD_PARTY_NOTICES.md`), and Kevin Weiner's Java encoder, an ActionScript version, the
  Poskanzer and Elliott Java versions, `GIFCOMPR.C`, `compress.c` and JS optimisations by
  Mathieu Henri, whose licences are not established: accepted as a residual risk (Owner
  decisions, 2026-11-17).
- The icons are `lucide-react`'s, bundled from npm; its licence is in `licences.txt`.
- `@ngne/editor-ui` 0.1.0 (MIT, Copyright (c) 2026 Fabio Barracano, the same holder as this
  project) is bundled from npm: the shell, primitives, commands and keys, PWA, About and
  licences, and colour maths, which this editor held before 0.1.0 and which moved into it. Its
  own `docs/PROVENANCE.md` records its copies from this editor and its upstreams; its notices
  file holds the `react-remove-scroll-bar` stand-in licence text, which `licences.txt` lists
  under the package. Its licence is in `licences.txt`; it bundles no npm code of its own.
- `aria-hidden` 1.2.6 (bundled through Radix) credits smooth-ui's modal dialogs in its README,
  and `use-callback-ref` 1.3.3 (bundled through `react-remove-scroll`) credits
  react-merge-refs for its `mergeRefs`. Both origins are MIT-licensed, as the npm registry
  gives them (`smooth-ui`, `react-merge-refs`, 2026-11-17); the packages' own MIT licences are
  in `licences.txt`.

## Inventory sweep

2026-11-17, on branch `chore/licence-audit`: every tracked file of a code, style, markup or
palette type (1,100 of 1,226; the rest are JSON data, PNG images, Markdown and configuration)
was scanned for:

- names of algorithms, colour spaces, generators, hashes and file codecs;
- credit wording in comments ("port", "adapted", "based on", "derived from", "after",
  "credit", "public domain", "copyright", "licence", "translated", "algorithm from");
- URLs, years in comments, 32-bit hexadecimal constants and decimal constants of five or more
  digits outside test expectations;
- copied component-library code (`cn`/`cva` helpers, `data-slot`, Radix wrapper signatures),
  inline SVG paths and font files.

Each hit was resolved: it is a row of the Files table, the project's own data or test
expectations (colours, file signatures, measured values), or a name of the project's own code.
No other third-party code was found. The per-file list is kept with the audit records, outside
the repository.

## Clean-room records

| Date | File | Process |
| --- | --- | --- |
| 2026-11-17 | `src/core/raster/pixelPerfect.ts` | Spec writer: the auditor of 2026-11-17, who had read the earlier file but not Aseprite's source; the spec gives the rule by its output (L corners, neighbours in the path as drawn, the pixel after a removed one kept), goldens and the interface the code and tests use. Implementer: a separate implementer given the spec, the tests and `docs/SPEC.md` only, in a worktree of `main` at `3c55bf9` with the file deleted, told not to read its history, any other checkout or any other program's source; it reported reading none. Acceptance: the existing tests unchanged; the new file and the earlier one give the same output on 200,000 random paths. |
| 2026-12-05 | `src/core/combinedExport/skylinePack.ts` | Written from the published description of skyline bottom-left packing in J. Jylänki, "A Thousand Ways to Pack the Bin – A Practical Approach to Two-Dimensional Rectangle Bin Packing" (2010), without its waste map, by an implementer who read no packer's source code (issue #22). The project's own `pack.ts` cuts each frame; the placement order, candidate widths and tie-breaks are this project's (SPEC §9.4). |

## Audits

| Date | Revision | Scope | Result |
| --- | --- | --- | --- |
| 2026-11-17 | `main` at `3c55bf993e84e1e32a9ad4e578b5526cb58611c1` | Full audit (licenses.md §6) by an auditor who had not worked on the code: every tracked file that names or derives from a registered upstream, tests, fixtures, scripts, assets, docs, the build output, the generated code and the history of the restricted-source notes; permissive upstreams compared at the versions above; Aseprite's application source not read (owner decision of 2026-11-17). | Blocking items open (Open items). |
| 2026-11-17 | Branch `chore/licence-audit` on `main` at `3c55bf993e84e1e32a9ad4e578b5526cb58611c1`, with its uncommitted changes (`CHANGELOG.md`, `THIRD_PARTY_NOTICES.md`, `docs/PROVENANCE.md`, `wand.ts`, `curve.ts`, `pixelPerfect.ts`, `se-015-pencil.spec.ts`, `se-017-support.ts`, `se-051-aseprite.test.ts`) | Second full audit (licenses.md §6) by another auditor, who had not worked on the code or read the first audit's report: every tracked file that names or derives from a registered upstream, tests, fixtures, scripts, assets, docs, the build output (`npm run build`), the generated code, the bundled-dependency notices and the `gifenc` quantizer exclusion, and the history of restricted-source names; permissive upstreams compared at the versions above; Aseprite's application source not read (owner decision of 2026-11-17). | The four blocking items of the first audit are closed in the audited state. Four blocking items open (Open items). |
| 2026-11-17 | Branch `chore/licence-audit` on `main` at `3c55bf993e84e1e32a9ad4e578b5526cb58611c1`, with its uncommitted changes (`CHANGELOG.md`, `README.md`, `THIRD_PARTY_NOTICES.md`, `docs/PROVENANCE.md`, `docs/SPEC.md`, `wand.ts`, `curve.ts`, `pixelPerfect.ts`, `se-015-pencil.spec.ts`, `se-017-support.ts`, `se-051-aseprite.test.ts`) | Third full audit (licenses.md §6) by another auditor, who had not worked on the code or read the earlier audits' reports: every tracked file that names or derives from a registered upstream, tests, fixtures, scripts, assets, docs, the build output (`npm run build`), the generated code, the bundled-dependency notices and the `gifenc` quantizer exclusion, the history note and the history of every ref for restricted-source names; permissive upstreams compared at the versions above, and gif-codec at commit `40456125`; Aseprite's application source not read (owner decision of 2026-11-17). | The first audit's four items and two of the second audit's three are closed in the audited state. Three blocking items open (Open items); the gif-codec notice was added to `THIRD_PARTY_NOTICES.md` during the audit. |
| 2026-11-17 | Branch `chore/licence-audit` on `main` at `3c55bf993e84e1e32a9ad4e578b5526cb58611c1`, with its uncommitted changes (`CHANGELOG.md`, `README.md`, `THIRD_PARTY_NOTICES.md`, `docs/PROVENANCE.md`, `docs/SPEC.md`, `wand.ts`, `curve.ts`, `flood.ts`, `pixelPerfect.ts`, `se-015-pencil.spec.ts`, `se-017-support.ts`, `se-051-aseprite.test.ts`) | Fourth full audit (licenses.md §6) by another auditor, who had not worked on the code or read the earlier audits' reports: every tracked file that names or derives from a registered upstream or a credited origin, tests, fixtures, scripts, assets, docs, the build output (`npm run build`: `dist/licences.txt`, the service worker and the bundle), the generated code, the bundled-dependency notices and the `gifenc` quantizer exclusion, the history note, and the history of every ref and tags `v1.0.0` to `v1.0.2` for restricted-source names; permissive upstreams compared at the versions above (Document Library and Render Library at `331e898`, pixman 0.46.4, Allegro `spline.c` and `flood.c` at `8a386b2`, Zingl at `ce9002f`, gif.js at `92d27a0`, gif-codec at `40456125`), and the Graphics Gems seed fill; Aseprite's application source not read (owner decision of 2026-11-17). | The items of the earlier audits that were pending the next full audit are closed in the audited state. One blocking item open, an owner decision (Open items). |
| 2026-11-17 | Branch `chore/licence-audit` on `main` at `3c55bf993e84e1e32a9ad4e578b5526cb58611c1`, with its uncommitted changes (`CHANGELOG.md`, `README.md`, `THIRD_PARTY_NOTICES.md`, `docs/PROVENANCE.md`, `docs/SPEC.md`, `wand.ts`, `curve.ts`, `flood.ts`, `pixelPerfect.ts`, `se-015-pencil.spec.ts`, `se-017-support.ts`, `se-051-aseprite.test.ts`) | Fifth full audit (licenses.md §6) by another auditor, who had not worked on the code or read the earlier audits' reports: every tracked file that names or derives from a registered upstream or a credited origin, every tracked file searched for code of published sources (credits, citations, known constants), tests, fixtures, scripts, assets, docs, the build output (`npm run build`: `dist/licences.txt` and the bundle, with the credits in the bundled packages' sources), the generated code, the history note, and the history of every ref and tags `v1.0.0` to `v1.0.2` for restricted-source names; permissive upstreams compared at the versions above (Document Library and Render Library at `331e898`, pixman 0.46.4, Allegro `spline.c` and `flood.c` at `8a386b2`, Zingl at `ce9002f`, gif.js at `92d27a0`, gif-codec at `40456125`), Graphics Gems `SeedFill.c` at `75a9be5`, the code of Ottosson's Oklab article and Tommy Ettinger's `mulberry32.c`; Aseprite's application source not read (owner decision of 2026-11-17). | The fourth audit's blocking item is closed by the owner decision of 2026-11-17. Three blocking items open (Open items); their notices were added to `THIRD_PARTY_NOTICES.md` during the audit. |
| 2026-11-17 | `ff66762` (branch `chore/licence-audit`) | Full audit (licenses.md §6) by six auditors who had not worked on the code or read earlier reports, one per area: all 1,226 tracked files (full review of the 131 that name an upstream, a scan of the rest), `dist/` with `licences.txt`, and the code generated into users' projects; permissive upstreams read at their registered versions; Aseprite's application source and data not read (no approved comparison) | No file derived from a copyleft or restricted source. Blocking candidates S-1 to S-4, record gaps S-5 to S-9 (Findings). |
| 2026-11-17 | `ff66762` with the fixes of S-1 to S-4 and S-8 (uncommitted) | First verification audit by another auditor: the fixes, the comparison of `scripts/check-links.mjs` with github-slugger, and the diff | S-2, S-3 and S-8 confirmed; S-1 partly fixed (Rolldown's third-party licence file not listed); S-4 code taken from github-slugger. Both fixed the same day (Findings). |
| 2026-11-17 | `ff66762` with all fixes (the commit that adds this row) | Second verification audit by another auditor: the fixes of S-1 and S-4, the earlier fixes, and the diff | Nothing blocking: S-1 and S-4 confirmed fixed, S-2, S-3 and S-8 still hold, the diff adds no blocking finding. Audited revision: the commit that adds this row. |
| 2026-11-21 | `a8a586f` to `main` at `126de90378fc4c3e2c2fc447eccb4bb180058377` | Delta check before release 1.1.1 (licenses.md §6) by the release's implementer: the files changed since the audited revision that name or derive from an upstream (the fixes of S-5 to S-7), the new and changed code and tests of issues #10, #11, #13 and #17, the bundled dependencies (only `@ngne/core`, 0.3.0 to 0.4.0, MIT, same holder; the files it credits as adapted from the owner's earlier, unpublished cluster-renderer are the same as in 0.3.0, and its own `docs/provenance.md` records them), and the shipped notices (`npm run check` and `dist/licences.txt`) | Nothing blocking: no new upstream, derivation or bundled code of unclear origin, so no full audit. The audited revision stays `a8a586f`. |
| 2026-12-05 | `a8a586f` to `main` at `d1e399202dfdf82061d4dc09763e4773df31a94c` | Delta check before release 1.2.0 (licenses.md §6) by the release's implementer: the changes since the delta check of 2026-11-21 (`126de90`), that is the 1.1.1 release commit (`d0ba9b8`: versions, docs, `docs/perf`) and issues #21 and #22; their added lines searched for upstream names, credit wording, URLs and published constants; the Files rows they touch; the files #21 deleted (Retired rows); the bundled dependencies (new: `@ngne/editor-ui` 0.1.0, MIT, same holder; its own `docs/PROVENANCE.md` and its full audit before its release, at `625d57a`, record that none of this editor's files tied to an upstream reached it and that it bundles no npm code; its notices file holds only the `react-remove-scroll-bar` stand-in text); and the shipped notices (the licence unit tests and `npm run build`: `dist/licences.txt` lists `@ngne/editor-ui` 0.1.0 and the stand-in text under it) | Nothing blocking: no new upstream, derivation or bundled code of unclear origin, so no full audit. `src/core/combinedExport/skylinePack.ts` (#22) is independent: written from the description of skyline packing in Jylänki's paper (Clean-room records), with names and steps of its own; its byte hash is the textbook multiply-by-31 hash. The added names of Aseprite identify the sprite-sheet JSON format (the `writers.ts` row). Record gap S-10 (Findings). The audited revision stays `a8a586f`. |
| 2026-12-13 | `a8a586f` to `main` at `2e213c20af1ae9c3c6303a811cfddf1c56cc7f9d` | Delta check before release 1.3.0 (licenses.md §6) by the release's implementer: the changes since the delta check of 2026-12-05 (`d1e3992`), that is the 1.2.0 release commit (`7c2c897`: versions, docs, `docs/perf`) and issues #16, #24, #25, #9, #14 and #15; their added lines searched for upstream names, credit wording, URLs and published constants; the Files rows they touch (`se-015-stroke-latency.perf.ts`, `se-062-stroke-latency-symmetric.perf.ts`, `se-063-support.ts`, `docs/SPEC.md`: each row still holds); the files #24 and #25 deleted (none had a Files row, so no Retired row); the bundled dependencies (`package.json` and `package-lock.json` unchanged since `v1.2.0`); and the shipped notices (the licence unit tests and `npm run build`: `dist/licences.txt` holds every notice of `THIRD_PARTY_NOTICES.md` and Rolldown's third-party licence file) | Nothing blocking: no new upstream, derivation or bundled code of unclear origin, so no full audit. `src/engine/viewport/referenceBleed.ts` (#14) is independent: each transparent texel takes the alpha-weighted mean colour of its eight neighbours, written in this project. The audited revision stays `a8a586f`. |
| 2026-12-22 | `a8a586f` to `main` at `736f7baa09de0812b0fa264fba785729b004877f` | Delta check before release 1.4.0 (licenses.md §6) by the release's implementer: the changes since the delta check of 2026-12-13 (`2e213c2`), that is the 1.3.0 release commit (`2305b8a`: versions and docs) and issues #33, #37, #35 and #40; their added lines searched for upstream names, credit wording, URLs and published constants; the Files rows they touch (`docs/SPEC.md`: its rows still hold); no file deleted since `v1.3.0`; the bundled dependencies (only `@ngne/core`, 0.4.0 to 0.5.0, MIT, same holder: its source changes between the two tags read, no new origin in them, and its `docs/provenance.md` and `LICENSE` unchanged); the second engine, `@ngne/core` 0.4.0 in `tests/runtime-compat/0.4.0/`, which only tests use and a build refuses; and the shipped notices (the licence unit tests and `npm run build`: `dist/licences.txt` lists `@ngne/core` 0.5.0 and holds the notices of `THIRD_PARTY_NOTICES.md` and Rolldown's third-party licence file) | Nothing blocking: no new upstream, derivation or bundled code of unclear origin, so no full audit. The audited revision stays `a8a586f`. |

The "Open items" the first five rows name are summarised in Findings (S-0, S-9); their full
records are in the owner's private record.

## Owner decisions

| Date | Decision |
| --- | --- |
| 2026-11-13 | Code the export writes into users' projects (`<name>.sprites.ts`, `<name>.preview.config.mjs`) is licensed 0BSD, its full text in the head of each file (`src/core/export/generatedLicence.ts`). The editor stays MIT. |
| 2026-11-13 | Names from Aseprite's application source (classes, functions, members, file references) are removed from specs, comments and tests and replaced by behaviour-only wording, using the names Aseprite shows in its UI. Done in `docs/SPEC.md`, `transform.commands.ts`, `floating.ts`, `se-032-floating.test.ts` and the blend golden generator (a file reference). |
| 2026-11-13 | Reading Aseprite's application source: no approval is on record, so it is treated as not approved. The next full audit classifies every file in the table above whose behaviour was confirmed from it. From now on behaviour is confirmed by using the program, not by reading its source. |
| 2026-11-17 | The full licence audit does not read Aseprite's restricted application source. For files whose behaviour was confirmed from it, the auditor checks the project for source identifiers (function, class, member or file names), file or line references and step-by-step structure (licenses.md §3), and records the direct comparison as not checked. |
| 2026-11-17 | History note approved, as worded in `README.md` (after the licence paragraph): it names the files whose earlier versions held names and details from Aseprite's application source, and the rewrite of `pixelPerfect.ts`. The history is not rewritten. |
| 2026-11-17 | `gifenc`'s LZW encoder, bundled in the GIF export, is kept: the licences of the ActionScript version and of the Poskanzer and Elliott versions in its credit chain are not established, and that is accepted as a known residual risk. The gif.js MIT notice (Copyright (c) 2013-2018 Johan Nordberg) is added to `THIRD_PARTY_NOTICES.md`. |
| 2026-11-17 | The accepted residual risk of `gifenc`'s LZW encoder is extended to the other origins its header credits: "GIFCOMPR.C" with GIF modifications by David Rowley, `compress.c` by Spencer W. Thomas, Jim McKie, Steve Davies, Ken Turkowski, James A. Woods and Joe Orost, and the JS optimisations by Mathieu Henri. Their licences are not established. |
| 2026-11-17 | The Graphics Gems licence (`LICENSE.md` at `75a9be5b7f`: use in any program, credit optional) is classified permissive. `flood.ts` is derived and noticed; its notice is added to `THIRD_PARTY_NOTICES.md`. |
| 2026-11-17 | NGNE (`@ngne/core`, MIT, "that-webdev-dude") has the same copyright holder as this project: code copied from it is registered here and needs no notices entry (licenses.md §5). |
| 2026-11-17 | github-slugger is registered so that `scripts/check-links.mjs` can be compared with it; a notice and pointer follow if code was taken. |
| 2026-11-17 | Names of classes, members, data files and preference keys of Aseprite's application source, and the step-by-step records of the earlier audit rounds, are kept in the owner's private record outside the repository. This file names the files, sections and dates in behaviour terms only (licenses.md §3). |
| 2026-11-17 | The bundle's build-tool code is listed: Rolldown's runtime helpers in `licences.txt` (`vite.config.ts`, `BUILD_PACKAGES`); Vite's module-preload polyfill is turned off. |
| 2026-11-17 | The release hold is lifted: the full audit at `ff66762` and its two verification audits leave no blocking finding open, and the audited revision is `a8a586f`. |
| 2026-11-17 | Release-page notes on notices approved as worded on the `v1.0.1` and `v1.0.2` pages and in the `v1.1.0` notes. `v1.0.0` gets no release page of its own; the `v1.1.0` notes cover it. |
| 2026-11-17 | Record gaps S-5 and S-6: Deselect, Select All and Invert landing floating pixels first is recorded as confirmed by reading Aseprite's application source (behaviour-dictated); the cel × layer opacity of `compositeFrame.ts` and `se-061-blend.test.ts` is derived and noticed under the Render Library; the 0BSD header of generated code names its holder as "Copyright (C) Fabio Barracano", without a year, so an export holds no date; the README history note is revised as worded there. |

## Findings

The findings of the audits above, by the licenses.md §6 format: blocking candidates one row
each, non-blocking findings one row per kind. The five rounds of 2026-11-17 before `ff66762`
are summarised in S-0; their step-by-step records are in the owner's private record.

| ID | Audit | Files | Blocking | Disposition |
| --- | --- | --- | --- | --- |
| S-0 | Rounds 1-5, 2026-11-17 | `pixelPerfect.ts` (clean-room rewrite); source references and internal-handling comments in `se-051-aseprite.test.ts`, `wand.ts`, `docs/SPEC.md` §7.1; notices and pointers for `curve.ts`, the E2E line helpers, `flood.ts` (colour rule), `se-061-blend.test.ts`, `oklab.ts`, mulberry32, gif.js, gif-codec; the Render Library and Document Library files used; the README history note; the credits of `gifenc`'s LZW encoder | Yes | Fixed by `ff66762`, confirmed by the full audit at `ff66762`; the LZW encoder's credited origins are an accepted risk (Owner decisions) |
| S-2 | Full, `ff66762` | `src/core/raster/flood.ts`, `THIRD_PARTY_NOTICES.md`: the span fill against Graphics Gems `SeedFill.c`, an upstream of Unknown class with no notice | Yes | Fixed 2026-11-17: Graphics Gems classified permissive (owner), notice and pointer added |
| S-3 | Full, `ff66762` | `tests/unit/se-051-support.ts`: code copied from NGNE `demo/sprites.ts`, not registered | Candidate | Rejected as a notice gap: same holder as this project (owner); NGNE registered (Upstreams, Files) |
| S-4 | Full, `ff66762` | `scripts/check-links.mjs`: names github-slugger as the source of its character rules; not registered or compared | Candidate | Fixed 2026-11-17: the verification audit found the slug rules taken from github-slugger; notice and pointer added |
| S-5 | Full, `ff66762` | Files rows missing or incomplete: `src/app/selection/clipboard.ts` (Delete and Cut on a float); the wand row covers all of `src/app/selection/tools/` while only the wand's area is tied; Deselect while floating (`selection.commands.ts`, `docs/SPEC.md` §7.2) has no row; the cel × layer opacity rule in `src/core/composite/compositeFrame.ts` and `tests/unit/se-061-blend.test.ts` (Render Library); `src/core/raster/contour.ts` and `src/app/tools/contour/contour.tools.ts` (contour default); `src/core/model/defaultPalette.ts` (DawnBringer 32); the flood test oracle in `tests/unit/se-017-flood.test.ts`; the LCG and hash constants in further tests, perf files and `spikes/ngne/runner/run.ts`; the credits inside bundled `aria-hidden` and `use-callback-ref` | No | Fixed 2026-11-17: rows added or extended in Files and Bundled dependencies (Owner decisions); the cel opacity files carry pointers to the Render Library notice |
| S-6 | Full, `ff66762` | Wording: `curve.ts`, this file and the notices name Allegro's `calc_spline` where the sample count is in `_soft_spline`; `README.md` "ported from" list; the README history note against this file; the 0BSD header of generated code names no grantor (`generatedLicence.ts`); the shipped notices point to this file, which is not shipped; carried from rounds 1-5: the pixman notice leaves out the first line of `COPYING`, `CHANGELOG.md` does not mention the notices added on 2026-11-17, `docs/SPEC.md` §4 lists the notices incompletely, and `clipboard.ts` writes "as Aseprite does" beside this project's own `FloatingSelection.discard` | No | Fixed 2026-11-17: the spline is credited to Allegro's `_soft_spline` and `calc_spline` (checked in `spline.c` at `8a386b2`); the README and `docs/SPEC.md` say "ported or adapted" and separate the encoders `gifenc` credits; the history note is revised (Owner decisions); the 0BSD header names its holder; the notices link to this file's URL and state the gif.js credits inline; the pixman notice gives `COPYING` verbatim (blob `6168dea`); the CHANGELOG items were fixed in `978f942`; `clipboard.ts` keeps this project's identifier apart from the comparison |
| S-8 | Full, `ff66762` | This file named classes, members, data files and preference keys of Aseprite's application source, and RULES 4 sends contributors here | No | Fixed 2026-11-17: moved to the owner's private record (Owner decisions) |
| S-9 | Rounds 1-5, 2026-11-17 | Tags `v1.0.0` and `v1.0.1` shipped without `THIRD_PARTY_NOTICES.md`; no release-page note for `v1.0.0` to `v1.0.2` (licenses.md §7) | No | Fixed 2026-11-17: release 1.1.0 (`978f942`) ships the notices of every upstream; the `v1.0.1` and `v1.0.2` release pages carry a note, and the `v1.1.0` notes cover `v1.0.0`, which has no release page (Owner decisions) |
| S-10 | Delta check, 2026-12-05 | This file: Bundled dependencies gave the copyright line of `@ngne/editor-ui` as "that-webdev-dude", where the package's `LICENSE` reads "Copyright (c) 2026 Fabio Barracano"; the Clean-room records row of `skylinePack.ts` stood apart from its table, after a blank line | No | Fixed 2026-12-05: the copyright line as the package's `LICENSE` gives it; the row joined to its table |

The full audit at `ff66762` found no file derived from a copyleft or restricted source. Not
checked: the comparison with Aseprite's application source and data of every item confirmed
from it; NGNE `demo/` against this repository beyond the copied function; gif.js and gif-codec
licence texts at their registered commits; binary fixtures byte for byte.

## Retired rows

Rows whose files were deleted when the editor moved onto `@ngne/editor-ui` 0.1.0 (#21): the
code is the package's now, recorded in its own `docs/PROVENANCE.md`. Kept as they stood:

- Files (`src/core/color/oklab.ts` deleted, not moved; the package's colour subpath is its own
  rewrite):

| File | Upstream | Class |
| --- | --- | --- |
| `src/core/color/oklab.ts` | Oklab: `linear_srgb_to_oklab` and `oklab_to_linear_srgb` | Derived and noticed (listed and pointer added 2026-11-17) |

- Textbook and standard algorithms: `src/app/pwa/precache.ts` (FNV-1a),
  `src/core/color/contrast.ts` and `oklab.ts` (the sRGB transfer function and WCAG 2.1
  contrast), `src/core/color/hsv.ts` (HSV) and `src/app/commandPalette/fuzzy.ts` (fuzzy
  matching) left that row.
- Owner decisions (`scripts/licence-texts/react-remove-scroll-bar.txt` deleted; the package's
  build helper ships the same stand-in text):

| Date | Decision |
| --- | --- |
| 2026-11-13 | Stand-in licence text approved: `scripts/licence-texts/react-remove-scroll-bar.txt` for `react-remove-scroll-bar` 2.3.8, whose npm package ships no licence file. It is the `LICENSE` of <https://github.com/theKashey/react-remove-scroll-bar> (MIT, Copyright (c) 2025 Anton Korzunov), the file's only revision (commit `7301c160`, 21 May 2025), compared byte for byte. |

- Findings (`scripts/licences.ts` deleted; the collector and the worker checks are the
  package's `generateLicences`, with this editor's rules in `scripts/licenceRules.ts`):

| ID | Audit | Files | Blocking | Disposition |
| --- | --- | --- | --- | --- |
| S-1 | Full, `ff66762` | `dist/licences.txt`: Rolldown's runtime helpers and Vite's module-preload polyfill in the main chunk, not listed | Yes | Fixed 2026-11-17: Rolldown listed (`BUILD_PACKAGES` in `vite.config.ts`), the polyfill turned off; after the first verification audit, the collector also lists a package's third-party licence file (Rolldown's, with the Rollup and esbuild notices; `scripts/licences.ts`) |
| S-7 | Full, `ff66762` | Tooling: `sw.js` is built outside the licences collector (nothing missing today); `licenceAllowed` in `scripts/licences.ts` accepts some nested licence expressions | No | Fixed 2026-11-17: the service worker's build fails when it bundles a package `licences.txt` does not list (`vite.config.ts`, `unlistedPackages`); `licenceAllowed` parses nested expressions with AND binding tighter than OR and refuses malformed ones (`tests/unit/licences-generator.test.ts`). Note 2026-12-09: that file no longer tests `licenceAllowed`, which is `@ngne/editor-ui`'s since #21; the evidence is the package's `tests/unit/licences-build-generator.test.ts` at `v0.1.0` ("reads brackets anywhere, and AND before OR") |

## Open items

- No blocking finding is open (second verification audit, 2026-11-17). The owner lifted the
  release hold on 2026-11-17 (Owner decisions).
- No record gap is open: S-5 to S-7 were fixed on 2026-11-17 (Findings).
