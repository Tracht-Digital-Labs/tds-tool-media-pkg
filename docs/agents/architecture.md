# Architecture

## Layout

- `src/index.ts` — the `ToolPackManifest` with three tools. It is the only file tsup
  compiles and the only file `tsc` type-checks.
- `tools/*.astro` — tool shells that the site's `/tools/[slug]` template renders.
- `islands/*.tsx` — hydrated React islands, fully client-side.
  - Image compression uses canvas, no dependency. Its arithmetic (fit rule,
    target-size search, naming, the stored-ZIP writer) lives in
    `islands/compressCore.ts` so it is testable without a DOM. AVIF/WebP are
    offered only after a canvas probe confirms the browser writes them:
    `toBlob` silently falls back to PNG for an unsupported type.
  - The image check has no dependency. `islands/image-check/containers.ts` opens the
    JPEG, PNG or WebP, `exif.ts`, `xmp.ts` and `c2pa.ts` read one metadata format
    each, and `findings.ts` holds every rule about what may be said. Rules:
    - Read named fields only. Searching the file for "Adobe" or "Photoshop" hits colour
      profiles and XMP toolkits of unedited pictures.
    - Phones write their firmware into EXIF `Software`; only known editors count.
    - Content Credentials alone mean neither AI nor editing; the source type and the
      actions decide. The signature is not checked, and the page says so.
    - Finding nothing is an `info` alert, never `success`.
    - Error level analysis (`errorLevels.ts`) works on full-resolution tiles on the JPEG
      block grid and is never part of the result.
  - PDF merge/split/rotate uses `pdf-lib`, a real dependency that the site installs
    transitively.

## Manifest contract

- `component` is a package subpath resolved via `exports`, never relative.
- Tool `id` and `slug` must stay unique across all composed packs.
- `islands/` and `tools/` are not in this repo's tsconfig `include`. They compile in
  the `tds-tools-frontend` build, which is the real gate for a markup change.

## Premium

`pdf-tools` declares `premiumDefault: true`. The paywall itself (login and entitlement)
lives in the site's tool page and in `tds-ext-tools-pkg` (Stripe), **not** here. This
package only marks the default.
