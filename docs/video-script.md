# VoltArk: the video

`video/VoltArk-video.mp4` (or `.webm`) is made automatically from the prototype. It runs **4 min 25 s**, with narration and English captions burned in, so the subtitle rule is met. That leaves about 30 seconds for a team introduction within the 5-minute limit.

Every frame is drawn by the same model and map renderer as the prototype, so nothing shown is staged: the buses, the flood, the numbers and the charts are the simulation.

## Add the team introduction (recommended, about 30 s)

1. Record a short clip on a phone: each member gives their name and field, and the lead says "We are team ..., and this is VoltArk."
2. Open Clipchamp, which is built into Windows 11.
3. Put the clip first and `video/VoltArk-video.mp4` after it.
4. Add the team photo for 3 seconds at the end.
5. Export at 1080p.

Keep the total under 5:00.

## Script

### 0:00–0:25 · Title

*Shows:* Title card over the city map.

> When a cyclone heads for a coastal city, two things go wrong at once.
> People without cars must be moved before the water rises.
> And after landfall, the power goes out for days, at the very shelters where those people wait.
> VoltArk gives one electric bus fleet both jobs, without trading a single evacuee for power.

### 0:25–1:01 · The city and the flood clock

*Shows:* Map, VoltArk, 08:00 to 21:00 on day 1: flood clock colours the roads.

> This simulated coastal city has 767,000 people, a river and a low shoreline.
> 27,000 people in the flood zone have no way out except a bus.
> VoltArk turns the flood forecast into a flood clock: the time each road will pass 30 centimetres of water, the deepest a bus can safely wade.
> Orange roads close within two hours. Red roads are already under water.
> Every 15 minutes, tide and river gauges correct the clock.

### 1:01–1:28 · Business as usual

*Shows:* Map, business as usual, until just after the gale starts: a bus is cut off on the coast.

> First, business as usual.
> Buses go to the nearest crowd, and drivers avoid only the water they can see.
> The coastal streets that flood first are reached too late.
> 2,244 people are left behind, a bus is cut off with 68 passengers aboard, and buses are still driving when gale-force winds arrive.

### 1:28–1:57 · VoltArk evacuates

*Shows:* Map, VoltArk: the coastal stops empty first, no bus trapped.

> Now VoltArk, on the same storm with the same 24 buses.
> Buses go first to the stops whose clock runs out first, and every trip is checked against the forecast with a safety margin.
> Wheelchair users and older people board first, using the ramps of low-floor electric buses.
> 98.8 percent of people get out, and no bus is caught by water or wind.

### 1:57–2:18 · The gale night

*Shows:* Map, VoltArk, the gale night: shelters run on their own packs (dim yellow).

> Lives come first, so evacuation may spend every kilowatt-hour it needs, and the buses reach the gale almost empty.
> So each shelter keeps one retired bus battery, charged from the grid before the storm.
> It carries the gale night, when nothing may drive.

### 2:18–2:45 · The relay

*Shows:* Map, VoltArk, day 2 to day 4: buses power every site (bright yellow).

> When the wind drops, the buses become energy couriers.
> They recharge at the depots from rooftop solar and second-life battery banks, then power whichever site is darkest.
> Essential loads come first: medical fridges, lights, phone charging and water.
> 78 percent of essential load stays powered through a 72-hour blackout.

### 2:45–3:08 · 60 storms

*Shows:* Big numbers and one dot per storm for each strategy.

> One storm proves little, so we ran 60 different storms.
> Business as usual trapped 213 buses, with nearly 11,000 people aboard.
> VoltArk never trapped a bus, never drove in the gale, and evacuated more people in 58 of the 60 storms.

### 3:08–3:22 · Who is left behind

*Shows:* Bars: people left behind on the coast and among people who need help boarding.

> It is also fairer.
> Business as usual leaves 14 percent of the coastal settlements behind, the neighbourhoods that flood first.
> VoltArk leaves under 2 percent.

### 3:22–3:34 · Schedule, trip sheets, text messages

*Shows:* Schedule of all 24 buses, trip sheet for Bus 1, text message to the stop.

> Every decision becomes an instruction: a schedule for every bus, a trip sheet for every driver, and a text message telling each stop when its bus will come.

### 3:34–3:54 · Electrical design

*Shows:* Single-line diagram.

> The hardware is simple and safe.
> A 40 kilowatt bidirectional unit connects the bus to a weatherproof inlet above flood level.
> An interlocked changeover switch means neither the bus nor the shelter battery can ever feed the dead grid and endanger line crews.

### 3:54–4:25 · Cost and close

*Shows:* Costs, then "VoltArk: Evacuate first, then energize.".

> There are no new vehicles to buy.
> Everything storm-specific costs about 240 rupees per resident of the evacuation zone, and the depot solar pays for itself in three and a half years.
> India alone is adding 10,000 electric buses.
> Each one could be a lifeboat before the storm, and a power station after it.
> VoltArk. Evacuate first, then energize.

## Make it again

The narration is Windows' built-in Microsoft Heera voice (English, India), made with `SpeechSynthesizer`. The video is recorded in the browser with `MediaRecorder` and saved by a small local server.

1. Optionally, change the text in `video/script.json` and regenerate the voice files in `video/narration/` (one WAV per line, listed in `durations.json`).
2. Start the local server from the project folder, then leave it running:

   ```
   python -I video/serve.py . 8766
   ```

3. Open http://127.0.0.1:8766/video/render.html in Chrome and press **Record the video**. To record without a visible window, run `bash video/run-render.sh` instead.

Add `?at=<seconds>` to the address to check a single frame.
