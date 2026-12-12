# Trynna Study?

A study spot finder for U-M's Ann Arbor campus. Tell it when you're leaving, where from, and for how long, and it ranks the places that will actually work.

Open **index.html** in a browser to use it. This is an unofficial student project, not affiliated with the University of Michigan.

## Add what you know

1. Open **student-notes.xlsx** and fill in the yellow cells for places you know. Blank cells change nothing.
2. Save and close it.
3. Run this in the project folder, then refresh the page:

~~~powershell
py build.py
~~~

The build prints anything it couldn't use, such as a new building with no map pin. It needs Python 3 and nothing else.

## Add what Reddit says

Each spot page links to an r/uofm search for that building, newest first. Copy useful comments into **reddit-notes.txt** with the spot, link and date. They only show up on the site after they're summarized into **src/spots.json**:

- Add each thread to `reviewSources` with its `published` date and link, labeled `r/uofm`.
- Change a rating only when at least three different people agree. Several threads can back one rating, joined with `+`.
- Otherwise, add a one-sentence paraphrase under `takes`.

Any published review more than 3 years old is left out automatically, and the build says which ones.

## How it's put together

| File | What it does |
| --- | --- |
| **student-notes.xlsx** | Student ratings and tips. These always beat the built-in notes. |
| **src/spots.json** | Buildings, the spots inside them, hours, sources, and published student reviews. |
| **reddit-notes.txt** | Scratch space for Reddit comments. It stays on your computer and isn't used by the build. |
| **src/engine.js** | Works out what's open, how far it is, and the score. It never touches the page, so an app can reuse it. |
| **src/app.js** | Draws the page and responds to taps. |
| **src/template.html**, **src/styles.css** | Page structure and looks. |
| **build.py**, **student_sheet.py**, **times.py** | Combine everything into **index.html**. |

## How hours work

Each building has **doors**, and each spot inside follows them unless it has its own times.

- **doors** are the times you can get in. `entry` says who: leave it out for everyone, `mcard` for any MCard, or a group such as `engineering` or `north-quad`.
- **hours** on a spot are narrower than the building, like a café that closes at 7pm inside a building open until 10pm.
- **doors** on a spot replace the building's, like the UMMA café, which opens when the galleries are closed.
- **stay** covers places where the doors lock but you can keep studying. `minutes` is how long past closing, and `null` means no known limit. On a spot, `"stay": null` turns off the building's rule.
- **hoursStatus: "unconfirmed"** lowers the score a little and says so on the page.
- **finals** replaces **regular** between the finals dates at the top of the file.

Times are 24-hour. Midnight at the end of a day is `24:00`. For a 2am close, use `02:00` with `"closeDaysLater": 1`.

## Each new term

Check every official link in **spots.json**, then update `checked`, `term` and `finals` at the top. After the term's last day, the page warns people that the hours may be out of date.

## Scoring

Out of 100 points: open long enough 35, trip 20, seats 20, vibe 15, warmth 10. Each thing picked under "What matters today?" adds 25 more, and an overall student rating adds 30. The numbers are at the top of **src/engine.js**.

If someone picks "who knows how long", two hours counts as the minimum, and half of the open-long-enough points go to places that stay open longest, up to six hours.

Trip times are estimates from straight-line distance, adjusted to match real walking routes on campus. Walking assumes 3 mph, and the bus between campuses is counted as 20 minutes including the wait. "Show the route here" on a spot has Google's real route.

## What it relies on

| Thing | If it goes away or changes |
| --- | --- |
| U-M hours and finals dates | Copied by hand, so they go stale. Check them every term. |
| Google Maps inside the page | The route map goes blank. "Start directions" still works. It uses Google's free embed link, which needs no key but isn't officially documented. The official version is free too, and needs a key. |
| Google or Apple Maps links | Directions stop opening. Ranking still works. |
| A secure (https) address | Phones won't share location without one. GitHub Pages provides it. |
| Python 3 | Needed to rebuild, not to use the site. |
| An .xlsx editor | Needed for **student-notes.xlsx**. Excel, Google Sheets and LibreOffice should all work. |

There's no server, account, database or package to keep updated.

## Try location on your computer

Browsers only share location with secure pages. If it doesn't work from the file, run this and open http://localhost:8000.

~~~powershell
py -m http.server --bind 127.0.0.1 8000
~~~

## Credits

Most building coordinates are from [MGuide](https://mguide.app/about/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Published student reviews are paraphrased and linked on each spot.
