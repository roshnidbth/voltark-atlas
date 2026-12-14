# WFEO 2027 Hackathon: submission checklist

**Deadline:** the organisers' email of 00:07 IST on 14 Dec 2026 gave 10 hours, so the cut-off was about **10:07 IST on 14 Dec 2026**. Check the zealous.co page right away to see whether it still accepts submissions. If it does not, write to the organisers and attach the files.

**Where to submit:** the zealous.co page linked from the organisers' email.

## What to upload

- [ ] **Written submission:** `docs/VoltArk-written-submission.pdf` (11 pages).
  - Page 1 has blank lines for the team name, lead, members and prototype link.
  - To fill them in, edit `docs/submission.template.html`, run `node docs/build-report.js`, then print `docs/submission.html` to PDF.
  - Or print the PDF as it is and write the details into the portal form.
- [ ] **Video:** `video/VoltArk-video.webm`. It runs about 4½ minutes, with English captions burned in and narration.
  - If there is time, add a 20–30 second team introduction in front of it.
  - Upload it to YouTube (unlisted) or straight to the portal, whichever the portal asks for.
- [ ] **Team photo.**
- [ ] **Team rules:** 3–5 members, led by an engineering student or young engineer under 30.
- [ ] **Challenge:** Challenge 4, Resilient Urban and Territorial Transport Systems.
- [ ] **Prototype link:** the published page has to be shared as "anyone with the link" from claude.ai. A GitHub Pages copy of this folder also works.

## Copy-paste texts

**Title**

VoltArk: one electric bus fleet that evacuates before the storm and powers the city after it

**One line (about 25 words)**

VoltArk plans e-bus evacuations against a forecast "flood clock", lives first, then turns the same buses and their retired batteries into backup power for shelters and critical sites.

**Short description (about 170 words)**

When a cyclone hits a coastal city, people without cars must be evacuated before the streets flood, and then shelters lose power for days. VoltArk treats a city's electric bus fleet, and the batteries it retires, as one energy system for both jobs.

It turns the flood forecast into a closing time for every road, and corrects it every 15 minutes from tide and river gauges. It sends buses first to the stops that flood first, and boards wheelchair users and older people first. Every trip ends before roads close and before gale-force winds stop all driving.

A retired bus battery at each shelter carries the gale night. When the wind drops, buses recharge from depot solar and second-life banks and power whichever site is darkest, serving essential loads first.

In our open-source simulator of a 767,000-person coastal city, VoltArk evacuates 98.8% of the people who need a bus (business as usual: 91.8%). It keeps 78% of essential load powered through a 72-hour blackout without trading a single evacuee. Across 60 simulated storms it never traps a bus; business as usual traps 213.

**How it meets the criteria**

- **Innovation:**
  - Evacuation and post-storm power are planned together, lives first.
  - The flood clock is corrected from live gauges.
  - Retired bus batteries bridge the night when no bus can move.
- **Engineering design:**
  - Time-dependent routing, priority dispatch, load rationing and a solar relay.
  - A single-line diagram with cable, breaker and protection sizing.
  - An energy ledger that balances to the kWh.
- **Technical feasibility:**
  - Uses existing buses and standards (ISO 15118-20, IS 17017, IEC 60309, CEA Safety Regulations 2023).
  - Tested on 60 storms and four storm types.
  - Includes a costed pilot, a maintenance plan and a risk register.
- **Affordability and sustainability:**
  - No new vehicles, and the fleet's own retired batteries get reused.
  - ₹6.42 crore covers everything storm-specific, about ₹236 per resident of the evacuation zone.
  - The depot solar pays back in about 3.5 years.
  - Each storm avoids 2,445 L of diesel.
- **Inclusiveness, scalability and impact:**
  - Fewer people are left behind on the coast: 13.8% falls to 1.7%.
  - People who need help boarding are prioritised.
  - Shelters keep lights, medical power and communications.
  - It scales to any city with an e-bus fleet.
- **Prototype:**
  - A working browser simulator: three strategies, four storms and eleven inputs.
  - Results across 60 storms, a fleet schedule with trip sheets, the energy ledger and the electrical design.
  - 17 automated tests.
