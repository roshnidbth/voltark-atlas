# VoltArk Atlas

**One electric bus fleet, two jobs: evacuate people without cars before a cyclone floods the city, then keep its shelters, clinics, water pumps and phone towers powered after the storm, without trading a single evacuee for power. Now on real coastal cities, built from open map data in your browser.**

**Live demo:** https://roshnidbth.github.io/voltark-atlas/ (or straight to [Puri](https://roshnidbth.github.io/voltark-atlas/?city=puri)) · **Video:** https://youtu.be/C5ngFiL012Y

![VoltArk Atlas running on Puri, Odisha: real streets from OpenStreetMap, the flood at landfall, closed roads, and shelters powered by parked buses](docs/img/atlas-puri.png)

## The problem

When a cyclone heads for a coastal city, two things go wrong at once. People without cars have to be moved before the water rises, on roads that close one by one as it does. Then, after landfall, the power stays off for days, at the very shelters, clinics and water pumps those people depend on.

Cities are buying electric buses by the thousand. Each one carries 150 to 350 kWh: enough to evacuate a neighbourhood, or to run a shelter's lights, medical fridge and phone charging for a day. VoltArk plans both jobs for the same fleet, and lives always come first.

## What VoltArk does

1. **Flood clock.** The flood forecast becomes a closing time for every road: the moment water passes 30 cm, the deepest a bus can safely drive through. Trips use only roads that stay open for the whole trip plus a 45-minute margin, and tide and river gauges correct the clock every 15 minutes.
2. **Evacuate, lives first.** Buses go first to the stops whose streets flood first, board wheelchair users and older people first, and may use every kilowatt-hour they need. Every trip ends before gale-force winds stop all driving.
3. **Bridge the gale night.** Each shelter keeps one retired bus battery (150 kWh), full when the grid goes off, for the night when no bus can move.
4. **Relay.** When the wind drops, buses recharge at the depots from rooftop solar and second-life battery banks, then park at whichever site is darkest and export power, essential loads first.

## What is new in VoltArk Atlas: real cities

The first version of VoltArk ran on one synthetic city. **VoltArk Atlas builds a real coastal city from open data and runs the same planner on it:**

- **Streets, coastline, rivers, lakes and facilities** come from OpenStreetMap through the Overpass API: hospitals and clinics, schools and colleges that can serve as shelters, named cyclone shelters, water works and towers, telecom masts and bus stations.
- **Ground height** comes from public terrain tiles (AWS Terrain Tiles, mostly SRTM), averaged onto a 100 m grid.
- **The street network** is split at junctions, merged into nodes about 110 to 170 m apart so the planner stays fast, and given each street's real shape, so buses drive along the real roads.
- **A connected-bathtub flood model** runs on the 100 m grid. The surge spreads inland from the sea and the river rises from its channel, and water only reaches ground it can flow to, so dunes and embankments hold it back. Only water above the normal level counts, and rain ponds only at the bottom of real hollows.
- **Gaps in the map are filled honestly.** Where too few shelters, depots or sites are mapped, the planner adds sites marked "assumed" (on dry ground, near the people who need them), and the page and tooltips say which is which.
- **Any coastal city, live.** Type a place name and the page builds it in about a minute, entirely in the browser: the same code that builds the preset cities. Its 60-storm analysis (about 240 full storms) then runs in a background Web Worker, and the panels fill in when it finishes (about a minute for a town).
- **A plan a depot can use.** Every stop is named after its nearest real street ("Stop 36, near Bhubaneswar Puri Highway"), and the bus schedule and the stop list download as CSV files.

Three cities ship with the prototype, all in Odisha, on the Bay of Bengal:

- **Puri:** a temple town and fishing settlements on an open sandy coast, near where Cyclone Fani made landfall in May 2019.
- **Paradip:** a port town on the low Mahanadi delta, near where the 1999 Odisha super cyclone made landfall.
- **Gopalpur:** a beach and port town with fishing villages, near where Cyclone Phailin made landfall in October 2013. It was first built live in the page, with the **+ Any coastal city** button, then saved as a preset.

## Results

Each city was run through the same 60 storms (Latin hypercube: landfall 16 to 28 h after the order, surge 2.5 to 5.2 m, river rise 1.5 to 3.5 m, rain, forecast error, how fast people get ready, blackouts of 48 to 120 h). Same 24 buses, default settings. Regenerate with `node tools/analyze.js --city puri`.

