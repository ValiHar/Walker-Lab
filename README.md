# Walker Lab

[Open the interactive demonstrator](https://valihar.github.io/Walker-Lab/)

Explore a satellite shell in 3D, change its geometry and watch a packet travel through it. The simulation runs entirely in the browser. The orbit model, link selection, routing, rendering and interface logic are written in TypeScript. No server, API key, OMNeT++ or FLoRaSat installation is needed.

[![Walker Lab showing 192 satellites over the Earth](docs/constellation.png)](https://valihar.github.io/Walker-Lab/)

## A five-minute demonstration

1. **Constellation** — Start with Classroom Delta. Choose the North Pole camera and switch to Walker Star. The Star layout distributes its ascending nodes over half a turn. Switch back to Delta, isolate three planes and move the phasing slider. Zoom in to see the satellites move along their rings.
2. **Laser links** — Restore all planes. At the initial time the classroom shell has 192 in-plane and 192 cross-plane links. Lower the range to 500 km to disconnect the shell. Increase the range again, then lower the cross-plane cutoff to see the effect near the northern and southern limits.
3. **Flight paths** — Find `P03 S06` and choose two orbits ahead. Follow the satellite and press play. The yellow ground track shifts west as Earth rotates. Turn off Earth under Layers to see the full geometry.
4. **Packet route** — With the initial classroom settings, Munich to Sydney takes seven hops and about 66.71 ms of propagation. Select Route only and play, step to the next relay or jump to any stop under View all hops. Compare the distance and hop objectives. If the network is disconnected, Load connected example restores the initial time and link settings.

![Following a packet through six satellites](docs/route.png)

Drag to orbit, scroll or pinch to zoom and click a visible satellite to select it. On narrow screens the upper-left control opens the parameter drawer. The question mark opens a guide.

| Key     | Action                            |
| ------- | --------------------------------- |
| 1 to 4  | Choose a teaching view            |
| Space   | Play or pause                     |
| ← and → | Step one minute or one packet hop |
| /       | Find a satellite                  |
| R       | Reset the camera                  |
| H       | Show or hide parameters           |

## Run locally

Use Node.js 22.18+ or a recent 24+ release, npm and a WebGL 2 browser.

```sh
git clone https://github.com/ValiHar/Walker-Lab.git
cd Walker-Lab
npm ci
npm run dev
```

`npm run check` runs the model tests, type checking and production build. `npm run preview` serves the built files. To exercise the interface with Playwright, keep a local server running and point the browser suite at it. The default browser is installed Google Chrome. Set `BROWSER_CHANNEL=chromium` to use Playwright Chromium.

```sh
npm run test:browser -- http://localhost:5173/
```

## How the model works

- **[Orbit geometry](src/orbit.ts)** uses circular two-body motion with mean Earth radius 6,371 km, gravitational parameter 398,600.4418 km³/s² and a sidereal day of 86,164.0905 seconds. The first ascending node starts at Greenwich. The camera looks at an Earth-fixed frame. For altitude `h`, the angular rate is `sqrt(μ / (R + h)³)`.
- **Walker notation** `i° : T/P/F` specifies inclination, total satellites, planes and integer phasing. Each plane has `T/P` equally spaced satellites. Adjacent planes differ by `360° × F/T` along their orbits. The ascending nodes are spaced by `360°/P` for Delta and `180°/P` for Star. See the [STK Walker convention](https://help.agi.com/stk/content/stk/tools-12.htm).
- **[Optical links](src/network.ts)** connect consecutive slots and pair neighbouring planes using a fixed slot shift that minimizes mean squared separation over a revolution. Delta closes the final boundary. Star leaves the counter-rotating seam open. Range, Earth obstruction and a configurable latitude cutoff for cross-plane links determine availability.
- **Routing** uses Dijkstra's algorithm across eligible ground links and laser links. Distance weights edges by length. Hops weights each edge equally. Playback freezes satellite positions at departure. A packet moves along each chord in proportion to its length. The reported delay is distance divided by the speed of light in vacuum. At 1× playback a trip takes 12 seconds on screen.
- **[Presentation](src/scene.ts)** uses Three.js with camera-relative lighting for legibility. The marker size, atmosphere and lighting are illustrative. Selecting planes filters the view. Packet routing always uses the entire graph and has a separate route-only filter.

The presets are educational examples. This model omits perturbations, collision avoidance, pointing constraints, weather, bandwidth, processing, queueing and handovers. It uses no live telemetry.

## Publish to GitHub Pages

GitHub Pages serves the root of `gh-pages`. The TypeScript source is on `main`. Run `npm run check` first. For the first deployment from a fresh clone create a separate local checkout of the publishing branch.

```sh
git clone --branch gh-pages --single-branch https://github.com/ValiHar/Walker-Lab.git .cache/pages
```

For a release, update that checkout, build the static files into it and review the staged changes before pushing.

```sh
git -C .cache/pages pull --ff-only
npm run build -- --outDir .cache/pages
git -C .cache/pages add --all
git -C .cache/pages diff --cached --stat
git -C .cache/pages commit -m "Publish Walker Lab"
git -C .cache/pages push origin gh-pages
```

After [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) finishes, verify the site with `npm run test:browser -- https://valihar.github.io/Walker-Lab/`.

## Credits

- The camera tools, playback dock and icon set adapt Valentin Hartig's [BMW-B48 viewer](https://github.com/ValiHar/BMW-B48). Its [MIT notice](public/Viewer-LICENSE.txt) is included.
- Daytime imagery comes from NASA Earth Observatory's [Blue Marble Next Generation with topography, July 2004](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/). City lights come from its [Black Marble 2016 colour composite](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/).
- [Three.js](public/Three-LICENSE.txt) provides WebGL rendering and orbit controls. The self-hosted [Montserrat variable font](public/Montserrat-LICENSE.txt) is distributed through Fontsource.
