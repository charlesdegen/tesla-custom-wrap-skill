# Team and tech marks

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) and choose **Gallery**. Each entry has a **Signature** and **Racing** design. The artwork is an independent fan interpretation for the Paint Shop screen.

| Source records | Marks | Palette basis |
| --- | ---: | --- |
| [MLB](mlb.json) | 30 | MLB team artwork and first-party team colors |
| [NBA](nba.json) | 30 | League-supplied primary or global marks and published team colors |
| [NFL](nfl.json) | 32 | NFL club metadata, team artwork, and a neutral or logo accent |
| [NHL](nhl.json) | 32 | Official primary SVGs from the [NHL directory](https://www.nhl.com/info/teams/), with colors from crest fills and the Blues’ away jersey |
| [Tech](tech.json) | 10 | Brand files, identity guides and colors from the companies’ own sites |

The [NHL designs](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/?gallery=nhl) use the light-background crest on a white plate. Calgary and Tampa Bay also reference the reverse artwork. St. Louis pairs the two Blue Note colors with [away white](https://www.nhl.com/blues/news/blues-unveil-new-primary-uniforms-and-logo). Detroit, Toronto and Tampa Bay repeat white in the trim slot to preserve the two-color identity. The three swatches show the selected club colors.

Each record links the original mark under `source` and the color reference under `paletteSource`. The three six-digit sRGB colors are the design palette. The separate `plate` color provides contrast behind the original artwork. Neutral accents, website tokens and logo samples are design choices where no comprehensive style guide was available. These values describe the digital artwork, not physical paint or vinyl.

The build reads local assets, validates the ID, source links, palette and passive image format, then stages a catalog with individual content revisions. Browsers decode the mark on demand, measure its visible bounds and keep its aspect ratio. Project files store only the ID, edition and layer settings. Original illustrated projects continue to use the first-generation catalog.

To refresh a mark, review its first-party artwork and palette together. Keep an existing ID stable. Update the local file and the matching group record. Run the [collection and seam checks](../../references/workflows.md#test-all-team-and-tech-combinations) for both editions. Inspect letter shapes, background contrast, the windshield edge, the rear lamp bar and the front and rear views. Include a mobile viewport.

## Attribution

Logos, names and other trademarks belong to their respective owners. The project’s software license does not grant rights to third-party artwork. The designs are unofficial and do not imply sponsorship, approval or partnership. Check each owner’s terms before reuse. For example, see the [OpenAI brand guidelines](https://openai.com/brand/) and [NVIDIA logo guidelines](https://www.nvidia.com/en-us/about-nvidia/legal-info/logo-brand-usage/).