| | Synthetic case study | Puri | Paradip | Gopalpur |
|---|---|---|---|---|
| Residents | 766,698 | 200,500 | 68,585 | 72,245 |
| Junctions and street links | 216 and 364 | 1,064 and 1,756 | 568 and 810 | 249 and 318 |
| Storms in which business as usual traps a bus | 52 of 60 (213 buses, 10,873 people aboard) | 4 of 60 (18 people aboard) | 23 of 60 (69 buses, 134 people aboard) | 15 of 60 (16 buses, 23 people aboard) |
| Storms in which VoltArk traps a bus | **0** | **0** | **0** | **0** |
| Storms with buses driving in gale-force wind: business as usual, VoltArk | 54 and **0** | 60 and **0** | 19 and **0** | 52 and **0** |
| Median share evacuated: business as usual, VoltArk | 87.9% and 97.4% | 98.5% and 98.5% | 96.7% and 96.7% | 98.6% and 98.6% |
| Median essential load powered in the blackout: business as usual, VoltArk | 0% and **77%** | 0% and **69%** | 0% and **76%** | 0% and **100%** |

What the real cities taught us:

- **On real terrain the flood clock is mostly a safety tool.** Puri sits on a dune ridge, and in our data most of Paradip's and Gopalpur's streets sit back from the ground that floods, so business as usual evacuates about as many people as VoltArk. But it does so by sending buses down streets that are about to flood and by driving into the gale. Business as usual traps buses with people aboard in 4 of Puri's storms, 23 of Paradip's and 15 of Gopalpur's, and drives in the gale in every one of Puri's 60. VoltArk never does either, in any city.
- **Safety has a small price, and we report it.** VoltArk evacuated more people than business as usual in 13 of Puri's storms and the same number in 22; in the other 25 it evacuated fewer, at most 39 fewer out of about 9,300. In Paradip it was the same in 38 storms, better in 2 and worse in 20, at most 51 fewer out of about 1,100. In Gopalpur it was the same in 26 and worse in 34, at most 22 fewer out of about 2,000. The gap has two causes: VoltArk will not send a bus down a street the forecast closes within its safety margin, and its many short, urgent pickups drain batteries sooner on a large real city. With 350 kWh batteries instead of 250, the gap on Puri's case storm closes to one person.
- **The power story holds everywhere.** With no new vehicles, the same fleet keeps 69 to 77% of essential load powered through the blackout in the bigger cities, and all of it in small Gopalpur, where business as usual powers nothing.

![Paradip at landfall: business as usual has parked every bus at its depot, and no shelter, clinic or pump has power](docs/img/atlas-paradip-usual.png)

## Run it

Open `index.html` in any modern browser; nothing needs to be installed. Or serve the folder and open http://127.0.0.1:8765:

```
python -m http.server 8765
```

- **Pick a city** at the top: the synthetic case study, Puri, Paradip or Gopalpur. `?city=puri` in the address opens a city directly.
- **Any coastal city:** press **+ Any coastal city**, type a place (for example "Kakinada, India") and pick it from the list. The page downloads the streets, coastline, rivers, facilities and terrain, builds the city and runs the storm. Building needs an internet connection; the Overpass servers are sometimes busy, and the page retries on its own.
- **Play the storm** and switch between the three strategies; hover over stops and sites for details.
- **Storm and settings:** choose one of four storms, change the fleet, the battery, solar, the reserve and, for real cities, the ground height correction, then press **Re-run the storm**.
- **Play the 3-minute tour** gives a captioned walkthrough with optional voice.

To rebuild a preset city from the latest OpenStreetMap data, or to redo the analysis (Node 20 or later, no packages):

```
node tools/build-city.js puri --refresh
node tools/analyze.js --city puri
node tools/preview.js puri .cache/puri.png --depth 22 --storm severe
```

## Tests

```
npm test
```

23 tests, using Node's built-in runner with no dependencies. On the synthetic city they check that people are conserved, every kWh is accounted for, nobody beats the physical limit, no VoltArk bus is trapped or drives in the gale in any storm, gauges catch a bad forecast and runs are reproducible. For VoltArk Atlas they check that:

- bus routes, stops and gazebos are never mistaken for depots or shelters;
- multipolygon pieces join into closed rings;
- the sea lands on the water side of the coastline and the street network is connected;
- water only reaches ground it can flow to (a dune ridge keeps the low ground behind it dry);
- on real Puri, people are conserved, energy balances, nobody beats the physical limit, and the planned strategies trap no bus;
- the shared 60-storm analysis runs to completion on a built city.

## How it is built

