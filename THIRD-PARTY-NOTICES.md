# Third-party notices

shibacode is licensed under GPL-3.0-or-later. It contains or uses the work below. Each part
keeps its own copyright and licence.

## Shiba packages

The programs are built with packages from the shiba registry (`shiba.lock` lists the
versions). Some contain third-party code; the full texts are in the `NOTICE` file of each
package and in the `THIRD-PARTY-LICENSES.txt` of the
[shibalang release](https://github.com/pafera/shibalang/releases).

| Package | Contains | Licence |
|---|---|---|
| `audio` | miniaudio 0.11 | MIT-0 |
| `webp` | libwebp 1.3 | BSD-3-Clause |
| `image` | code from the Rust `image` and `png` crates | MIT |
| `pdf` | code from `lopdf` | MIT |
| `term` | code from `ratatui` | MIT |
| `sherpa` | the C header of sherpa-onnx | Apache-2.0 |
| `tls` | links OpenSSL | Apache-2.0 |
| `sqlite` | links SQLite | public domain |

## Downloaded at run time

Only if you install the local voice engine:

- sherpa-onnx 2.0.4 (Apache-2.0), with ONNX Runtime (MIT);
- NVIDIA Parakeet TDT 0.6B v2 (CC-BY-4.0), converted by the sherpa-onnx project.

## Data in this repository

- `data/pricing/`: model prices. `litellm.tsv` comes from
  [LiteLLM](https://github.com/BerriAI/litellm) (MIT). The other files hold prices published by
  the provider that the file name shows.
- `src/base/idna_tables.shiba`: generated from the Unicode Character Database, under the
  [Unicode License](https://www.unicode.org/license.txt). The tests next to it include cases from
  the Rust `idna` and `url` crates (MIT or Apache-2.0).
- `src/tools/fs/fixtures/pdf/`: PDF files used only by tests. They are not part of any program.
  `bashbug.pdf` and `rbash.pdf` are made from the GNU Bash manual pages.

## The desktop interface

`gui/dist` is built from these npm packages. The licence texts are in each package.

### MIT

@antfu/install-pkg 2.1.0, @braintree/sanitize-url 7.1.2, @dnd-kit/accessibility 3.1.1,
@dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0, @dnd-kit/utilities 3.2.2, @iconify/types 2.0.0,
@iconify/utils 3.1.7, @mermaid-js/parser 2.0.1, @reduxjs/toolkit 2.12.0, immer 11.1.9,
@standard-schema/spec 1.1.0, @standard-schema/utils 0.3.0, @upsetjs/venn.js 2.0.0,
@xterm/addon-fit 0.10.0, @xterm/addon-web-links 0.11.0, @xterm/addon-webgl 0.18.0, @xterm/xterm
5.5.0, bail 2.0.2, ccount 2.0.1, character-entities 2.0.2, character-entities-html4 2.1.0,
character-entities-legacy 3.0.0, character-reference-invalid 2.0.1, clsx 2.1.1,
comma-separated-tokens 2.0.3, commander 7.2.0, cose-base 1.0.3, csstype 3.2.3, cytoscape 3.34.3,
cytoscape-cose-bilkent 4.1.0, cytoscape-fcose 2.2.0, cose-base 2.2.0, layout-base 2.0.1,
dagre-d3-es 7.0.14, dayjs 1.11.23, debug 4.4.3, decimal.js-light 2.5.1,
decode-named-character-reference 1.3.0, dequal 2.0.3, devlop 1.1.0, es-toolkit 1.54.0,
estree-util-is-identifier-name 3.0.0, eventemitter3 5.0.4, extend 3.0.2, hachure-fill 0.5.2,
hast-util-to-jsx-runtime 2.3.6, hast-util-whitespace 3.0.0, html-url-attributes 3.0.1, iconv-lite
0.6.3, immer 10.2.0, import-meta-resolve 4.2.0, inline-style-parser 0.2.7, is-alphabetical 2.0.1,
is-alphanumerical 2.0.1, is-decimal 2.0.1, is-hexadecimal 2.0.1, is-plain-obj 4.1.0, js-tokens
4.0.0, katex 0.18.10, commander 15.0.0, khroma 2.1.0, layout-base 1.0.2, lodash-es 4.18.1,
longest-streak 3.1.0, loose-envify 1.4.0, markdown-table 3.1.0, marked 16.4.2,
mdast-util-find-and-replace 3.0.4, escape-string-regexp 5.0.0, mdast-util-from-markdown 2.0.3,
mdast-util-gfm 3.1.0, mdast-util-gfm-autolink-literal 2.1.0, mdast-util-gfm-footnote 2.1.0,
mdast-util-gfm-strikethrough 2.0.1, mdast-util-gfm-table 2.0.1, mdast-util-gfm-task-list-item
2.0.1, mdast-util-mdx-expression 2.0.1, mdast-util-mdx-jsx 3.2.0, mdast-util-mdxjs-esm 2.0.1,
mdast-util-phrasing 4.1.0, mdast-util-to-hast 13.2.1, mdast-util-to-markdown 2.1.2,
mdast-util-to-string 4.0.0, mermaid 12.2.0, micromark 4.0.2, micromark-core-commonmark 2.0.3,
micromark-extension-gfm 3.0.0, micromark-extension-gfm-autolink-literal 2.1.0,
micromark-extension-gfm-footnote 2.1.0, micromark-extension-gfm-strikethrough 2.1.0,
micromark-extension-gfm-table 2.1.2, micromark-extension-gfm-tagfilter 2.0.0,
micromark-extension-gfm-task-list-item 2.1.0, micromark-factory-destination 2.0.1,
micromark-factory-label 2.0.1, micromark-factory-space 2.0.1, micromark-factory-title 2.0.1,
micromark-factory-whitespace 2.0.1, micromark-util-character 2.1.1, micromark-util-chunked 2.0.1,
micromark-util-classify-character 2.0.1, micromark-util-combine-extensions 2.0.1,
micromark-util-decode-numeric-character-reference 2.0.2, micromark-util-decode-string 2.0.1,
micromark-util-encode 2.0.1, micromark-util-html-tag-name 2.0.1,
micromark-util-normalize-identifier 2.0.1, micromark-util-resolve-all 2.0.1,
micromark-util-sanitize-uri 2.0.1, micromark-util-subtokenize 2.1.0, micromark-util-symbol 2.0.1,
micromark-util-types 2.0.2, ms 2.1.3, package-manager-detector 1.8.0, parse-entities 4.0.2,
path-data-parser 0.1.0, points-on-curve 0.2.0, points-on-path 0.2.1, property-information 7.2.0,
react 18.3.1, react-dom 18.3.1, react-is 17.0.2, react-markdown 9.1.0, react-redux 9.3.0, recharts
3.9.1, redux 5.0.1, redux-thunk 3.1.0, remark-gfm 4.0.1, remark-parse 11.0.0, remark-rehype
11.1.2, remark-stringify 11.0.0, reselect 5.2.0, roughjs 4.6.6, safer-buffer 2.1.2, scheduler
0.23.2, space-separated-tokens 2.0.2, stringify-entities 4.0.4, style-to-js 1.1.21,
style-to-object 1.0.14, stylis 4.4.0, tiny-invariant 1.3.3, tinyexec 1.3.1, trim-lines 3.0.1,
trough 2.2.0, ts-dedent 2.3.0, unified 11.0.5, unist-util-is 6.0.1, unist-util-position 5.0.0,
unist-util-stringify-position 4.0.0, unist-util-visit 5.1.0, unist-util-visit-parents 6.1.0,
use-sync-external-store 1.6.0, uuid 14.0.2, vfile 6.0.3, vfile-message 4.0.3, zustand 5.0.14,
zwitch 2.0.4

### ISC

@ungap/structured-clone 1.3.1, d3 7.9.0, d3-array 3.2.4, d3-axis 3.0.0, d3-brush 3.0.0, d3-chord
3.0.1, d3-color 3.1.0, d3-contour 4.0.2, d3-delaunay 6.0.4, d3-dispatch 3.0.1, d3-drag 3.0.0,
d3-dsv 3.0.1, d3-fetch 3.0.1, d3-force 3.0.0, d3-format 3.1.2, d3-geo 3.1.1, d3-hierarchy 3.1.2,
d3-interpolate 3.0.1, d3-path 3.1.0, d3-polygon 3.0.1, d3-quadtree 3.0.1, d3-random 3.0.1,
internmap 1.0.1, d3-scale 4.0.2, d3-scale-chromatic 3.1.0, d3-selection 3.0.0, d3-shape 3.2.0,
d3-time 3.1.0, d3-time-format 4.1.0, d3-timer 3.0.1, d3-transition 3.0.1, d3-zoom 3.0.0,
delaunator 5.1.0, internmap 2.0.3

### Apache-2.0

@chevrotain/cst-dts-gen 13.2.0, @chevrotain/gast 13.2.0, @chevrotain/regexp-to-ast 13.2.0,
@chevrotain/types 13.2.0, @chevrotain/utils 13.2.0, chevrotain 13.2.0

### BSD-3-Clause

d3-ease 3.0.1, d3-sankey 0.12.3, d3-array 2.12.1, d3-path 1.0.9, d3-shape 1.3.7, rw 1.3.3

### MIT OR Apache-2.0

@tauri-apps/plugin-clipboard-manager 2.3.2, @tauri-apps/plugin-dialog 2.7.1,
@tauri-apps/plugin-notification 2.3.3, @tauri-apps/plugin-process 2.3.1

### Apache-2.0 OR MIT

@tauri-apps/api 2.11.1

### (MPL-2.0 OR Apache-2.0)

dompurify 3.5.2

### EPL-2.0

elkjs 0.9.3

### Unlicense

robust-predicates 3.0.3

### 0BSD

tslib 2.8.1

### MIT AND ISC

victory-vendor 37.3.6
