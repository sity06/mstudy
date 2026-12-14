# MStudy

MStudy is a student-made guide to study spaces on U-M’s Central and North Campus. The goal is to give each spot a detailed profile covering where to find it inside the building, when you can get in, and what it’s like to study there, with aspiration to utilize student intel about each space’s qualities.

**MStudy is an independent project, made and run by students. It isn't an official University of Michigan site, and the university doesn't run, sponsor or endorse it.**

For a plain-language guide to using the site, see **MStudy-guide.md**. This README is for running and updating it.

Open **index.html** in a browser like Chrome, Safari or Edge to use it. It starts on the search, and **Find spots** shows the results. The MStudy name at the top always goes back to the search. File previews don't run the page's code, so it won't work in one.

## What's on the site

The site has four sections: **Find**, **All spots**, **Favorites** and **Settings**. They're at the top on a computer, and in a bar along the bottom on a phone.

- **The search** is one sentence: when you're leaving, where from, and how long you'll study. Where from is "where I am", a saved or recent place, or "manually search instead", which finds campus buildings by name, nickname or initials (IOE, BBB, the UGLI) and any address in Ann Arbor. Up to 3 places can be saved under a name like Home or Work. How long takes any length. Type hours (2.5, 1:45) or minutes (45), scroll or use the arrow keys on a computer, or tap a quick pick, including "who knows how long". Below it are **What matters today?** (including Desk space) and **Where?** (anywhere, Central or North).
- **Results** put the best bets first. Spots that are closed or need special access fold away below them, and the special-access list points to Settings for dorm and school. **List** and **Map** switch views. On the map, yellow dots are open for you and gray dots are closed or need access. "How spots are sorted, sources and privacy" at the bottom explains the order, the credits and location.
- **There's no score on the site.** Results are still sorted (see "How spots are sorted" below), but students judge a spot from its photos and ratings.
- **A spot's page** starts with its photos, whether it's open, and **Show me the way**. Then each kind of detail gets its own card: today's schedule with events from U-M's calendar, before you go (anything that could stop or surprise you), what it's like (including food), finding it, getting in, ratings and reviews, the rest of the building, and **Amenities**. Amenities is one card that stays shut, showing just the names (Computers · Printing and scanning · Lockers); opening it says where each one is and how it works. Long lists open from a row. The bottom links the official pages and lists anything not known yet.
- **Ratings and reviews** lead with the overall student rating, then one quote. The ratings by category and the other reviews open from rows.
- **Favorites**: the star on a result card or a spot's page adds the spot, and the star again takes it off. The Favorites section shows them as result cards, open ones first, with status and trips for the time and place in the search. All spots marks them with a star.
- **Settings** has:
  - **Theme**: System, Light or Dark. System follows the phone or computer.
  - **Dorm and school**: every dorm, plus "No dorm / commuter", and every school and college. Each list can be searched or scrolled, and picks show on top. Places only your MCard opens join the results, and "opens 2 spots" marks the picks that change anything.
  - **Saved places**: rename or remove each of the 3, add one by searching, and clear the recent ones.
  - **Directions**: whether directions open in Google Maps or Apple Maps.
  - **On this device**: "Remember my choices on this device", on unless someone turns it off, and "Clear everything on this device", which asks once more first.

## Add what you know

Details about a spot go straight into **src/spots.json**. Ratings there are out of 5 and grouped by who gave them, so each review counts once:

~~~json
"ratings": { "hcguide": { "seats": 3, "quiet": 5 }, "daily26": { "vibe": 5 }, "official": { "light": 4 } }
~~~

- Each name is a published review from `reviewSources`.
- `official` is U-M's own description. It only counts for a category no student has rated.
- A review with no overall rating gets one from the average of its other ratings, if it gave at least two.

Your own ratings and takes are off for now, so your opinion doesn't tip the scales. Once MStudy has its own review system, you can review there like anyone else. The ones you had are saved in **my-old-reviews.json**, which stays out of git. The search page shows how many review sources the site draws on.

The page shows the average for each category and how many reviews it's from. When reading ratings out of an article, only rate what the writer clearly says ("always packed" is a 2 for getting a seat). Give an overall rating only when the writer calls it their favorite or their number one, which is a 5.

The spreadsheet is an optional way to add tips about many spots at once, like the best time to go or how to find it. Its rating and "Your take" columns are skipped for now, and the build says so if any are filled in:

1. Open **student-notes.xlsx** and fill in the yellow cells for places you know. Blank cells change nothing.
2. Save and close it.
3. Run this in the project folder, then refresh the page:

