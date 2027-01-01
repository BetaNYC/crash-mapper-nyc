# What's changed

This page lists the changes to NYC Crash Mapper that a reader would notice: new pages and layers, new data, data fixes, and corrections when the site showed something wrong. Newest first. Routine data updates are not listed. It covers the site BetaNYC rebuilt with CHEKPEDS, which began in November 2026, not the earlier crashmapper.org.

- **History begins:** 2026-11-18, the day the first version of the rebuilt site went online. Until December 27, 2026 it was a prototype, tested in the open.
- **Data refresh:** nightly from NYC Open Data

To report a bug, or to ask for a new feature, [open an issue on GitHub](https://github.com/BetaNYC/crash-mapper-nyc/issues).

## 2027-01-01: Older crashes are checked again every month

- **Tags:** Data
- **What changed:** NYPD sometimes goes back and corrects old crashes. The site already reads every crash since November 2023 again each night. Now it also reads the older ones, from July 2012 to October 2023, again once a month, and records how many the City added, removed, or edited. In the first check, on January 1, 2027, the City had added 2 older crashes and edited 3 since November 19, 2026. No injury or death counts changed.
- **More detail:** [Pull request 169](https://github.com/BetaNYC/crash-mapper-nyc/pull/169)

## 2027-01-01: The code is open to everyone, and changes are listed here

- **Tags:** Site
- **What changed:** Crash Mapper's code is now public on GitHub, with a new front page that says what the site is, where its data comes from, and how to run it. This page is new too: it lists every change a reader would notice since the rebuild began.
- **More detail:** [The code on GitHub](https://github.com/BetaNYC/crash-mapper-nyc)

## 2027-01-01: About says who makes Crash Mapper, with new text from CHEKPEDS

- **Tags:** Site
- **What changed:** The About page now says that NYC Crash Mapper is a partnership: CHEKPEDS owns it and created it, and BetaNYC builds and runs it with CHEKPEDS. CHEKPEDS also updated its text about the tool. It now says the crashes start in July 2012, not August 2011, and it names the sources for traffic summonses and illegal parking complaints.
- **More detail:** [Pull request 161](https://github.com/BetaNYC/crash-mapper-nyc/pull/161)

## 2026-12-30: Rank said 0 fatalities when deaths were only switched off

- **Tags:** Site, Correction
- **What changed:** The chart pages used to open with deaths switched off, as on the older site. When a link did not say to count deaths, Rank showed "0 fatalities" for every area, which read as if no one had died. For example, it showed 0 for Brooklyn, where the count is 124 for the two years Rank covered that day. The chart pages now open with deaths on, and Trend counts people injured or killed.
- **If you used the old numbers:** If you wrote down "0 fatalities" from Rank between November 19 and December 30, 2026, look again with the four Fatality buttons on. A chart link copied before then can still have deaths off, so check the buttons when you open one. Trend left out deaths too, unless they were on. Injury counts did not change. On Rank, areas with the same number of injuries can now be in a different order, because deaths break the tie.
- **More detail:** [Pull request 164](https://github.com/BetaNYC/crash-mapper-nyc/pull/164)

## 2026-12-30: The map left out deaths after a shared chart link

- **Tags:** Site, Correction
- **What changed:** If you opened a shared chart link and then pressed Map, the chart's filters came along, and nothing said so. Chart pages started with deaths off, so the map often left them out. The map now starts with everyone and every vehicle counted, whatever the chart link says.
- **If you used the old numbers:** If you went from a chart link to the map between November 19 and December 30, 2026, look again with every Injury, Fatality, and vehicle button on. Any that were off left people or crashes out of the map and its numbers.
- **More detail:** [Issue 149](https://github.com/BetaNYC/crash-mapper-nyc/issues/149)

## 2026-12-30: The small lines on Rank counted most people twice

- **Tags:** Site, Correction
- **What changed:** Each card on Rank has a small line that shows the trend over two years. It added most people twice, so its shape was a little off in areas with many people of no stated type. Each person now counts once.
- **If you used the old numbers:** This mistake was only in the shape of the small line, between November 19 and December 30, 2026. It did not touch the numbers on the cards or the order of the areas.
- **More detail:** [Issue 147](https://github.com/BetaNYC/crash-mapper-nyc/issues/147)

## 2026-12-30: Crash Mapper has its own address, crashmapper.nyc

- **Tags:** Site
- **What changed:** The site is now at crashmapper.nyc. Links to its first address, on betanyc.github.io, still work and go to the new one.
- **More detail:** [Pull request 162](https://github.com/BetaNYC/crash-mapper-nyc/pull/162)

## 2026-12-30: Back goes to the page you were on

- **Tags:** Site
- **What changed:** Your browser's Back button now goes from a chart page to the page before it, with your choices kept. Before, it left the site. In Safari, "Try again" now brings a chart page back after your connection drops.
- **More detail:** [Issue 148](https://github.com/BetaNYC/crash-mapper-nyc/issues/148) · [Pull request 165](https://github.com/BetaNYC/crash-mapper-nyc/pull/165)

## 2026-12-29: Compare puts two areas side by side

- **Tags:** Site
- **What changed:** Compare now opens on two areas for the same dates, side by side. Two time periods is its own choice, with a button on top of the page. Older links to Compare still open on two time periods. Pop-ups on the map have a bigger X that stays in sight while you scroll.
- **More detail:** [Issue 156](https://github.com/BetaNYC/crash-mapper-nyc/issues/156)

## 2026-12-29: A link keeps the address you looked up

- **Tags:** Site
- **What changed:** When you search for an address, the page's link now has that address in it. Anyone who opens the link sees the same pin and the same district buttons. Clear the search to take it out.
- **More detail:** [Issue 159](https://github.com/BetaNYC/crash-mapper-nyc/issues/159)

## 2026-12-27: Version 2.0, much faster on a phone

- **Tags:** Site
- **What changed:** In a test on a slow phone connection, the first numbers showed in about 5 seconds, down from 74. Every page now has the same menu and the same look. About is a page of its own, with a glossary and a page on how BetaNYC changed the data. If something does not load, the site says so and has a "Try again" button.
- **More detail:** [Pull request 146](https://github.com/BetaNYC/crash-mapper-nyc/pull/146)

## 2026-12-27: Trend could fall to 0 at the start of a month

- **Tags:** Site, Correction
- **What changed:** In the first days of a month, before the City had published any crashes for it, Trend's line could drop to 0. That was a month with no data yet, not a month with no crashes. The line now ends at the newest month that has crashes.
- **If you used the old numbers:** If Trend showed 0 for December 2026 in the first days of that month, ignore it and look again.
- **More detail:** [Pull request 146](https://github.com/BetaNYC/crash-mapper-nyc/pull/146)

## 2026-12-25: Draw two areas, and see the 20 worst intersections in any area

- **Tags:** Site, Data
- **What changed:** You can draw two areas of your own, name them, and see both on every chart page. On Rank, pick or draw an area to see up to 20 of its worst intersections. Trend now has one chart with one set of dates. The lists of intersections were counted again, because NYPD had corrected some records: about 13 counts changed, and one place in the top 500 was replaced.
- **More detail:** [Pull request 139](https://github.com/BetaNYC/crash-mapper-nyc/pull/139) · [Pull request 137](https://github.com/BetaNYC/crash-mapper-nyc/pull/137)

## 2026-12-25: Trend said crashes where the numbers were people

- **Tags:** Site, Correction
- **What changed:** Trend's axes said "Crashes", but the numbers were people injured or killed. Compare and Vehicle said "0 killed" when deaths were only switched off; they now say "turned off". Compare also said "<1% change" when a count went up from 0.
- **If you used the old numbers:** If you quoted Trend between November 19 and December 25, 2026, its numbers were people, not crashes, and only people injured unless deaths were on. If you wrote down "0 killed" from Compare or Vehicle, look again with the Fatality buttons on. If Compare said "<1% change", check whether the earlier count was 0.
- **More detail:** [Pull request 139](https://github.com/BetaNYC/crash-mapper-nyc/pull/139)

## 2026-12-23: Clearer disks, a 3D button, and violation codes in plain English

- **Tags:** Site
- **What changed:** With "Show as disks" on, each disk is one person: orange for injured, red for killed, with a mark for who it was. The top intersections in a community board have their own switch, and a 3D button tilts the map. Traffic summonses now show what a violation code means, in the words of New York State's Department of Motor Vehicles.
- **More detail:** [Pull request 133](https://github.com/BetaNYC/crash-mapper-nyc/pull/133) · [Issue 122](https://github.com/BetaNYC/crash-mapper-nyc/issues/122)

## 2026-12-10: Picking an area is easier, and deaths are bright red

- **Tags:** Site
- **What changed:** One box now finds an area: type part of its name or number, or pick it from the list. Deaths are a brighter red, easier to tell from the orange of injuries. Pressing a numbered ring on the map shows its counts and keeps your community board picked.
- **More detail:** [Issue 107](https://github.com/BetaNYC/crash-mapper-nyc/issues/107) · [Issue 110](https://github.com/BetaNYC/crash-mapper-nyc/issues/110)

## 2026-12-06: NYPD traffic summonses, police station houses, and disks

- **Tags:** Site, Data
- **What changed:** Two new layers show the traffic summonses NYPD wrote since 2018, and where its station houses are. "Show as disks" stacks the crashes at each spot, and the map can fill the whole screen. District lines moved to NYC Planning's newer release, 26D.
- **If you used the old numbers:** The new lines moved very few crashes: 1 to another City Council district, 8 to another neighborhood, and 8 to another State Senate district, out of about 2 million.
- **More detail:** [Pull request 103](https://github.com/BetaNYC/crash-mapper-nyc/pull/103) · [Pull request 104](https://github.com/BetaNYC/crash-mapper-nyc/pull/104)

## 2026-11-21: Today's district lines, and the 50 worst intersections in each community board

- **Tags:** Site, Data
- **What changed:** Every kind of district now uses NYC Planning's current lines. Before, most came from the older Crash Mapper: for example, it had 26 State Senate districts, and there are 28. Pick a community board on the map to see up to 50 of its worst intersections.
- **If you used the old numbers:** A district's count can differ from crashmapper.org's, and from this site's before November 21, 2026, because its lines changed. City Council lines changed two days earlier, on November 19. Neighborhoods are now the City's 2020 ones, so an old link to a neighborhood may find nothing.
- **More detail:** [Issue 82](https://github.com/BetaNYC/crash-mapper-nyc/issues/82) · [Issue 83](https://github.com/BetaNYC/crash-mapper-nyc/issues/83)

## 2026-11-20: Illegal parking complaints, and a new list of the worst intersections

- **Tags:** Site, Data
- **What changed:** A new layer shows complaints to 311 about illegal parking. The 500 worst intersections are now picked from the City's own street map, with the original Crash Mapper's method, and cover November 2024 to October 2026. The chart pages now work on a phone.
- **More detail:** [Pull request 77](https://github.com/BetaNYC/crash-mapper-nyc/pull/77) · [Issue 63](https://github.com/BetaNYC/crash-mapper-nyc/issues/63)

## 2026-11-20: The chart pages left out people NYPD lists without a type

- **Tags:** Site, Correction
- **What changed:** NYPD lists some people as injured or killed without saying if they were walking, cycling, or in a car. The map counted them, and the chart pages did not. Now both do, as "Unknown". For example, in City Council District 22, from November 2025 to October 2026, 76 of the 695 people injured are Unknown.
- **If you used the old numbers:** Injury and death counts taken from the chart pages on November 19 and 20, 2026 can be too low, and the order on Rank can be off. Look them up again.
- **More detail:** [Pull request 76](https://github.com/BetaNYC/crash-mapper-nyc/pull/76)

## 2026-11-20: Some intersections were missing crashes

- **Tags:** Data, Correction
- **What changed:** An intersection's count is every crash inside a circle around it. Where two circles overlap, a crash inside both was counted for only one of them. It now counts for both, as on the original Crash Mapper.
- **If you used the old numbers:** Counts for an intersection taken on November 18, 19, or 20, 2026 can be too low. Look them up again.
- **More detail:** [Pull request 71](https://github.com/BetaNYC/crash-mapper-nyc/pull/71)

## 2026-11-19: Every crash since July 2012, and four chart pages

- **Tags:** Site, Data
- **What changed:** The site now has every crash the City has published since July 2012. Before, it began in November 2023. Trend, Vehicle, Compare, and Rank are new, and so are Help and Share, and drawing an area of your own.
- **More detail:** [Issue 33](https://github.com/BetaNYC/crash-mapper-nyc/issues/33)

## 2026-11-19: Some boards and precincts were under the wrong borough on the charts

- **Tags:** Site, Correction
- **What changed:** The chart pages split a few community boards and precincts in two, one of them under the wrong borough. For example, Community Board 401 is in Queens, but the list also had it in the Bronx, and that copy could show 0: Compare showed no one injured there, where the count was 781. Each one now has a single name.
- **If you used the old numbers:** Counts for the split areas could be too low. The chart pages were online for less than a day before this fix. If you used one on November 19, 2026, look the count up again.
- **More detail:** [Issue 47](https://github.com/BetaNYC/crash-mapper-nyc/issues/47)

## 2026-11-18: The first version of the rebuilt Crash Mapper

- **Tags:** Site, Data
- **What changed:** BetaNYC put the first version online: CHEKPEDS's map, rebuilt with open source tools and NYC Open Data. It had the map, its filters, the address search, and crashes from November 2023 on.
- **More detail:** [Issue 1](https://github.com/BetaNYC/crash-mapper-nyc/issues/1)
