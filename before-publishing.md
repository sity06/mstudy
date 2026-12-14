# Before publishing

What to look at before anyone else can open the site. Nothing here blocks personal use.

## Must do

- [ ] **Take down the photos without permission.** Since December 14, 2026, the live site and the iPhone app show the 136 photos in **photos/private/**, which came from U-M department, housing and other sites without permission to reuse them. The owner chose this while the site was only for their own use. They're on the **private-photos** branch only, never on main, so taking them down is one step:
  1. Delete the branch on GitHub: `git push origin --delete private-photos`, and locally `git branch -D private-photos`.
  2. Rerun the "Publish site" workflow (Actions tab → Publish site → Run workflow), or push anything to main. The build skips the photos once the branch is gone.
  3. Check the site, then remove "For now, the live site shows the private photos" from the README.
- [ ] Look through the private photos. For ones worth keeping, ask permission or find a licensed copy. **photos/private/sources.json** has the links that were saved.
- [ ] Check that no photo without permission is in main's history. Making the repo public also shows its whole history, so deleting a file later doesn't remove it. (Checked on December 14, 2026: none.)
- [ ] Email idstandards@umich.edu about the name and look. The name has "M" and "Study" in it, and U-M is strict about its marks.
- [ ] Decide if the name is too close to [UMStudy](https://apps.apple.com/us/app/umstudy/id6749000095), an iPhone app for U-M tutoring and study groups. This matters most for the App Store.
- [ ] Recheck hours for the current term, then run `py check.py`.
- [ ] Mark desk space on the spots still missing it (`"desks": true` or `false` in **src/spots.json**). The build says how many are done. Until then, "Desk space" only moves the spots that have it.
- [ ] Add doors (**src/doors.json**) and food (**src/food.json**) for the 19 buildings added in December 2026. Until then, routes go to the building itself and the spot shows no food. The build lists them.
- [ ] Find posted hours for the Connector lounge (603 E Madison) and ISR's James S. Jackson Atrium, then add them. They're left out because the site never guesses hours.

## Only allowed while the site makes no money

- **Event listings** from [Happening @ Michigan](https://events.umich.edu/terms). Non-commercial only, no ads near them, titles unedited, credit to Student Life and U-M. They can also ask for it to stop. Switch: `ON` at the top of **src/events.js**.
- **The Ross Winter Garden photo**. Its license is non-commercial. Delete the file and its entry in **photos/credits.json**.

## Free services that could limit a busy site

- **Address search** comes from [Photon](https://photon.komoot.io), run by komoot. Its terms ask for fair use, slow down heavy use, and promise nothing about staying up. Campus buildings don't need it. `PHOTON` in **src/app.js** is the one line to change.
- **Walking routes** come from FOSSGIS, a shared volunteer server. [Its rules](https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/) don't allow busy sites, or businesses that depend on it. `ROUTER` in **src/map.js** is the one line to change.

## Map rules still to meet

Checked December 12, 2026.

- [ ] FOSSGIS wants a link to https://www.openstreetmap.org/fixthemap near the map, and a contact email that's easy to find on the site.
- [ ] Keep **src/doors.json**, **src/food.json** and **src/places.json** open to anyone. They include OpenStreetMap data, whose license asks for that. A public repo is enough. If the repo stays private, link to the file from the site.
- [ ] Check the wheelchair symbols in person, or ask U-M's [Disability Navigators](https://disability.umich.edu) to look. They come from published pages, and a wrong one could leave someone stuck.

## Credits

| What | Where it's credited |
| --- | --- |
| Photos | Under each photo, and in **photos/credits.json** |
| Building pins, elevators and some doors: MGuide, CC BY 4.0 | Under "How spots are sorted, sources and privacy" below the results, and README |
| Maps, doors, food, campus buildings and routes: OpenStreetMap, OpenFreeMap, FOSSGIS | Map corner, each spot's "Places to eat", "How spots are sorted, sources and privacy", and README |
| Address search: Photon, from komoot | Under the search box when it shows addresses, "How spots are sorted, sources and privacy", and README |
| Events: U-M Student Life | Every spot page, and "How spots are sorted, sources and privacy" |
| Steps inside buildings: library pages, University Unions, MGuide and others | Under each set of steps |
| Student reviews | Paraphrased, dated and linked on each spot |
