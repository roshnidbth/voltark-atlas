# WFEO 2027 Hackathon: submission checklist

The portal closes **10 hours after the 00:07 IST email of 14 Dec 2026, so at about 10:07 IST**. Submit well before then.

Submission page: zealous.co, linked from the organisers' email.

## What to upload

- [ ] **Written submission:** `docs/VoltArk-written-submission.pdf`. First fill in the team name, lead, members and prototype link on page 1 by editing `docs/submission.template.html`. Then run `node docs/build-report.js` and print `docs/submission.html` to PDF.
- [ ] **5-minute video:** see `docs/video-script.md`. Upload it to YouTube (unlisted) or straight to the portal, whichever it asks for.
- [ ] **Team photo.**
- [ ] **Team rules:** 3–5 members, led by an engineering student or young engineer under 30.
- [ ] **Challenge:** Challenge 4, Resilient Urban and Territorial Transport Systems.
- [ ] **Prototype link:** the published page has to be shared as "anyone with the link" from claude.ai. A GitHub Pages copy of this folder also works.

## Copy-paste texts

**Title**
VoltArk: one electric bus fleet that evacuates before the storm and powers the city after it

**One line (about 20 words)**
VoltArk plans e-bus evacuations against a forecast "flood clock", then turns the same buses into backup power for shelters and critical sites.

**Short description (about 150 words)**
When a cyclone hits a coastal city, people without cars must be evacuated before streets flood, and then shelters lose power for days. VoltArk treats a city's electric bus fleet as one shared battery budget for both jobs. It converts the flood forecast into a closing time for every road. It dispatches buses to the stops that flood first, boarding wheelchair users and older people first, and plans every trip to finish before roads close and before gale-force winds stop all driving. After landfall, buses park at shelters, health centres, water pumps and telecom towers and export power through bidirectional chargers, serving essential loads first and recharging from depot solar. In our open-source simulator of a 767,000-person coastal city, VoltArk evacuates 98.3% of the people who need a bus (business as usual: 91.8%), traps no buses, and keeps 63% of essential load powered through a 72-hour blackout, with no new vehicles.

**How it meets the criteria**
- **Innovation:** evacuation and post-storm power are co-planned on one battery budget, with flood-clock routing and an explicit reserve trade-off.
- **Engineering:** time-dependent routing, priority dispatch, load rationing, solar relay, and specified export hardware and site interlocks.
- **Feasibility:** existing buses and standards (ISO 15118-20), a costed pilot, a maintenance plan, phased roll-out, and a risk register.
- **Affordability:** no new vehicles; ₹2.38 crore for the storm-specific hardware; the depot solar pays back in about 3.8 years.
- **Inclusiveness:** people who need help boarding are prioritised; shelters get night lighting, medical power and communications; it scales to any city with an e-bus fleet.
- **Prototype:** a working browser simulator with three strategies, nine inputs, a reserve frontier, automated tests and a guided tour.
