# Wrap Studio gallery

**[Preview and download](https://charlesdegen.github.io/tesla-custom-wrap-skill/gallery/)** · Pick the exact trim to see 15 Studio and SpaceX wraps plus 204 team and tech designs. Select any of the six views to enlarge it. Download one PNG, a trim pack or a [complete team edition](https://github.com/charlesdegen/tesla-custom-wrap-skill/releases/tag/team-gallery-v2). **Edit in Studio** opens the same design as an editable project. A gallery link includes the vehicle, published design ID and optional Racing edition. Personal changes stay in your project.

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) and choose a gallery design to remix. Try **Alpine Glow** for a sunset over the mountain ridges, **Chicane** for a racing stripe or **Deep Current** for flowing lines. All 15 starters are credited to Wrap Studio.

Each starter opens as an editable project with **Seamless wrap** selected. Drag the background to move the design across the painted body. **Panels** can limit it to the sides, front or rear. The pattern recipe stores its style, colors and seed, so the browser can redraw it without running the prompt model. Save your current work before switching projects. Check the model and trim, inspect both sides and confirm the final PNG in Paint Shop.

## SpaceX collection

[Open the collection](https://charlesdegen.github.io/tesla-custom-wrap-skill/?gallery=spacex) or choose **Gallery → SpaceX** on your current Tesla. The six AI-created panoramas are independent fan artwork. SpaceX and Tesla have no affiliation with this project. [Artwork and logo sources](../docs/spaceflight-assets.md)

[![Gallery showing six photorealistic SpaceX fan scenes](../docs/images/spaceflight.png)](https://charlesdegen.github.io/tesla-custom-wrap-skill/?gallery=spacex)

| Design | Artwork |
| --- | --- |
| Starship · Mars orbit | A steel Starship above the canyons of Mars |
| Mechazilla · The catch | Super Heavy between the tower arms at sunrise |
| Falcon Heavy · Ascent | A triple-core launch over Earth’s blue horizon |
| Dragon · Aurora | A capsule over the northern lights and city lights |
| Starbase · Night launch | Starship lifting off over the Gulf at night |
| Mars · First outpost | An imagined settlement beneath red cliffs |

1. Choose **Model** and **Year & trim**. Select a scene to see it on the side of the car.
2. Under **Layers**, choose **Side logos**, **Front logo** or **Rear logo**. Drag on that part of the car, change the scale or use the eye icon to hide just that placement. Both side logos read left to right.
3. Choose the bottom layer to reposition the entire scene. Keep **Full body**, **Fill panels** and **Seamless wrap** for the continuous panorama. Orbit the car to inspect the hood, painted bumpers, trunk or tailgate, and both sides. Glass, lamps and unpainted trim stay clear.
4. Choose **Projects → Save project** to keep all four layers editable, or download a PNG for Paint Shop. **Undo** restores your previous design.

All six designs work with all 12 templates. The original illustrated and two-layer photo projects still open with their previous layouts. Select a fresh gallery scene to use the full-body projection.

## Submit a remix

**GitHub issues are public as soon as you submit them.** Your username, design title, JSON and any comments are visible to everyone. The gallery credits your GitHub username if the design is accepted.

1. Show the patterns and text you want to share. Hide imported images and any private layers.
2. Choose **Projects → Export remix**. This creates a local `remix-*.wrap.json` file. Exporting does not publish it.
3. Open the file in a text editor. Check the lettering, layer names and colors for anything private. The remix includes vehicle and placement settings. It omits prompt text, hidden layers, source images and undo history. A personal `wrap-*.wrap.json` project can contain the original photos.
4. Choose **Submit on GitHub** or [open the gallery form](https://github.com/charlesdegen/tesla-custom-wrap-skill/issues/new?template=gallery.yml). Paste the contents of the remix file. Credit the starter if you used one. Only submit work you have permission to share and let others remix.

## How entries reach the gallery

Maintainers review each submission before it can appear in the app. The site reads the published [gallery catalog](gallery.json). Filing an issue never changes the catalog by itself.

- Check the submitted JSON for private data, extra fields, hidden layers, image payloads and external references. Accept only visible `pattern` and `text` layers.
- Validate the project with [the project reader](https://github.com/charlesdegen/tesla-custom-wrap-skill/blob/main/pages/projects.js) in community mode. Render the named vehicle, inspect the placement and verify that the design can be remixed.
- Add the reviewed project to `gallery.json` in a pull request with a unique lowercase, hyphenated `id`, a short `title`, the public `author` credit and the `project` object. Keep the first three entries for featured designs. Link the submission issue for attribution.
- Refresh the [verified download bundle](../references/workflows.md#publish-the-download-gallery) when the artwork changes so the six views and PNGs match the new recipes.
