# VoltArk

**One electric bus fleet, two jobs: evacuate people without cars before a cyclone floods the city, then keep its shelters, clinics, water pumps and phone towers powered after the storm.**

Entry to the 2027 WFEO Hackathon on Sustainable Transport Engineering. It answers Challenge 4, Resilient Urban and Territorial Transport Systems (SDG 11), and also serves SDG 7, SDG 3 and SDG 9.

## The idea

A city's electric bus fleet has a battery budget that can be spent twice:

1. **Flood clock.** The flood forecast is turned into a closing time for every road: the moment the water passes 30 cm, the deepest a bus can safely drive through. Trips are planned only on roads that stay open for the whole trip plus a safety margin.
2. **Evacuate.** Buses go first to the stops whose streets will flood first. Wheelchair users and older people board first, using the ramps of low-floor buses. Every trip finishes before gale-force winds stop all driving.
3. **Hold back.** A chosen share of every battery is kept for the outage. The model shows exactly what that reserve costs in evacuees and what it buys in power.
4. **Energize.** Before the winds arrive, buses park at shelters, health centres, water pumps and telecom towers. They export power through a bidirectional charger (ISO 15118-20) or an on-board inverter, serving essential loads first.
5. **Relay.** When a bus runs low and the roads reopen, it recharges from solar at a depot and goes back to whichever site is darkest.

## Case-study results

The case study is a synthetic coastal city of 766,698 residents, with 24 buses of 250 kWh each and a 72-hour outage:

| | Business as usual | Flood clock only | VoltArk |
|---|---|---|---|
| People who need a bus who are evacuated | 91.8% | 98.8% | 98.3% |
| People left behind | 2,244 | 335 | 459 |
| Buses trapped by water | 1 (68 people aboard) | 0 | 0 |
| Bus-hours driven in gale-force wind | 2.6 | 0 | 0 |
| Essential load powered during the blackout | 0% | 0% | 63% |

Holding back 25% of each battery costs 122 evacuees (0.4%) and raises essential power from 50% to 63%. When the flood is 25% worse than forecast, business as usual traps 7 buses and VoltArk traps none.

## Run it

Open `index.html` in any modern browser. Nothing needs to be installed.

To serve it locally instead:

```
python -m http.server 8765
```

Then open http://127.0.0.1:8765.

- Pick a strategy, press **Play** or drag the time slider, and hover over stops and sites for details.
- **Your city** has nine parameters, including fleet size, battery, reserve, export power, solar, outage length, forecast error, safety margin and the share of residents who need a bus. After changing them, press **Re-run the storm**.
- **Play the 5-minute tour** gives a captioned walkthrough with optional voice narration. It is used for the video.
- `#at-<minutes>-<strategy>` opens a given moment, for example `#at-1050-usual`.

## Tests

```
npm test
```

There are 11 tests, using Node's built-in runner with no dependencies. They check that the network is connected and that sites sit on dry ground. They also check that people are conserved and shelters never overfill, and that the planned strategies never trap a bus or drive in the gale. The rest cover batteries never running flat, the reserve trade-off, robustness to a bad forecast, and determinism.

## Files

| File | What it is |
|---|---|
| `engine.js` | The model: city, flood, flood clock, time-dependent routing, dispatch, power planner, solar relay and metrics. It is about 850 lines with no dependencies. |
| `app.js`, `index.html`, `style.css` | The interactive prototype: map, playback, comparisons, reserve frontier, timeline, inputs, cost model and the guided tour. |
| `test/engine.test.js` | Automated tests. |
| `docs/build-report.js` | Regenerates the written submission from the model, so its numbers always match the prototype. |
| `docs/VoltArk-written-submission.pdf` | The written submission: technical design, feasibility study and prototype. |
| `docs/video-script.md` | Script and recording steps for the 5-minute video. |

## Assumptions and limits

- The city, its population and the storm are synthetic. They are built to resemble a low-lying city on the Bay of Bengal, so the results show how the method behaves; they are not forecasts for a real place.
- Flooding comes from a screening-level model of storm surge, river rise and rain ponding over a terrain surface. In deployment, VoltArk reads depth grids from a hydraulic model or the official forecast.
- Speeds, boarding times, readiness of evacuees, site loads and costs are stated assumptions. They can be changed in `engine.js`, and the main ones can also be changed in the page.
- Each run is deterministic.

## Use of AI

As the hackathon rules allow, the team used an AI assistant (Claude, by Anthropic) to help write the simulator code and draft the written submission. Every number and figure comes from this open-source model and can be reproduced.

## License

MIT
