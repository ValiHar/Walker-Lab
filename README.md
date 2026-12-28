# Walker Lab

[Open the interactive demonstrator](https://valihar.github.io/Walker-Lab/)

Explore a satellite shell in 3D, change its geometry and watch a packet travel through it. The simulation runs entirely in the browser. Live reads public orbital elements from CelesTrak. The orbit model, link selection, routing, rendering and interface logic are written in TypeScript. No server, API key, OMNeT++ or FLoRaSat installation is needed.

[![Walker Lab showing 192 satellites over the Earth](docs/constellation.png)](https://valihar.github.io/Walker-Lab/)

## Try the experiments

[Configure GCR](https://valihar.github.io/Walker-Lab/#thesis/edit) · [Explore a failed delivery](https://valihar.github.io/Walker-Lab/#thesis/santiago) · [Compare the thesis routes](https://valihar.github.io/Walker-Lab/#thesis) · [Watch a laser switch](https://valihar.github.io/Walker-Lab/#handover) · [Open the live sky](https://valihar.github.io/Walker-Lab/#live)

**Simulation** keeps one shell, clock, laser configuration and routing policy. The **View** selector at the top of the control panel changes what you see. **Edit shell** is available from every specialized view. Choosing a preset loads that scenario's starting settings. The Layers menu lets you combine overlays.

1. In **Overview**, use **Enter values** for exact Walker parameters or adjust the sliders. Compare Delta and Star from the North Pole camera. Isolate three planes and change F. The editor accepts up to 8,192 simulated satellites per shell.
2. In **Laser links**, try a fifth-laser switch in Classroom Delta or select Adaptive Delta and choose **Next handover**. The dashed red line marks the released peer. Gold indicates acquisition. The replacement turns mint once it can carry a packet. Step a second at a time or play at 1×. Change the scheduling interval and acquisition delay under **Timing**.
3. In **Flight paths**, find `P03 S06` and follow it for two orbits. The yellow ground track shifts west as Earth rotates. Turn off Earth under Layers to see the full geometry.
4. In **Packet route**, load Thesis Delta and compare the algorithms from TUM to Sydney, Santiago or Cupertino. Pick a result to replay. **Inspect all hops** explains each choice. **Moving mesh** recomputes routes as orbital time moves. Switching back to **Packet** freezes that departure for slow-motion playback.

**Live** pauses the simulation. Return to Simulation to resume the same view and departure. Choose [GPS](https://valihar.github.io/Walker-Lab/#live/gps), [OneWeb](https://valihar.github.io/Walker-Lab/#live/oneweb) or [Starlink](https://valihar.github.io/Walker-Lab/#live/starlink). Search by name or NORAD ID. Select a shell or plane, inspect the node distribution and change the grouping tolerance. Edit an inferred Walker shell to experiment with its approximate geometry.

![Following Trace across a geographic checkpoint](docs/trace.png)

Drag to orbit, scroll or pinch to zoom and click a satellite to select it. On narrow screens the upper-left control opens the parameter drawer. The question mark opens a guide.

| Key     | Action                                             |
| ------- | -------------------------------------------------- |
| 1 to 4  | Choose a simulation view                           |
| 5       | Open Live                                          |
| Space   | Play or pause                                      |
| ← and → | Step the active clock or advance by one packet hop |
| /       | Find a satellite                                   |
| R       | Reset the camera                                   |
| H       | Show or hide parameters                            |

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
npm run test:cache -- http://localhost:5173/
npm run audit:routing
```

## Simulation and data

### Walker geometry

[Orbit geometry](src/orbit.ts) uses circular two-body motion about a spherical Earth of radius 6,371 km, gravitational parameter 398,600.4418 km³/s² and sidereal rotation period 86,164.0905 seconds. The first ascending node starts at Greenwich. Lighting follows the camera. The model omits perturbations, collision avoidance and atmospheric drag.

The [Walker convention](https://help.agi.com/stk/content/stk/tools-12.htm) `i° : T/P/F` specifies inclination, satellite count, plane count and integer phasing. Each plane has `T/P` equally spaced satellites. Adjacent planes differ by `360° × F/T` along their orbits. The ascending nodes are spaced by `360°/P` for Delta and `180°/P` for Star.

### Optical topology

![A laser terminal changing peers](docs/switch.png)

The [link scheduler](src/topology.ts) builds a fresh assignment from orbital positions at each scheduling boundary. Consecutive slots provide the two along-track links. Three options control neighbouring planes.

- **Fixed offsets** minimize mean squared distance between paired slots over an orbital revolution.
- **Thesis mesh** pairs corresponding slots and accounts for phase at the Delta wrap. Star leaves its seam open and requires matching directions and a latitude of at most 70° at both endpoints.
- **Adaptive peers** let each satellite propose its two nearest eligible peers across the next boundary. Shorter proposals reserve their terminals first. Each side can serve one peer.

The optional fifth laser uses mutual nearest neighbours in different planes travelling in opposite directions. This experiment takes inspiration from [Mark Handley's inter-mesh links](https://doi.org/10.1145/3286062.3286075). The specific matching rule, scheduling interval and acquisition delay are modelling choices.

Assignments start connected at time zero. By default the scheduler revisits them every 10 seconds. A new cross-plane assignment takes 2 seconds to acquire. An acquiring link cannot forward packets. Range, Earth obstruction, the latitude cutoff and direction constraints can also remove links between updates. Rewinding reconstructs the schedule from simulation time. The display counts a switch for each terminal that changes directly between two peers at an update. The plane filter only changes the display.

### Routing experiments

[Route computation](src/routing.ts) receives a common graph at departure. A ground link must meet the chosen elevation mask. The downlink setting can restrict the receiving station to the nearest visible satellite or simulate an outage. The route includes access, relay and egress hops. Distance is the sum of the three-dimensional link lengths. Delay is the one-way propagation time at 299,792.458 km/s. The animation expands one trip to 12 seconds at 1×. Processing, queueing, bandwidth, and multi-shell transitions are omitted.

| Algorithm            | Decision rule                                                                                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Dijkstra             | Minimize total distance across the graph including both ground links.                                                                  |
| Breadth-first search | Minimize the number of links including both ground links.                                                                              |
| GCR Greedy           | Carry a single geographic egress target and choose each relay locally.                                                                 |
| GCR Trace            | Follow ordered great-circle checkpoints and then the egress target.                                                                    |
| DisCoRoute           | Use fixed Walker Delta offsets to determine horizontal and vertical steps. Flight direction and latitude decide where to cross planes. |

[Geographic forwarding](src/geographic.ts) follows Valentin Hartig's 2024 TUM thesis _Segment Routing based on Geographic Checkpoints for Time-Varying Networks_, sections 4.3 and 6.2, and the [GCR paper](https://doi.org/10.1145/3697253.3697268). The ingress chooses the closest visible access satellite to the first target in the preferred orbital direction. The quadrant is based on the destination with wrapped longitude. An empty preferred set falls back to the other direction.

Each relay clears consecutive reached targets, excludes the sender and ranks connected neighbours by surface distance to the active target divided by a status weight. Weights default to one. Trace uses spherical interpolation and clips excess latitude to the reachable band. Transit reach compares nadir distance with the transit radius. For egress the full uncertainty area must fit in the footprint. This follows the geometric criterion in section 4.3.1 and the paper where the final comparison in thesis Algorithm 5 is ambiguous. A repeated forwarding state, exhausted hop budget or dead end returns a replayable partial path with the drop reason.

**Thesis Delta** uses `53.2° : 1584/72/22` at 540 km, a 25° elevation mask, ten intermediate targets with 80% footprint radii and a point destination. The station coordinates follow thesis Table 5.1. The initial phase, spherical Earth, idealized radios and timing affect the result. This preset illustrates the algorithms. It cannot reproduce the original TCP measurements.

[DisCoRoute](src/discoroute.ts) implements the two-ended latitude decisions in [Stock, Fraire and Hermanns, Algorithms 3 and 4](https://arxiv.org/abs/2208.02128). The access and egress satellites minimize their own slant ranges. A search over signed grid displacements accounts for wraparound and the actual per-plane slot shifts. This method requires a fixed Delta grid and ignores extra crossing lasers. An unavailable required edge stops the packet. There is no fallback to another routing algorithm.

### Configure GCR

![GCR policy editor](docs/gcr.png)

Select **GCR · Trace** or **GCR · Greedy** and choose **Configure GCR**. The preview updates as you edit. **Recompute route** applies the changes. Closing the editor discards the draft.

- Trace can follow the shortest arc, limit latitude with an adjustable inset, use the June radius rule or follow a **Custom list**. The custom list begins with the generated points. Change individual latitudes, longitudes and radii, move targets up or down, insert or remove them. Custom coordinates stay fixed as the endpoints move.
- Both GCR policies support uplink preferences, egress uncertainty, an inter-satellite hop budget and a status penalty for a chosen plane. Try **Nearest only** downlinks on the initial TUM–Sydney example. Compare **Drop packet** with **Restricted flooding**.
- **Compare → Compare GCR over one orbit** samples 48 departures on the current shell. Use **Next failure** or the time slider, then select any row to replay that policy at the chosen time.

The [routing review and paired experiment](docs/routing.md) map the implementation to the thesis, paper and simulator, explain the limits of each method and report results for every destination. Run `npm run audit:routing` to reproduce the table.

### Live catalogue and inference

The browser reads [CelesTrak GP elements](https://celestrak.org/NORAD/elements/) directly. Iridium NEXT and Space stations use named two-line elements. GPS, Galileo, GLONASS, BeiDou, OneWeb and Starlink use [GP JSON with OMM fields](https://celestrak.org/NORAD/documentation/gp-data-formats.php) to preserve six-digit catalogue IDs. You can also import a TLE or GP JSON file locally. Files stay in memory and are never uploaded.

[Satellite.js](public/Satellite-LICENSE.txt) propagates the elements with SGP4 to the displayed UTC time. Positions update once per second. The controls pause, jump ten minutes or return to the present. The selected object's element age and feed download time are separate. Older elements, manoeuvres or an inaccurate device clock reduce accuracy. The positions are estimates without live telemetry or operator link data.

The [browser cache](src/feed.ts) stores validated public elements separately for each group for two hours, following [CelesTrak's usage policy](https://celestrak.org/usage-policy.php). The Live panel shows where the data came from and the next check time. Changing the clock, following a satellite and regrouping planes use local calculations. Imported files are never saved in the public feed cache.

- **Memory cache** reuses elements in the open page. **Browser cache** also works after reloads when browser storage is available. Tabs in the same browser profile and storage partition use [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) where supported to coordinate downloads.
- **Stale cache** keeps old elements visible while the active Live view checks for updates. Invalid catalogues and HTTP errors leave the last usable copy intact. A failed refresh displays a warning and stops automatic retries.
- Each device or browser profile maintains its own cache. Clearing site data removes it. Automated browser tests use generated input to avoid polling public services.

[Inference](src/catalog.ts) groups mean altitudes and inclinations at a common epoch. Within each band, it starts after the widest empty angular gap and clusters right ascensions of the ascending node (RAAN) on a circle. The inspector exposes tolerances and counts small clusters separately. Delta-like and Star-like labels are hints from inclination and angular span. Transfer orbits, drift, sparse coverage and unequal populations can distort them. The editor uses supported plane count and median population as a draft. F starts at zero because spacing alone does not determine phasing. Simulated links and routes apply only to the editable model.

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
