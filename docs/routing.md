# Checking the Walker Lab routes

[Open the GCR editor](https://valihar.github.io/Walker-Lab/#thesis/edit) · [Replay the Santiago experiment](https://valihar.github.io/Walker-Lab/#thesis/santiago)

Walker Lab uses a single moving Walker shell. At each departure, every router sees the same physical links. The routing methods differ in which information they use and how they choose access satellites. The built-in comparison answers a simulation question. How sensitive is this policy to departure time and checkpoint placement on this particular network?

## Reproduce a dropped packet

1. Open the Santiago experiment above. Alternatively, start with **Thesis Delta**, select **Packet route** in the View menu, change the destination to Santiago at time zero and open **Compare → Compare GCR over one orbit**.
2. Select **Next failure**. At the eighth departure (about 833.83 s), select **Thesis example · 80%**. The first seven departures succeeded. Use **Inspect all hops** to see where the packet moved away from its active target.
3. At the same departure, open **Compare** and choose **Uniform · 150%**. The packet can now clear larger transit areas. Check the number of instructions that individual satellites clear.
4. To change only the radius in your own configuration, use **Configure GCR**. Selecting a named preset resets GCR to ten targets, exact egress, quadrant access, equal status and a 64-ISL limit. It preserves the mesh, downlink setting, stations and departure.

![Paired GCR runs showing delivery failures and successful hop counts](sweep.png)

## Sources and implementation choices

The protocol references are V. L. Hartig, *Segment Routing based on Geographic Checkpoints for Time-Varying Networks*, TUM master's thesis (2024), sections 4.3, 5.2 and 6.2, and [Hartig et al., LEO-NET 2024, sections 3–4](https://www.nitindermohan.com/documents/2024/pubs/segmentRoutingLEONET24.pdf). The archived FLoRaSat implementation is a separate reference for identifying differences. The TypeScript model runs independently.

| Rule | Walker Lab behaviour and scope |
| --- | --- |
| [Greedy and Trace](../src/geographic.ts) | Greedy carries one destination. Trace places `n` transit centres at fractions `i/(n+1)` along the great circle, then appends the destination. See thesis Algorithm 1 and paper section 3.3. |
| Placement | **Great circle** preserves every centre. **Limit latitude** clamps the signed latitude to the shell's reachable band. A configurable inset and manual lists are experiments. The 80% example follows thesis Figure 6.2 and section 6.2.2. The later June generator starts at 150% and carries 100% forward after the first clip. We retain the southern sign and use spherical arcs throughout. The later simulator instead assigned positive inclination on both hemispheres and used a chord for the footprint. |
| [Access](../src/geographic.ts) | Thesis Algorithms 2–3 prefer ascending for northeast or southwest destinations and descending otherwise. The first target determines distance within that track. We wrap longitude across the date line, break ties by satellite ID and allow the other track if the first is absent. Equatorial shells use either direction. A user override changes this preference. |
| Reach | With nadir distance `d`, footprint radius `R` and checkpoint radius `q`, transit requires `d ≤ q` and the destination requires `d + q ≤ R`. The egress radius is limited to half the footprint. Thesis Algorithm 5 computes an allowable distance but line 10 compares with the raw radius. We follow the geometry in section 4.3.1 and [paper section 3.2 and Figure 1](https://www.nitindermohan.com/documents/2024/pubs/segmentRoutingLEONET24.pdf#page=3), including equality at the boundary. The original handler used a strict inequality. |
| Forwarding | Algorithms 4 and 6 clear consecutive reached targets in order and exclude the sender. Each relay minimizes `distance / weight` using current neighbours. The default weight is 1. Choosing a plane and weight is a controlled congestion experiment. The thesis leaves the weight function open. Queueing, beacon exchanges and inter-shell forwarding are outside this model. |
| Delivery | The origin cannot check remote coverage. By default a satellite covering the destination drops a packet if its downlink is missing, following the prototype. The optional recovery follows Algorithm 7 and section 4.3.5. Flood copies keep a visited path. Inside the acceptance region all satellite neighbours are eligible. Outside, only closer neighbours are eligible. Cross-links back to an earlier sender suppress loops. The demo additionally accepts one copy per relay and visits in hop order. It replays the first successful branch or reports the search result at the trigger satellite. |
| Termination | The hop limit counts ISLs, including recovery hops. A repeated sender, relay and active checkpoint is a loop in a fixed snapshot. The demo can detect it early. The prototype used IPv4 TTL. A drop retains the partial route. |
| [Dijkstra and BFS](../src/routing.ts) | Both have the full graph. Dijkstra minimizes 3D link distance, like the archived Topologic method. BFS minimizes link count. Both include the two ground links. BFS is an additional baseline. |
| [DisCoRoute](../src/discoroute.ts) | [Stock, Fraire and Hermanns, Figure 3 and Algorithms 3–4](https://arxiv.org/pdf/2208.02128#page=6) address satellite pairs on a fixed Delta grid. Here each station uses the nearest visible satellite. The search uses actual slot shifts including wraparound. It maximizes the latitude reward for cross-plane steps for matching directions and minimizes it for along-plane steps for opposite directions. A missing required link stops the packet. Extra crossing lasers and adaptive meshes are outside this grid model. |

The DisCoRoute hop count applies to the selected satellite pair. Choosing the two individually nearest access satellites can produce a long satellite route even when BFS finds a short path between the ground stations. A minimum number of ISLs also need not minimize total distance.

## Measurement and limits

Run `npm run check` for the [model tests](../tests/research.test.ts). They check Dijkstra and BFS against independent edge relaxation using a separate elevation calculation. DisCoRoute reproduces the three-hop path in Figure 3 and matches BFS for 2,500 ordered pairs on each of two complete 50-satellite grids. Separate tests check GCR ingress, weighted ranking, ordered consumption, geometry, loops, downlink loss and the recovery budget.

Run `npm run audit:routing` for the [paired experiment](../tests/audit.ts) below. Use the same model for all destinations and methods. The example uses 72 planes × 22 satellites, 53.2° inclination, F = 22 and 540 km altitude with the thesis mesh, 25° elevation and all visible downlinks. Coordinates follow Table 5.1 with the stations projected onto the spherical surface. All 48 departures use `t = k × period / 48` for `k = 0…47`. The interface starts its sweep at the selected time.

The delivery column counts every departure. Hops include both ground links. Median and P95 use nearest ranks among successful deliveries. Delay measures one-way propagation in vacuum, excluding processing, queueing and other copies sent during recovery.

| Destination | Method | Delivered | Median hops | P95 hops | Median ms | Failures |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Sydney | Dijkstra | 48/48 | 11.00 | 14.00 | 61.04 | — |
| Sydney | BFS | 48/48 | 11.00 | 11.00 | 63.85 | — |
| Sydney | DisCoRoute | 48/48 | 21.00 | 32.00 | 86.25 | — |
| Sydney | Greedy | 48/48 | 14.00 | 20.00 | 75.46 | — |
| Sydney | Thesis example · 80% | 48/48 | 16.00 | 19.00 | 74.94 | — |
| Sydney | Uniform · 150% | 48/48 | 13.00 | 16.00 | 62.91 | — |
| Sydney | June · 150% → 100% | 48/48 | 13.00 | 16.00 | 62.91 | — |
| Santiago | Dijkstra | 48/48 | 8.00 | 9.00 | 45.34 | — |
| Santiago | BFS | 48/48 | 8.00 | 9.00 | 45.60 | — |
| Santiago | DisCoRoute | 48/48 | 29.00 | 41.00 | 102.25 | — |
| Santiago | Greedy | 48/48 | 8.00 | 9.00 | 46.67 | — |
| Santiago | Thesis example · 80% | 38/48 | 28.00 | 64.00 | 128.70 | 10 hop limit |
| Santiago | Uniform · 150% | 48/48 | 8.00 | 9.00 | 45.42 | — |
| Santiago | June · 150% → 100% | 48/48 | 8.00 | 9.00 | 45.42 | — |
| Cupertino | Dijkstra | 48/48 | 11.00 | 12.00 | 37.64 | — |
| Cupertino | BFS | 48/48 | 9.00 | 10.00 | 39.37 | — |
| Cupertino | DisCoRoute | 48/48 | 31.00 | 45.00 | 119.67 | — |
| Cupertino | Greedy | 48/48 | 22.00 | 26.00 | 97.17 | — |
| Cupertino | Thesis example · 80% | 48/48 | 25.00 | 53.00 | 94.26 | — |
| Cupertino | Uniform · 150% | 48/48 | 23.00 | 24.00 | 92.03 | — |
| Cupertino | June · 150% → 100% | 48/48 | 24.00 | 28.00 | 93.89 | — |

The Santiago example shows how smaller checkpoints can cause repeated detours. The June and uniform 150% radii agree on Sydney and Santiago because their path centres stay within the latitude band. The Cupertino arc leaves that band. Its profile comparison illustrates the difference between the two radius rules.

These are deterministic snapshot samples. The constellation starts with an ascending node at Greenwich and a spherical Earth of radius 6,371 km. The computed two-body period is about 5,718 seconds. The thesis used a 2020 epoch, a 5,764-second experiment, 100 ms updates and TCP traffic. The archived Topologic configuration also uses a different shell. This exercise cannot validate the original RTT measurements or establish a universally best checkpoint radius.