~~~powershell
py build.py
~~~

The build prints anything it couldn't use, such as a new building with no map pin. It needs Python 3 and nothing else.

## Add photos

Photos only show the study spot itself, never just the outside of a building. No photo is better than one that doesn't show the spot.

Run this in the project folder. It opens a page with every spot and the photos it has so far:

~~~powershell
py add_photos.py
~~~

1. Click a spot, then paste with Ctrl+V. You can also drag photos onto a spot or choose files.
2. Check **I took this** if you did. For anything else, paste the link to where it's from.
3. Refresh the site to see it. Press Ctrl+C in the terminal when you're done.

The page only runs on your computer. It shrinks and names each photo, removes any saved location, and rebuilds the site. iPhone HEIC photos need to be saved as JPG first. Avoid photos where people are easy to recognize.

New photos go in **photos/private/**, which git ignores on the main branch and `py build.py --public` leaves out. Checking **I took this** moves one to **photos/**, where it can be published.

For now, the live site shows the private photos too, credited with a link to where each came from. They're kept on a separate **private-photos** branch, never on main, and the site's build pulls them in from there. After adding private photos, run `py update_private_photos.py` and then `git push origin private-photos`. The app picks them up from the live site. **before-publishing.md** says how to take them all down. **Remove** moves it to **photos/removed/**, also ignored by git, so you can put it back.

To see only certain spots, like ones you just added, put their ids at the end of the address: `http://127.0.0.1:8124/#only=fishbowl,erb-lounge`.

You can still add files by hand. Name them after the spot's id in **src/spots.json**, like `fishbowl.jpg`, or `fishbowl-1.jpg` and `fishbowl-2.jpg`, and run the build. **Only put photos in photos/ if you took them or they're licensed for reuse.**

A spot with more than three photos shows "+2" on the last one, and tapping opens them all. Yours show up as "Student photo", ahead of any others. A licensed photo from somewhere else needs its credit in **photos/credits.json**, and a license that allows reuse. If you changed it, say how with `"edit": "cropped"`. A photo whose entry in **photos/credits.json** or **photos/private/sources.json** has an `"added"` date comes after the ones without, so new photos never push the old ones out of the first spots. The Ross photo's license doesn't allow commercial use, so replace it if the site ever makes money.

If an official page shows the spot, add it as `photoPage`. The spot links to it, and so does its card when there's no photo yet. Most official U-M photos can't be copied. The library's can, as long as nobody in them is easy to identify.

## Describe a spot

Each spot in **src/spots.json** can have:

- **setup**: the seating and equipment.
- **desks**: `true` if more than half the seats are desk seats, `false` if not. A desk seat is a chair that pulls under a work-height table, desk or counter, and computer stations count. Coffee tables, side tables and chair trays don't. It counts when someone picks "Desk space", and shows on the spot's page. Leave it out until someone has checked. The build says how many spots have it.
- **limits**: what could stop someone or surprise them, most important first. An empty list means someone looked and found none. Leave it out if nobody has.
- **rooms**: words that match the spot's room on U-M's events calendar, so the page can warn about events there. The building's **calendar** has its number on that calendar.
- **plan**: the official floor plan. **visited**: the date a student checked it in person.
- **inside**: steps from the door to the spot. They show as "Need help finding the spot?" on the spot's page and once someone arrives. Leave it out when the spot is right inside the door, or when all we know is the floor.

~~~json
"inside": {
  "ways": [
    { "door": "State Street entrance", "steps": ["Take the main stairs up to floor 2.", "IdeaHub is across from the Pendleton Room."], "elevator": "It's on your right, across from the Study Lounge." },
    { "door": "North entrance", "steps": ["Take an elevator up to floor 2."], "stepFree": true }
  ],
  "sources": [{ "label": "University Unions", "url": "https://conferences.umich.edu/maps/" }]
}
~~~

`door` is a door's name from **src/doors.json**. Leave it out if the steps work from any door. The page shows the way from the door they're using first, then the others. `stepFree` means that way has no stairs, so the page offers it to anyone using a door with steps. Instead of `sources`, use `"walked": "2026-12-20"` for steps a student wrote after walking them. Describe landmarks, not just left and right, so the steps still help someone who came in a different way.

### Amenities

Computers, printing, rooms to book, equipment to borrow, lockers, reflection rooms and the like go in `amenities`. Put them on the building when the whole building shares them, or on a spot when they're only there. A spot's page shows both, its own first.

~~~json
"amenities": [
  { "kind": "printing", "about": "Where it is and how to use it.", "url": "https://the-official-page" },
  { "kind": "lockers", "about": "Where they are, and whether you need your own lock." },
  { "kind": "other", "label": "Piano", "about": "Where it is and when you can play it." }
]
~~~

- **kind** is one of the names in `amenityKinds` at the top of **src/spots.json**, which also sets the label and the order they're shown in. Add a kind there when one keeps coming up. For a one-off, use `"other"` with its own `label`.
- **about** says where it is and how it works. **url** is the official page, if there is one. **label** can also rename a kind for one place, like "Color printing".
- A spot's short features, like `{ "kind": "other", "label": "Booths" }`, can leave out `about`. They're listed together at the top of the card, and one with the same name as a building amenity borrows its description.
- **amenitiesNote** on a spot is a sentence or two about its features: `{ "about": "...", "url": "https://..." }`.
- Each room you can book is its own `"study-rooms"` amenity, with the room's name as its `label`, and where it is, who can book it and how in `about`.
- Searching under All spots also looks through amenity names, so "printing" or "booths" finds them.
- The build stops on an unknown kind, a missing label, or the same one listed twice, and says how many buildings have amenities so far. Notes about a place to eat stay in the building's `perks`.

Anything missing is listed on the spot's page as something we don't have yet.

## Keep it current

Run `py check.py` every couple of weeks. It opens every official page the site relies on, shows the lines that changed and which spots they affect, points out closure notices, and lists the spots with the most missing. It doesn't change anything by itself. Events update on their own.

## Add what Reddit says

Search r/uofm for the building yourself, newest first. Copy useful comments into **reddit-notes.txt** with the spot, link and date. They only show up on the site after they're summarized into **src/spots.json**:

- Add each thread to `reviewSources` with its `published` date and link, labeled `r/uofm`.
- Each thread counts as one review. Only rate what at least three different people in it agree on.
- Otherwise, add a one-sentence paraphrase under `takes`.

Any published review more than 3 years old is left out automatically, and the build says which ones.

## How it's put together

| File | What it does |
| --- | --- |
| **index.html** | The whole site in one file, built from **src/**. Keep **photos/** next to it. |
| **src/spots.json** | Buildings, the spots inside them, hours, dorms and schools, sources, and published student reviews. |
| **src/doors.json** | Each building's doors, and which ones a source says are accessible. |
| **src/food.json** | Places to eat inside each building, and the three closest outside it, from OpenStreetMap. |
| **src/places.json** | About 700 named buildings, parks and stadiums around campus, from OpenStreetMap, so a starting point can be searched for by name. |
| **photos/**, **photos/credits.json** | Photos of the spots, and the credit for any you didn't take. |
| **src/engine.js** | Works out what's open, how far it is, and the order spots are listed in. It never touches the page, so an app can reuse it. |
| **src/map.js** | Draws the live map in either theme and gets walking routes. |
| **src/events.js** | Gets the day's events from U-M's public calendar. One switch turns it off. |
| **src/app.js** | Draws the page and responds to taps. |
| **src/template.html**, **src/styles.css** | Page structure and looks, including the light and dark colors. |
| **build.py**, **student_sheet.py**, **times.py** | Check everything and combine it into **index.html**. |
| **add_photos.py**, **src/add-photos.html** | The page for adding and removing photos. It isn't part of the site. |
| **check.py** | Finds official pages that changed and spots with gaps. Its saved copies are in **page-copies/**, which stays out of git. |
| **student-notes.xlsx** | Optional tips: best time to go, when it's packed, how to find it, and staying past closing. Its rating and take columns are skipped for now. |
| **my-old-reviews.json** | Your own ratings and takes from before December 12, 2026, saved for MStudy's own review system. The build doesn't use it, and it stays out of git. |
| **reddit-notes.txt** | Scratch space for Reddit comments. It stays on your computer and isn't used by the build. |
| **MStudy-guide.md** | The plain-language guide to using the site. |
| **before-publishing.md** | What to look at before going public. |

## How hours work

Each building has **doors**, and each spot inside follows them unless it has its own times. Every spot needs hours one way or the other, so the build stops if one has none. Look for posted hours before adding a spot.

- **doors** are the times you can get in. `entry` says who: leave it out for everyone, `mcard` for any MCard, or a group such as `engineering` or `north-quad`.
- **hours** on a spot are narrower than the building, like a café that closes at 7pm inside a building open until 10pm.
- **doors** on a spot replace the building's, like the UMMA café, which opens when the galleries are closed.
- **stay** covers places where the doors lock but you can keep studying. `minutes` is how long past closing, and `null` means no known limit. If the spot has its own **hours**, staying never runs past them, like the Law Library. On a spot, `"stay": null` turns off the building's rule.
- **hoursStatus: "unconfirmed"** moves a spot down a little and says so on the page.
- **finals** replaces **regular** between the finals dates at the top of the file. The page won't guess when something opens after those dates.

Times are 24-hour. Midnight at the end of a day is `24:00`. For a 2am close, use `02:00` with `"closeDaysLater": 1`.

**groups** at the top of **src/spots.json** lists every dorm and school a student can pick under "Dorm and school" in Settings. Each one has:

- **name**: the full name in the list, like "Mary Markley Hall".
- **label**: the short one on spot pages and picked chips, like "Markley". "Only Markley residents" comes from it.
- **aka** (optional): more words the search finds it by, like "MoJo".
- **none** (optional): `true` for a choice that means none, like "No dorm / commuter". It sits first, can't be picked along with a dorm, and never opens anything.
- **opens** (optional): a shared door that comes with it. Stamps and Taubman both open `art-arch`, the Art & Architecture Building, which is a `shared` group nobody picks directly.

A group only changes results once some **doors** or **hours** use it. The list shows "opens 2 spots" next to the ones that do.

## Directions

- **Show me the way** on a spot leads with **Open in Google Maps** (or Apple Maps) and, for bus trips, U-M's [Magic Bus](https://mbus.ltp.umich.edu/) live times, since they know where the buses are. MStudy's own map is the backup: it draws the way, and after **Start** it follows along, greys out what's been walked, and checks off steps. If you leave the path, it finds a new one. **Bus** walks you to the CCTC or Pierpont stop, waits out the ride, then walks you from the stop to the door.
- The route goes to the building's closest door. The map shows its other doors too, and tapping one switches to it. A wheelchair symbol means a source says that door is accessible.
- Someone's location stays on the page until they ask for the way. Walking directions, including the walks to and from the bus, send it to OpenStreetMap's route finder. Opening a maps app sends it to Google or Apple. It's never saved.

### Doors

**src/doors.json** lists each building's doors. (The `doors` in **spots.json** are the hours.) Each door has:

- **name** and **at**: what to call it, and its latitude and longitude.
- **osm**: its number on OpenStreetMap. If it isn't mapped there, use `"approx": true` instead and put it on the right side of the building. The page says the exact spot is a guess.
- **wheelchair**: which source says it's accessible, from the list at the top of the file. `false` means a source says it isn't. Leave it out if nobody says.
- **steps**, **note**, **source**, **who**: steps up to it, anything useful, where the note is from, and who can use it if not everyone.
- **for**: the spots this door is best for, when a building is split up, like Hatcher.

A new building needs at least its main entrance. If you can't find one, leave it out. The route goes to the building's `pin`, the page says so, and the build reminds you.

Only use sources that are free to reuse. [U-M's own door map](https://map.fo.umich.edu/?layers=accessibility) doesn't say it can be copied, so spots link to it instead.

## Food

**src/food.json** lists places to eat by building id. `inside` is in the building, and `nearby` is up to three of the closest places outside it. Each place has:

- **name** and **kind**: what it's called, and what it is, like Café, Pizza or Dining hall. Cafés count. Convenience stores don't.
- **at**: its latitude and longitude. The build stops if a place is more than about a kilometer from its building.
- **osm**: its number on OpenStreetMap, so you can look it up again.

A spot's "What it's like" card has a Food tile: "In the building", or the walk to the closest place. The places themselves open from a "Places to eat" row. Everything came from OpenStreetMap on December 13, 2026, and there's no script to refresh it yet. Check it each term, edit by hand, and update `checked` at the top.

## Starting points

The "from" list has "where I am", then up to 5 places, then "manually search instead". Saved places come first, 3 at most, under "Saved". The newest searched places fill the rest under "Recent", so with 3 saved, only 2 recent ones show. A place picked again moves to the top of the recent ones. Under the sentence, a searched place gets a "Save this place" button, which asks for a name (Home, Work, or anything up to 24 letters), and a saved one gets "Remove from saved", which moves it back to the recent ones. Until someone shares their location, trips start from `fallbackStart` in **spots.json**, the Diag.

"manually search instead" opens a search box. Campus buildings are matched on the page itself, from **src/places.json** and the buildings in **spots.json**. Their OpenStreetMap nicknames count (`short_name`, `alt_name` and others), and so do initials, so "IOE building" finds the Industrial and Operations Engineering Building. Everything else, like addresses, stores and apartment buildings, comes from [Photon](https://photon.komoot.io), a free search run by komoot on OpenStreetMap data. It's only asked after three letters and a short pause in typing, and only about places near Ann Arbor.

**src/places.json** came from OpenStreetMap on December 13, 2026. Each place has a `name`, its other names in `aka`, `at` (latitude and longitude), an `address` if OpenStreetMap has one, and its `osm` number. There's no script to refresh it. A building that's missing or misnamed can be fixed by hand, or on OpenStreetMap, which helps everyone.

## Each new term

Check every official link in **spots.json**, then update `checked`, `term` and `finals` at the top. After the term's last day, the page warns people that the hours may be out of date. Look over **src/food.json** too, since places close.

## How spots are sorted

The site doesn't show a score, but it still puts the best bets first. Out of 100 points: open long enough 35, trip 20, seats 20, vibe 15, warmth 10. Each thing picked under "What matters today?" adds 25 more, and an overall student rating adds 30. A spot rated 1 or 2 on something that matters today loses a quarter of its points, and one with an event listed while you'd be there loses 40%. The numbers are at the top of **src/engine.js**.

If someone picks "who knows how long", two hours counts as the minimum, and half of the open-long-enough points go to places that stay open longest, up to six hours.

Trip times are estimates from straight-line distance, adjusted to match real walking routes on campus. Walking assumes 3 mph, and the bus between campuses is counted as 20 minutes including the wait. "Show me the way" on a spot has the real one.

## What it relies on

| Thing | If it goes away or changes |
| --- | --- |
| U-M hours and finals dates | Copied by hand, so they go stale. Check them every term. |
| MapLibre, which draws the map | The page says the map couldn't load, and everything else still works. It comes from jsDelivr, with unpkg as a backup. |
| OpenFreeMap, the map itself | Same as above. It's free, with no key or account. The dark and light themes each use one of its styles. |
| OpenStreetMap's walking routes, run by FOSSGIS | The page says it couldn't get directions. It's a shared free service, so a very popular site would need its own. |
| U-M's events calendar | The page says it didn't load, and everything else still works. It's for non-commercial sites only. |
| Google or Apple Maps links | Directions stop opening. Ranking still works. |
| U-M's Magic Bus site | The live bus times button stops working. MStudy's own bus trip still shows. |
| Photon, run by komoot, for address search | The search box says it couldn't look up addresses, and campus buildings still work. It's free with no key, but busy use gets slowed down. `PHOTON` at the top of the starting-point code in **src/app.js** is the one line to change. |
| A secure (https) address | Phones won't share location without one. GitHub Pages provides it. |
| Python 3 | Needed to rebuild, not to use the site. |
| An .xlsx editor | Needed for **student-notes.xlsx**. Excel, Google Sheets and LibreOffice should all work. |

There's no server, account, database or package to keep updated.

## What's saved on the device

Choices are kept in the browser's local storage under `mstudy`: the dorm and school picks, study length, What matters today, campus, maps app, theme, the starting place, the saved and recent places, and favorites (by spot id, so don't rename a spot's `id`). Nothing goes to a server. If someone turns off "Remember my choices on this device", only `{"remember": false}` is kept, and everything else lasts until the page closes. It lasts until someone clears their browser data, and private windows forget it when they close. On iPhones, Safari can clear it after about a week without a visit, unless the site is added to the Home Screen. Saving a place or a favorite asks the browser to keep the site's storage.

## Later plans

- **Accounts, if the site is published.** Signing in would be optional, so saved places, favorites and settings can follow someone to another device, and the planned review system knows who wrote each review. Everything keeps working without one. It would need a server (free tiers like Supabase or Firebase would do), a privacy policy and a way to delete an account. U-M's own login isn't open to unofficial sites without U-M's approval.
- **iCloud backup in the iPhone app.** The app keeps choices in its own storage until it's deleted. It could also back them up through iCloud, with no MStudy server.

## iPhone app

**ios/** is a small app that shows the live site full-screen, and a copy of the site built into the app when there's no connection. Favorites and settings are kept in the app. Maps, the bus app and source links open in their own apps.

After each push that changes **ios/** or the site's code, GitHub builds an unsigned **MStudy.ipa** on its Mac machines and puts it on the [iphone-app release](https://github.com/sity06/mstudy/releases/tag/iphone-app). The site itself updates in the app without reinstalling, so only changes to the app need a new install.

### Install it on an iPhone (free, with Sideloadly)

An app from outside the App Store has to be "sideloaded": signed with your own Apple ID, then installed from a computer. With a free Apple ID, it runs for 7 days before it needs a refresh, and a phone can have 3 such apps at once. The paid Apple Developer Program ($99 a year) removes those limits and adds TestFlight.

One-time setup on Windows:

1. Install [Sideloadly](https://sideloadly.io), the Windows download on its home page.
2. Install iTunes and iCloud from the "Web iTunes" and "Web iCloud" links on Sideloadly's site, not from the Microsoft Store. If the Store versions are installed, uninstall them first. Restart afterward.
   - After the restart, Windows may say Bonjour's `mdnsNSP.dll` "is blocked from loading into the Local Security Authority". That's harmless: tick "Don't show this message again" and cancel. Don't turn off the protection to stop it.
   - To check the setup, Settings → Apps should list iTunes, iCloud and Apple Mobile Device Support, and the Services app should show Apple Mobile Device Service running.
3. Plug in the iPhone with a cable that carries data (many only charge), unlock it, and tap **Trust**. If no Trust prompt appears, Windows isn't seeing the phone: try another cable or port.

Each install:

1. Download [MStudy.ipa](https://github.com/sity06/mstudy/releases/download/iphone-app/MStudy.ipa).
2. In Sideloadly, check the iPhone shows under iDevice, drag in MStudy.ipa, enter the Apple ID, and click **Start**. Enter the password and the code Apple sends.
3. On the iPhone, the first time: Settings → General → VPN & Device Management → trust the Apple ID's developer app, and turn on Settings → Privacy & Security → **Developer Mode** (it restarts).

To keep it from expiring, turn on Sideloadly's automatic refresh and tick "Sync with this iPhone over Wi-Fi" for the phone in iTunes. It then refreshes over Wi-Fi whenever the computer is on. Otherwise, plug in and click Start again within 7 days.

### Why not SideStore

SideStore can refresh apps on the phone itself, with a Shortcuts automation, but it was tried and set aside in December 2026:

- It needs a local VPN app. LocalDevVPN and StosVPN aren't in the App Store in every country, and a regular VPN such as ProtonVPN doesn't work. SideStore's older WireGuard method does: install [WireGuard](https://apps.apple.com/app/wireguard/id1441195209), import [SideStore.conf](https://github.com/SideStore/SideStore/releases/download/0.3.1/SideStore.conf) with + → Create from file or archive, and switch it on. SideStore's docs call WireGuard outdated, and it only works with some SideStore versions.
- Signing in to SideStore failed with an "ADI" error, even after Reset adi.pb and a clean reinstall from [iloader](https://github.com/nab138/iloader/releases). iloader itself signed in fine, so the trouble was SideStore's sign-in on the phone.

Sideloadly needs neither the VPN nor SideStore's sign-in.

The app icon is the MStudy wordmark in the dark theme's colors, drawn on each build by **ios/make-icon.swift**. It uses the font [Inter](https://rsms.me/inter/) (SIL Open Font License), since Apple's license for SF Pro doesn't allow it in a logo. The latest icon is on the release page as icon.png.

## Try location on your computer

Browsers only share location with secure pages. If it doesn't work from the file and `py add_photos.py` is running, open http://127.0.0.1:8124/index.html. Otherwise, run this and open http://localhost:8000.

~~~powershell
py -m http.server --bind 127.0.0.1 8000
~~~

## Credits

Most building coordinates, and the elevator notes (shortened), are from [MGuide](https://mguide.app/about/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Maps and walking routes are from [OpenStreetMap](https://www.openstreetmap.org/copyright), through [OpenFreeMap](https://openfreemap.org) and [FOSSGIS](https://www.fossgis.de). Address search is by [Photon](https://photon.komoot.io), from komoot, with OpenStreetMap data. **src/doors.json** combines OpenStreetMap, MGuide and the buildings' own pages, and **src/food.json** and **src/places.json** come from OpenStreetMap, so all three are available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). The wheelchair and walking icons are from [Temaki](https://github.com/rapideditor/temaki), which is public domain. Events are from [Happening @ Michigan](https://events.umich.edu), run by Student Life at the University of Michigan. Photo credits are under each photo and in **photos/credits.json**. Published student reviews are paraphrased and linked on each spot.