```mermaid
flowchart LR
  O[OpenStreetMap<br>Overpass API] --> B[atlas.js<br>raster, street network, facilities]
  T[AWS Terrain Tiles<br>PNG heights] --> B
  B --> C[cities/*.js<br>compact city]
  C --> E[engine.js<br>flood clock, dispatch, power relay]
  E --> M[mapdraw.js and app.js<br>map, panels, tour]
  E --> A[tools/analyze.js<br>60 storms per city]
```

| File | What it is |
|---|---|
| `atlas.js` | The open-data pipeline: Overpass queries with retries across mirrors, terrain tiles, the 100 m raster (sea from the coastline, rivers, lakes), distance transforms, the street graph and its clustering, facilities, population and the compact format. Runs in the browser and in Node. |
| `engine.js` | The model: flood (synthetic and connected bathtub), flood clock and gauges, time-dependent routing, dispatch, the power planner, shelter packs, the solar relay, the energy ledger, storms and costs. |
| `analysis-core.js`, `analysis-worker.js` | The 60-storm, fleet, sensitivity and lever analysis, shared by `tools/analyze.js` and a Web Worker that runs it in the page for cities built live. |
| `mapdraw.js` | The map renderer for both kinds of city, shared with the video renderer. |
| `app.js`, `index.html`, `style.css` | The interactive page, including the live city builder. |
| `cities/` | The preset cities (`puri.js`, `paradip.js`, `gopalpur.js`) and their 60-storm analyses. |
| `tools/build-city.js`, `tools/analyze.js`, `tools/preview.js`, `tools/png.js`, `tools/remux-mp4.js` | Build a city, analyse it, render a quick PNG of it; a small PNG decoder and encoder for Node; turn the recorded video into an indexed MP4 that every player can seek. |
| `test/` | Automated tests. |
| `video/atlas.html`, `video/atlas.js`, `video/atlas-script.json` | The video renderer: every frame is drawn by the model, with narration (Windows text-to-speech) and burned-in captions. `bash video/run-atlas.sh` records it with headless Chrome. |
| `docs/VoltArk-written-submission.pdf` | The engineering report from the first version: technical and electrical design, feasibility and costs. |

Everything is plain JavaScript with no dependencies and no build step. The only outside code the page loads is the Barlow font.

## Data and licences

- Streets, coastline, rivers, lakes, facilities and populations: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL). The files in `cities/` are derived from OpenStreetMap and are under the ODbL too.
- Ground height: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/), built by Mapzen from SRTM and other public sources (see their [attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)). Open-Meteo's elevation API is the fallback.
- Place search: [Nominatim](https://nominatim.org/), one request per search.
- Populations: Puri 200,500 (Census 2011, from the OpenStreetMap node for Puri); Paradip 68,585 (Census 2011, Paradip municipality); Gopalpur 72,245 (the sum of the OpenStreetMap place populations in its box). Inside each box they are spread over the junctions in proportion to residential street length.

## Assumptions and limits

- The storms are scenarios, not forecasts or replays of Fani, Phailin or the 1999 super cyclone.
- The flood is a screening-level model, not a hydraulic one. Ground heights come from radar (SRTM), which reads tree tops and roofs, so real floods are probably larger; the **ground height correction** setting lets you test that. In deployment VoltArk would read depth grids from a hydraulic model or the official forecast.
- Streets are merged into nodes 110 to 170 m apart. One-way streets, traffic signals and bridge clearances are ignored.
- Where OpenStreetMap has too few shelters, depots or sites, VoltArk adds assumed ones and says so. Shelter places are set to 130% of the people who need a bus, shared evenly; real capacities can replace this. Telecom masts are rarely mapped in Indian cities, so they often drop out.
- Population is spread by street length, not counted house by house. In both cities, 10% of the people in the evacuation zone are assumed to need a bus.
- Speeds, boarding times, readiness, site loads, second-life capacity and costs are stated assumptions in `engine.js`. Every run is deterministic, so every number here can be reproduced.

## Built at LaunchHacks V, with AI help

VoltArk was built between 14 and 15 December 2026, inside the LaunchHacks V window (11 to 15 December), solo by Roshni. The synthetic-city engine came first, on 14 December; VoltArk Atlas (the real cities, the live builder and their tests) followed on 14 and 15 December. The commit history shows each step.

**Use of AI:** as LaunchHacks V allows, I used an AI coding assistant, Claude Code (by Anthropic), and I cite it here and in the Devpost description. Claude Code wrote the code and most of this README from my direction, and checked the model against the data. Every number above comes from running the code in this repository.

## License

Code: MIT, see [LICENSE](LICENSE). Data in `cities/`: ODbL, © OpenStreetMap contributors.
