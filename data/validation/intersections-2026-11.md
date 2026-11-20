# Top 500 intersections: ours vs CHEKPEDS's (#63)

**Report generated:** 2026-11-20
**Data current as of:** crashes through 2026-11-15 (NYC Open Data h9gi-nx95); LION 26D

Made by `pipeline/pick_intersections.py --compare`.


- Ours: crashes that injured or killed someone, 2024-11-01 to 2026-10-31, in 90-ft circles around 45,473 intersections from LION 26D. Counts 44 down to 11. Tie at the cutoff: 49 of 105 intersections with 11 crashes kept (more people injured or killed in the window first, then the lower LION node ID).
- CHEKPEDS's: `nyc_highcrash_intersections` as copied from CARTO. Their counts run 51 down to 11, from whenever GreenInfo last refreshed the list (the date is not recorded). "Now" below is our count for their own circle in our window.

**Overlap: 313 of 500 of CHEKPEDS's circles are in our 500** (their center within 90 ft of one of our 500 corners; 297 distinct corners). 203 of ours are new.

By borough (theirs / ours):

| borough | theirs | ours |
|---|---|---|
| Bronx | 78 | 98 |
| Brooklyn | 212 | 197 |
| Manhattan | 79 | 76 |
| Queens | 114 | 111 |
| Staten Island | 17 | 18 |

### Top 10, ours

| rank | intersection | borough | crashes |
|---|---|---|---|
| 1 | BRUCKNER BOULEVARD & LEGGETT AVENUE | Bronx | 44 |
| 2 | BRUCKNER BOULEVARD & HUNTS POINT AVENUE | Bronx | 43 |
| 3 | BRUCKNER BOULEVARD & EAST 138 STREET | Bronx | 40 |
| 4 | MEEKER AVENUE & METROPOLITAN AVENUE & RODNEY STREET | Brooklyn | 40 |
| 5 | BUFFALO AVENUE & EASTERN PARKWAY | Brooklyn | 39 |
| 6 | EASTERN PARKWAY & PORTAL STREET | Brooklyn | 39 |
| 7 | ATLANTIC AVENUE & PENNSYLVANIA AVENUE | Brooklyn | 36 |
| 8 | BRUCKNER BOULEVARD & EAST TREMONT AVENUE | Bronx | 33 |
| 9 | ROCKAWAY PARKWAY & SHORE PARKWAY | Brooklyn | 33 |
| 10 | JAMAICA AVENUE & PENNSYLVANIA AVENUE | Brooklyn | 32 |

### Top 10, CHEKPEDS's

| intersection | borough | their count | now |
|---|---|---|---|
| BRUCKNER BLVD & LONGWOOD AVE | Bronx | 51 | 23 |
| BRUCKNER BLVD & LEGGETT AVE | Bronx | 44 | 44 |
| BUFFALO AVE & EASTERN PKWY | Brooklyn | 44 | 39 |
| ATLANTIC AVE & PENNSYLVANIA AVE | Brooklyn | 37 | 36 |
| BRUCKNER BLVD & E 138 ST | Bronx | 36 | 40 |
| LINDEN BLVD & PENNSYLVANIA AVE | Brooklyn | 36 | 30 |
| METROPOLITAN AVE & RODNEY ST | Brooklyn | 35 | 40 |
| JAMAICA AVE & PENNSYLVANIA AVE | Brooklyn | 34 | 32 |
| BUSHWICK AVE & JAMAICA AVE | Brooklyn | 33 | 32 |
| EASTERN PKWY & HOWARD AVE | Brooklyn | 33 | 21 |

### Biggest drops: their highest-count circles not in our 500

| intersection | borough | their count | now | our rank |
|---|---|---|---|---|
| E FORDHAM RD & SOUTHERN BLVD | Bronx | 27 | 22 | - |
| E GUN HILL RD & NEWELL ST | Bronx | 24 | 21 | - |
| ASTORIA BLVD N & STEINWAY ST | Queens | 20 | 11 | 550 |
| EASTERN PKWY & TROY AVE | Brooklyn | 20 | 8 | 918 |
| 188 ST & GRAND CENTRAL PKWY WB EN 188 ST | Queens | 19 | 22 | - |
| DELANCEY ST & ESSEX ST | Manhattan | 19 | 10 | 634 |
| E 183 ST & GRAND CONCOURSE | Bronx | 19 | 10 | 628 |
| CLINTON ST & DELANCEY ST | Manhattan | 18 | 16 | - |
| BAISLEY BLVD & ROCKAWAY BLVD | Queens | 17 | 10 | 623 |
| ATLANTIC AVE & KINGSTON AVE | Brooklyn | 17 | 10 | 668 |
| BOWERY & DELANCEY ST | Manhattan | 17 | 9 | 735 |
| BOWERY & KENMARE ST | Manhattan | 17 | 9 | 735 |
| NORTHERN BLVD & PARSONS BLVD | Queens | 17 | 8 | 1038 |
| CROSS BAY BLVD & N CONDUIT AVE | Queens | 16 | 10 | 574 |
| 30 AVE & 31 ST | Queens | 16 | 9 | 863 |

### Biggest additions: our highest-ranked that were not in theirs

| rank | intersection | borough | crashes |
|---|---|---|---|
| 6 | EASTERN PARKWAY & PORTAL STREET | Brooklyn | 39 |
| 13 | CHURCH AVENUE & OCEAN PARKWAY | Brooklyn | 32 |
| 16 | JAMAICA AVENUE & JERICHO TURNPIKE | Queens | 30 |
| 21 | BORDEN AVENUE & VAN DAM STREET | Queens | 28 |
| 22 | 3 AVENUE & CROSS BRONX EXPRESSWAY | Bronx | 27 |
| 29 | 20 AVENUE & WHITESTONE EXPRESSWAY | Queens | 25 |
| 39 | CLEARVIEW EXPRESSWAY & NORTHERN BOULEVARD | Queens | 24 |
| 46 | 168 STREET & GRAND CENTRAL PARKWAY | Queens | 23 |
| 52 | HORACE HARDING EXPRESSWAY & SPRINGFIELD BOULEVARD | Queens | 22 |
| 53 | FLATBUSH AVENUE EXTENSION & TILLARY STREET | Brooklyn | 22 |
| 72 | EAST 149 STREET & EXTERIOR STREET | Bronx | 20 |
| 74 | APOLLO STREET & MEEKER AVENUE & VANDERVOORT AVENUE | Brooklyn | 20 |
| 86 | EAST 177 STREET & GRAND CONCOURSE | Bronx | 19 |
| 88 | 164 STREET & GRAND CENTRAL PARKWAY | Queens | 19 |
| 90 | EAST BURNSIDE AVENUE & GRAND CONCOURSE | Bronx | 19 |
