# Walker Lab

**[Open Simulation](https://valihar.github.io/Walker-Lab/)** · **[Explore Live](https://valihar.github.io/Walker-Lab/#live)** · **[Try GCR](https://valihar.github.io/Walker-Lab/#thesis/santiago)** · [Run locally](#run-locally)

Build a Walker constellation in 3D, watch laser links switch between satellites and follow a packet across the network. Use **Simulation** to compare routing algorithms, including **Geographic Checkpoint Routing (GCR)**. Open **Live** to explore satellite catalogues and see how Walker Lab estimates the orbital planes.

Walker Lab is a TypeScript app that runs in a WebGL 2 browser without a backend, API key, OMNeT++ or FLoRaSat.

[![Overview of Classroom Delta with 192 satellites in 12 planes, the shell editor on the left and four simulation views along the bottom](docs/constellation.png)](https://valihar.github.io/Walker-Lab/)

## Simulation

[Simulation](https://valihar.github.io/Walker-Lab/) opens in **Overview** with the **Classroom Delta** preset. Choose the **North Pole** camera and switch between **Walker Delta** and **Walker Star** to see how the planes spread around Earth.

Use the bottom-left toolbar to switch views. All four share the same constellation, clock, laser settings and routing policy. On desktop, press `H` to hide or show the side panel without shifting the globe or changing the zoom. Choose **Controls** to reopen the panel.

| Preview                                                                                                              | Try it                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [![Laser handover with the released link in dashed red and the new link in gold](docs/switch.png)](docs/switch.png)  | **Laser links** · [Open a handover](https://valihar.github.io/Walker-Lab/#handover). The old link is dashed red. Step forward twice to see the new link turn from gold to mint. Adjust the acquisition delay under **Timing**. |
| [![Two orbits of satellite P03 S06 with the yellow ground track over the Pacific](docs/flight.png)](docs/flight.png) | **Flight paths** · In **Classroom Delta**, find `P03 S06` and choose **1 plane**. Enable **Follow satellite** and set **Orbits ahead** to 2. Watch the yellow ground track shift west as Earth rotates.                        |
| [![Dijkstra route from Munich to Sydney paused at hop 3 of 7](docs/route.png)](docs/route.png)                       | **Packet route** · Start with **Classroom Delta** at time zero. Choose **Route only** and step forward twice. Dijkstra’s Munich–Sydney route is now at hop 3 of 7. Use **Compare** to try another algorithm.                   |

In **Overview**, sliders update the constellation immediately. For exact parameters, choose **Enter values**. You can switch views with an unfinished draft and use **Edit shell** to return to it. Choose **Apply constellation** or **Discard**. Loading a preset resets the scenario.

For hop-by-hop replay, select **Packet** to freeze the network at departure. **Moving mesh** recalculates routes as satellites move. Filtering planes or choosing **Route only** leaves the routing graph intact. Pause at a hop, inspect **Laser links** and return to resume. Changing the departure time, constellation or network starts a new route.

<details>
<summary>Controls, phone layout and keyboard shortcuts</summary>

Drag to rotate, scroll or pinch to zoom, and select a satellite to highlight its plane. Use **Visible layers** to combine overlays.

On phones, the view toolbar sits below playback. Tap **Controls** to open the panel under the globe preview. Tap the globe or the close button to return to the full view.

<p align="center">
  <img src="docs/phone.png" width="220" alt="Laser links on a phone with playback above the four views">
  <img src="docs/phone-controls.png" width="220" alt="Laser settings open below the globe with the view toolbar still available">
</p>

Tab to the selected view and use the arrow keys to move between tools. Press Enter or Space to select one. When the globe has focus, use the arrows to rotate, hold Shift for larger steps, press `+` or `-` to zoom, or press Home to reset the camera.

| Key                   | Action                                                  |
| --------------------- | ------------------------------------------------------- |
| `1` / `2` / `3` / `4` | Overview / Laser links / Flight paths / Packet route    |
| `5`                   | Open Live                                               |
| `Space`               | Play or pause                                           |
| `←` / `→`             | Step time or move one hop outside the globe and toolbar |
| `Esc`                 | Close the current dialog, menu, editor or panel         |
| `/`                   | Find a satellite                                        |
| `R`                   | Reset the camera                                        |
| `H`                   | Show or hide controls                                   |

</details>

## Experiment with Geographic Checkpoint Routing

In GCR, the sending station gives a packet an ordered list of geographic areas. Each satellite chooses a neighbour that can help reach the next area. **Greedy** aims directly at the destination. **Trace** adds intermediate targets.

[Open the thesis scenario](https://valihar.github.io/Walker-Lab/#thesis) to send a packet from the Technical University of Munich (TUM) to Sydney. Step forward one hop to see the packet approach the first of ten checkpoints. Choose **Inspect all hops** to see how each relay ranks its neighbours.

How big should a target be? One satellite can clear several overlapping targets at once. A single hop can also skip over a small target and send the packet on a long detour. Try the same policy on a route from TUM to Santiago.

[![GCR over one orbit with departure 8 selected. The 80% policy hits the hop limit and the 150% policy delivers in eight hops.](docs/sweep.png)](https://valihar.github.io/Walker-Lab/#thesis/santiago)

1. [Open the TUM–Santiago experiment](https://valihar.github.io/Walker-Lab/#thesis/santiago). Choose **Next failure** to jump to departure 8 of 48.
2. Select **Thesis example · 80%**. Use **Inspect all hops** to find where a relay sends the packet farther from the active target. This packet reaches the 64-hop inter-satellite limit.
3. At the same departure, choose **Compare → Uniform · 150%**. The wider transit areas let the packet reach Santiago in eight hops, including both ground links.

With the transit radius set to 80% of the satellite’s ground coverage radius, **38 of 48** simulated packets arrived. At 150%, **all 48** arrived. Repeat the comparison with Cupertino to see how the latitude limit affects delivery paths.

### Design your own GCR policy

[Open Configure GCR](https://valihar.github.io/Walker-Lab/#thesis/edit) or select a GCR algorithm in **Packet route**. The preview updates as you edit. Choose **Recompute route** to apply the draft.

- **Place checkpoints.** In Trace, try **Great circle** or use **Limit latitude** to keep target centres within the shell’s reach. Choose **Custom list** to reorder targets and edit each centre in degrees and radius in kilometres. The **June radius rule** starts at 150% and uses 100% from the first latitude adjustment onwards.
- **Change relay decisions.** Choose an uplink direction, set the hop limit or penalize one congested plane. At 50% status weight, a neighbour 400 km from the target scores as 800 km. The lowest score wins.
- **Test a downlink failure.** On the initial TUM–Sydney route, set **Downlinks** to **Nearest only**. Compare **Drop packet** with **Restricted flooding** to see whether a nearby relay can deliver it.

Use **Compare → Compare GCR over one orbit** to test your settings at 48 evenly spaced departures. Each column uses the same network for every policy. Choose a row to replay the selected departure.

<details>
<summary>See the TUM–Sydney route and its GCR Trace settings</summary>

[![GCR Trace at hop 2 of 14 from TUM to Sydney, with the first checkpoint circled on the globe](docs/trace.png)](https://valihar.github.io/Walker-Lab/#thesis)

[![Configure GCR with ten transit checkpoints, an 80% radius and a 64-hop inter-satellite limit](docs/gcr.png)](https://valihar.github.io/Walker-Lab/#thesis/edit)

</details>

[Read the routing review and full results](docs/routing.md)

## Live

Open [GPS](https://valihar.github.io/Walker-Lab/#live/gps), [OneWeb](https://valihar.github.io/Walker-Lab/#live/oneweb) or [Starlink](https://valihar.github.io/Walker-Lab/#live/starlink). The catalogue also includes Galileo, GLONASS, BeiDou, Iridium NEXT and space stations. Opening Live pauses Simulation. Return to **Simulation** to continue from the same view and packet position.

[![GPS snapshot in Live with 32 satellites grouped into six estimated orbital planes and one satellite selected](docs/live.png)](https://valihar.github.io/Walker-Lab/#live/gps)

1. Find a satellite by name or NORAD ID. Switch between **All**, **Shell** and **Plane** to isolate its neighbours.
2. Under **Inferred shells**, choose **Inspect**. Change **Grouping tolerance** and watch how the estimated plane count changes.
3. When **Edit as Walker** is available, open the estimate in Simulation. Review the geometry and phasing, then choose **Apply constellation**. The draft starts at `F = 0` because the plane spacing alone cannot determine phasing.

**How live is Live?** Walker Lab uses SGP4 to estimate positions at the displayed UTC time from [CelesTrak orbital elements](https://celestrak.org/NORAD/elements/). Positions update every second. The browser [caches each catalogue](src/feed.ts) for two hours, following [CelesTrak’s usage policy](https://celestrak.org/usage-policy.php). The panel shows when the data was fetched and the age of the orbital elements. Switch to **Simulation** to model laser links and routing.

Use **Import TLE / JSON** to load a file locally. It stays in memory on your device.

<details>
<summary>Catalogue formats, inference and cache behaviour</summary>

Iridium NEXT and Space stations use named two-line elements (TLEs). Other groups use [GP JSON](https://celestrak.org/NORAD/documentation/gp-data-formats.php) to preserve six-digit IDs. [Satellite.js](public/Satellite-LICENSE.txt) propagates the elements locally. Use the UTC controls to pause, jump ten minutes or return to the present. Old elements, orbital manoeuvres and clock errors reduce accuracy.

[Shell inference](src/catalog.ts) groups satellites by mean altitude and inclination at a common epoch, then clusters the right ascension of the ascending node (RAAN) around a circle. The draft uses the supported plane count and median population. Deployment orbits, drift and sparse coverage can split or merge groups. Delta-like and Star-like labels are estimates.

With storage enabled, the cache survives page reloads. [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API) let supported browsers coordinate downloads across tabs in one profile. If a refresh fails, Live marks the previous catalogue stale, keeps it visible and stops automatic retries.

</details>

## How the model works

[Walker geometry](src/orbit.ts) uses the [notation](https://help.agi.com/stk/content/stk/tools-12.htm) `i° : T/P/F` for inclination, total satellites, orbital planes and phasing. **Thesis Delta** is `53.2° : 1584/72/22` at 540 km. Each of its 72 planes carries 22 satellites. The phasing factor `F = 22` shifts satellites in adjacent planes by 5° along their orbits.

| Routing algorithm                      | How it chooses a path                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Dijkstra](src/routing.ts)             | Minimizes total 3D distance, including both ground links.                                      |
| [Breadth-first search](src/routing.ts) | Minimizes the number of hops, including both ground links.                                     |
| [GCR Greedy](src/geographic.ts)        | Ranks local neighbours against the destination.                                                |
| [GCR Trace](src/geographic.ts)         | Ranks local neighbours against the first outstanding checkpoint.                               |
| [DisCoRoute](src/discoroute.ts)        | Uses a fixed Walker Delta grid, flight direction and latitude to choose where to cross planes. |

Delay measures one-way propagation at 299,792.458 km/s. The model omits processing, queueing, bandwidth limits and transfers between shells. At 1× speed, playback stretches each trip to 12 seconds.

The GCR implementation draws on Valentin Hartig’s 2024 TUM master’s thesis _Segment Routing based on Geographic Checkpoints for Time-Varying Networks_ and the [LEO-NET paper](https://doi.org/10.1145/3697253.3697268). The [routing review](docs/routing.md) explains how the browser model differs from the original TCP simulation and compares all five methods on the same shell.

<details>
<summary>Orbit and laser link assumptions</summary>

Walker Lab models circular two-body motion over a spherical Earth with radius 6,371 km, gravitational parameter 398,600.4418 km³/s² and sidereal rotation period 86,164.0905 seconds. The first ascending node starts at Greenwich. Adjacent nodes are spaced by `360°/P` in Delta and `180°/P` in Star. Adjacent planes differ by `360° × F/T` along their orbits. The editor supports up to 8,192 simulated satellites per shell. The model omits drag, perturbations and collision avoidance.

The [link scheduler](src/topology.ts) pairs consecutive slots along each orbit and offers three ways to link adjacent planes.

- **Fixed offsets** minimize mean squared distance between paired slots over an orbit.
- **Thesis mesh** pairs corresponding slots and accounts for phase at the Delta wrap. Star leaves its seam open and requires matching directions and absolute latitudes of at most 70° at both endpoints.
- **Adaptive peers** propose the two nearest eligible satellites across the next boundary. Shorter proposals reserve their terminals first.

The optional fifth laser connects mutual nearest neighbours in different planes travelling in opposite directions, inspired by [Mark Handley’s inter-mesh links](https://doi.org/10.1145/3286062.3286075). The matching rule and timing are modelling choices.

Initial assignments start connected. By default, the scheduler updates every 10 seconds and a new cross-plane assignment takes 2 seconds to acquire. An acquiring laser cannot forward packets. Range, Earth obstruction, the latitude cutoff and direction constraints can also remove links between updates. Rewinding reconstructs the schedule.

[Replay the fifth-laser handover](https://valihar.github.io/Walker-Lab/#handover) and watch the **Handovers** panel count down the acquisition time.

</details>

<details>
<summary>Checkpoint reach and routing constraints</summary>

The [thesis preset](https://valihar.github.io/Walker-Lab/#thesis) uses a 25° elevation mask, ten intermediate targets with radii of 80% of the footprint radius and an exact destination.

[Geographic forwarding](src/geographic.ts) measures the surface distance `d` from the point directly below the satellite to the target centre. A transit checkpoint of radius `q` is reached when `d ≤ q`. At the destination, the whole uncertainty area must fit inside the footprint of radius `R`, so `d + q ≤ R`. The [routing review](docs/routing.md) covers access selection, neighbour ranking, loop detection and recovery.

[DisCoRoute](https://arxiv.org/abs/2208.02128) requires **Fixed offsets** or **Thesis mesh** on a Delta shell with at least three planes and two satellites per plane. A missing grid link stops the packet. Fifth-laser shortcuts are excluded.

</details>

## Run locally

Use Node.js 22.18 or newer, npm and a WebGL 2 browser.

```sh
git clone https://github.com/ValiHar/Walker-Lab.git
cd Walker-Lab
npm ci
npm run dev
```

Open the local URL printed by the development server.

| Command                 | Purpose                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `npm run check`         | Run model tests, type-check TypeScript and build the static site in `dist/`.            |
| `npm run preview`       | Serve the production build locally.                                                     |
| `npm run audit:routing` | Reproduce the [routing comparison](docs/routing.md) for Sydney, Santiago and Cupertino. |

With the development server still running, run the browser checks in a second terminal. Substitute the server’s URL if it uses a different port.

```sh
npm run test:browser -- http://localhost:5173/
npm run test:cache -- http://localhost:5173/
```

The tests use installed Google Chrome by default. Set `BROWSER_CHANNEL=chromium` to use an installed Playwright Chromium browser. Both suites use simulated catalogue responses to avoid polling CelesTrak.

<details>
<summary>Publish to GitHub Pages</summary>

GitHub Pages serves the root of `gh-pages`. The TypeScript source is on `main`. Run `npm run check` first. Create a separate checkout of the publishing branch once per clone.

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

Once [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) finishes publishing, verify the build.

```sh
npm run test:browser -- https://valihar.github.io/Walker-Lab/
npm run test:cache -- https://valihar.github.io/Walker-Lab/
```

</details>

## Credits

- The camera tools, playback dock and icon set adapt Valentin Hartig's [BMW-B48 viewer](https://github.com/ValiHar/BMW-B48). Its [MIT notice](public/Viewer-LICENSE.txt) is included.
- Daytime imagery comes from NASA Earth Observatory's [Blue Marble Next Generation with topography, July 2004](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/). City lights come from its [Black Marble 2016 colour composite](https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/).
- [Three.js](public/Three-LICENSE.txt) provides WebGL rendering and orbit controls. The self-hosted [Montserrat variable font](public/Montserrat-LICENSE.txt) is distributed through Fontsource.
