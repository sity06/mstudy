# MStudy - Project Documentation

## Overview

MStudy is a website (with an iPhone app in testing) that students can use the same way they use M-Bus or MDex. Its goal is to help students quickly find detailed information about study spots around campus, and then get them there in just a few clicks. If you allow it, MStudy can use your location to time the trip and walk you to the right door.

As a student myself, I’ve gotten frustrated with the constant growing pain of figuring out where I’m going to study after classes. Is it going to be too busy? I’ve never been there before, so what’s it like? When I’d get there, it’d be freezing, and the nearest outlet must have been in some pocket dimension. Then I’d end up throwing in the towel and going home.

When I searched online, information about the study spots inside each building was either too general or too vague, both about where they are and what they’re like. So I created this project in the hope that students could know what a spot is like before they go, check that it will be open for as long as they need, and get there without the guesswork.

Right now, MStudy covers 115 study spots in 56 buildings on Central Campus, North Campus and the Hill.

*MStudy is an independent project, made and run by students. It isn’t an official University of Michigan site, and the university doesn’t run, sponsor or endorse it.*

## How to Use It

1. Fill in the sentence at the top: when you’re leaving, where you’re starting from, and how long you’ll study. Tap how long to type any length, like 2.5 hours or 45 minutes, or pick one. Not sure how long? Pick “Who knows how long,” and places that stay open later move up.
1. Tap “Use my location” for trip times from where you are. Until you do, they start from the Diag. To start somewhere else, pick “manually search instead” at the bottom of the list and type a building, like IOE, or an address. Places you’ve searched for show up in the list next time, and you can save up to 3, like Home or Work, to keep them at the top.
1. Under “What matters today?”, tap anything you care about, like Quiet, Outlets or Desk space.
1. If your MCard gets you into your dorm or your school’s building, pick them in Settings. Search or scroll to find yours.
1. Choose Central, North or Anywhere, then tap “Find spots.” The best matches come first, and you can see them as a list or on a map.
1. Open a spot to see the day’s schedule, what it’s like, where to eat and how to find it, then tap “Show me the way.”

## Features

- **Directions**
  - To get you there, MStudy opens Google Maps (or Apple Maps) first, plus U-M’s Magic Bus for live bus times, since they know where the buses are right now. MStudy’s own map is the backup: it draws the way to the door, and if you tap Start, it follows along and checks off each turn. The name of the game here is specificity: it’s one thing to know where a building is and its outline on a map, but knowing its entrances and accessibility in relation to where you’re standing takes in-depth info and GPS.
  - MStudy combines open-source maps from OpenStreetMap with U-M building info to make its own list of entrances, along with any accessibility information. The walking route goes to the best door for you, doors with the wheelchair symbol are listed as accessible, and you can switch to another door at any time.
  - Once you arrive, a “Need help finding the spot?” link gives a few steps from the door you came in to the spot itself, like which elevator to take and which floor to get off on. 26 spots have these steps so far.
- **Building and Study Area Separation**
  - Each building and each study area inside it has its own hours. A building can lock its doors while people inside are allowed to stay, so MStudy keeps the two apart and only suggests spots that will be open when you get there. During finals, it uses finals hours wherever a building posts them. A spot’s page shows that day’s schedule in full, including events in the building, and “Full schedule” opens the whole week.
- **Photos of Each Study Area**
  - Photos show the study area itself rather than the outside of the building, and every photo is credited. Spots without a good photo of the actual space go without one for now.
  - This helps students picture each study area inside a building separately, and get a feel for the place they’re choosing, instead of imagining one vague mix of every space in the building.
- **Student Ratings and Reviews**
  - Spots are rated from 1 to 5 on things like getting a seat, quiet, outlets and daylight, using articles and blog posts by U-M students. I keep my own opinions out of the ratings so they stay objective. Each spot’s “Ratings and reviews” leads with the overall rating, then sums up each review in our own words, with a link to the original.
- **Events and MCard Access**
  - A spot’s schedule lists public events in the building that day, from Happening @ Michigan, so you don’t walk into a room that’s been booked.
  - In Settings, you can pick your dorm (or “No dorm / commuter”) and your school from lists of every one on campus. Study spaces your MCard opens join your results, and the lists show which picks open any.
- **Food Nearby**
  - Each spot says whether there’s food in the building, or how many minutes’ walk it is to the closest place, cafés included. The places themselves are one tap away.
- **Amenities**
  - A spot’s page has an Amenities card that lists what’s at the spot and in the building, like booths, computers, printing, lockers, a reflection room or rooms you can book. Tap it to see where each one is and how it works. Searching All spots finds them too.
  - “Desk space” counts a spot when more than half its seats pull up to a table, desk or counter, computer stations included. Coffee tables and side tables don’t count.
- **Favorites**
  - Tap the star on any spot to add it to Favorites. That section shows whether each one is open and how long it takes to get there, with the open ones first.
- **Settings**
  - Settings has your dorm and school, your saved places (rename, remove or add one), which maps app opens, and light or dark mode. MStudy follows your phone’s light or dark mode unless you pick one.
  - You can turn off “Remember my choices on this device,” or clear everything MStudy kept on your phone or computer.

## How Spots Are Sorted

MStudy doesn’t show a score. The photos and student ratings let you judge a spot for yourself. The results still come in order, though. Being open for your whole session counts the most, then the trip, your chances of getting a seat, the vibe and how warm it is. Anything you pick under “What matters today?” counts extra. A spot drops if it’s rated poorly on something you picked, or if an event is listed in it while you’d be studying.

Each review counts once, and the page shows the average along with how many reviews it came from. The search page also shows how many review sources MStudy draws on. If a review didn’t give an overall rating, it gets one from the average of its other ratings. U-M’s own room descriptions only fill in what no student has rated, and reviews older than 3 years are dropped.

## Privacy

There are no accounts. MStudy only uses your location when you share it, by tapping “Use my location” or “Show me the way.” It stays on the page until you ask for directions. Then walking directions, including the walks to and from the bus, send it to OpenStreetMap’s route finder. Opening your maps app sends it to Google or Apple. If you search for a starting point, campus buildings are found on the page itself, but what you type is also sent to Photon, an OpenStreetMap search run by komoot, to look up addresses. Your choices, like how long you usually study, your dorm and school, places you searched for or saved, your favorites, and light or dark mode, are saved in your own browser for next time, unless you turn that off in Settings. Your location isn’t saved.

## Sources and Credits

- **Hours, rooms and floor plans:** the buildings’ and libraries’ own websites.
- **Events:** Happening @ Michigan, run by Student Life.
- **Maps and walking routes:** OpenStreetMap, through OpenFreeMap and FOSSGIS.
- **Building locations, elevator notes and some doors:** MGuide, a student-built campus guide, under CC BY 4.0.
- **The door list:** combined from OpenStreetMap (under the ODbL), MGuide and the buildings’ own websites.
- **Places to eat and campus buildings to start from:** OpenStreetMap, under the ODbL.
- **Address search:** Photon, from komoot, with OpenStreetMap data.
- **Student reviews:** linked on each spot.
- **Photos:** credited under each one.
- **Wheelchair and walking icons:** Temaki, which is public domain.

## Good to Know

MStudy is a student project, so double-check anything important. Hours change, rooms get booked, and places fill up fast during finals. Not every door has been checked in person, and power doors and elevators sometimes break, so call ahead if you’re counting on one. Places to eat close and change their hours. Trip times are estimates.
