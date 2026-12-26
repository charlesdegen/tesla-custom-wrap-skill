# Spaceflight gallery assets

## SpaceX wordmark

The [gallery](../community/README.md) contains independent fan designs. SpaceX and Tesla have no affiliation with this project and do not endorse it. The SpaceX name and wordmark belong to SpaceX. The project license grants no trademark rights. Review [SpaceX’s trademark guidance](https://www.spacex.com/trademark) before reusing the mark.

[The wordmark renderer](../pages/flight-logo.js) uses the vector from the [SpaceX homepage](https://www.spacex.com/) header. The `spx-logo-svg` component in the [source bundle](https://www.spacex.com/main.ae3c15bf03a90f46.js) contains a single path with 11 contours. Wrap Studio keeps the original `0 0 147 19` view box, scales both axes equally and renders the mark in white. The browser needs no external font or logo request.

To verify the source geometry, concatenate the renderer’s path strings without separators and compare them with the component’s SVG `d` attribute. The SHA-256 of that UTF-8 string is `db4392eefc6bdf196d821d7243bc230d029281d0df768e76d98b96a9b45efe8c`.

## Scene artwork

The [six panoramas](../pages/flights/) are AI-generated fan artwork for Wrap Studio. Each is a 2048 × 683 WebP. Treat the imagery as an illustration, including the vehicle details and the imagined missions at Mars. For real mission context, see [SpaceX’s account of the first booster catch](https://www.spacex.com/launches/starship-flight-5) and [Starbase overview](https://www.spacex.com/vehicles/starship/assets/media/Starbase%20Overview.pdf).

The studio fetches the panoramas from the same Pages site when the full gallery opens or a saved flight design loads. Project files store fixed scene IDs, placement settings and the logo recipes. They contain no external image URLs.

The six `flight-v2-*` recipes use the shared [Seamless wrap projection](panel-alignment.md#full-body-flight-scenes) and three `spacex-wordmark-v2` layers. Earlier four-layer projects with **Blend colors** retain their panorama setting. Pick **Seamless wrap** to use the latest image filtering. A soft shadow travels with each vector so that white letters remain visible over sunlit terrain and exhaust. Hiding a layer removes its shadow as well.

Keep the six image files stable. The two-layer `flight-v1-*` projects and `spacex-wordmark` use the same files with the original framing and logo treatment. The earlier illustrated `starship`, `falcon` and `dragon` recipes still use their original procedural renderer.
