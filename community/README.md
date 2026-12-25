# Wrap Studio gallery

[Open Wrap Studio](https://charlesdegen.github.io/tesla-custom-wrap-skill/) and choose a gallery design to remix. Try **Alpine Glow** for a sunset over the mountain ridges, **Chicane** for a racing stripe or **Deep Current** for flowing lines. The nine originals are credited to Wrap Studio.

Each starter is an editable project. The pattern recipe stores its style, colors and seed, so the browser can redraw it without running the prompt model. Save your current work before switching projects. Check the model and trim, inspect both sides and confirm the final PNG in Paint Shop.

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
