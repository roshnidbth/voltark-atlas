# VoltArk

**One electric bus fleet, two jobs: evacuate people without cars before a cyclone floods the city, then keep its shelters, clinics, water pumps and phone towers powered after the storm, without trading a single evacuee for power.**

Entry to the 2027 WFEO Hackathon on Sustainable Transport Engineering. It answers Challenge 4, Resilient Urban and Territorial Transport Systems (SDG 11), and also serves SDG 7, SDG 3 and SDG 9.

## The idea

VoltArk treats a city's electric bus fleet, and the batteries it retires, as one energy system with two jobs:

1. **Flood clock.** The flood forecast becomes a closing time for every road: the moment the water passes 30 cm, the deepest a bus can safely drive through. Trips use only roads that stay open for the whole trip plus a 45-minute margin. Every 15 minutes, tide and river gauges are compared with the forecast. If the water runs high, every route is re-checked on a worse flood clock.
2. **Evacuate, lives first.** Buses go first to the stops whose streets flood first. Wheelchair users and older people board first, using the ramps of low-floor buses. Evacuation may spend every kilowatt-hour it needs, and every trip ends before gale-force winds stop all driving.
3. **Bridge the gale night.** The buses reach the gale almost empty. Each shelter therefore keeps one retired bus battery (150 kWh) that is full when the grid goes off. It carries the night when no bus can move.
4. **Relay.** When the wind drops, the buses become energy couriers. They recharge at the depots from rooftop solar and second-life banks, then park at whichever site is darkest. They export power through a bidirectional unit (ISO 15118-20), serving essential loads first.

## Results

The case study is a synthetic coastal city of 766,698 residents. It has 24 buses of 250 kWh each and a 72-hour blackout.

| | Business as usual | Flood clock only | VoltArk |
|---|---|---|---|
| People who need a bus who are evacuated | 91.8% | 98.8% | 98.8% |
| People left behind (physical limit: 123) | 2,244 | 331 | 331 |
| Coastal settlements left behind | 13.8% | 1.7% | 1.7% |
| Buses trapped by water | 1 (68 people aboard) | 0 | 0 |
| Bus-hours driven in gale-force wind | 2.6 | 0.3 | 0 |
| Essential load powered during the blackout | 0% | 0% | 78% (71% on the gale night) |

The model was also run on **60 storms** sampled by Latin hypercube:

- No VoltArk bus was trapped, and none drove in the gale. Business as usual trapped 213 buses with 10,873 people aboard, across 52 storms.
- The median share of people evacuated was 97.4% with VoltArk and 87.9% with business as usual.
- VoltArk powered a median 77% of essential load.

A hard 30% battery reserve would raise power to 89%, but it would leave 177 more people in the flood zone. That is why the default is lives first.

## Run it

Open `index.html` in any modern browser. Nothing needs to be installed.

To serve it locally instead, run this and then open http://127.0.0.1:8765:

```
python -m http.server 8765
```

- **Choose what to watch.** Pick a strategy, then press **Play** or drag the time slider. Hover over stops and sites for details. Space plays and pauses, and the arrow keys step through time.
- **Your city.** Choose one of four storms and change eleven parameters, then press **Re-run the storm**.
- **Panels.** The page also shows 60 storms, who is left behind, the fleet schedule with trip sheets and stop text messages, the energy ledger, the reserve trade-off, design levers, the electrical design and the costs.
- **Tour.** **Play the 3-minute tour** gives a captioned walkthrough with optional voice.
- **Links to a moment.** `#at-<minutes>-<strategy>` opens a given moment, for example `#at-1050-usual`.

To regenerate the analysis and the written submission:

```
node tools/analyze.js
node docs/build-report.js
```

Then print `docs/submission.html` to PDF.

## Tests

```
npm test
```

There are 17 tests, using Node's built-in runner with no dependencies. They check:

- people are conserved;
- every kWh in the batteries and shelter packs is accounted for;
- nobody beats the physical limit;
- no VoltArk bus is trapped or drives in the gale in any storm preset;
- VoltArk evacuates exactly as many people as the flood clock alone;
- gauges catch a bad forecast;
- shelter packs light the gale night without costing an evacuee;
- runs are reproducible.

## Files

| File | What it is |
|---|---|
| `engine.js` | The model: city, flood, flood clock and gauges, time-dependent routing, dispatch, power planner, shelter packs, solar relay, energy ledger, storms and costs. It is about 1,100 lines with no dependencies. |
| `mapdraw.js` | The map renderer, shared by the prototype and the video renderer. |
| `app.js`, `index.html`, `style.css`, `sld.svg` | The interactive prototype. |
| `tools/analyze.js` | Runs the 60-storm ensemble, the fleet-size curve, the sensitivities and the storm presets, and writes `analysis.json` and `analysis-data.js`. |
| `test/engine.test.js` | Automated tests. |
| `docs/build-report.js`, `docs/submission.template.html` | Generate the written submission from the model, so its numbers always match the prototype. |
| `docs/VoltArk-written-submission.pdf` | The written submission: technical design, electrical design, prototype, results, feasibility study. |
| `docs/video-script.md` | The video script and how the narrated video is made. |
| `video/` | The automatic video renderer and its narration. |

## Assumptions and limits

- The city, its population and the storms are synthetic. They are built to resemble a low-lying city on the Bay of Bengal, so the results show how the method behaves; they are not forecasts for a real place.
- Flooding comes from a screening-level model of storm surge, river rise and rain ponding over a terrain surface. In deployment, VoltArk reads depth grids from a hydraulic model or the official forecast, together with live gauges.
- Speeds, boarding times, readiness of evacuees, site loads, second-life capacity and costs are stated assumptions. They can be changed in `engine.js`, and the main ones can also be changed in the page.
- Each run is deterministic.

## Use of AI

As the hackathon rules allow, the team used an AI assistant (Claude, by Anthropic) to help write the simulator code and draft the written submission. Every number and figure comes from this open-source model and can be reproduced.

## License

MIT
