# Fixture sources

- `*-clipboard.html` without a prefix: Figma clipboard payloads from the Grida project (gridaco/grida), Apache-2.0.
- `figma-cleared-text-style`, `figma-vector-region-fills`, `figma-vector-region-style`: Figma clipboard payloads
  copied from figma.com, from the OpenPencil project (open-pencil/open-pencil, `tests/fixtures/clipboard`), MIT,
  Copyright (c) 2026 Danila Poyarkov and OpenPencil contributors.
- `openpencil-demo.clipboard.html`: the `canvas.fig` of OpenPencil's `public/demo.fig` (MIT, as above) wrapped in
  Figma's clipboard markers. It is a Kiwi document in Figma's format with Auto Layout, components, instances,
  vectors, text with derived glyph outlines and image fills (whose bytes are not included, as in a real paste).
  It was written by OpenPencil, not by Figma, so it tests reading and rendering, not agreement with Figma's renderer.
- `openpencil-demo.fig`: OpenPencil's `public/demo.fig` as is (MIT, as above), with its images.
