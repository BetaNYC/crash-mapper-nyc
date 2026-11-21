# Top 500 intersections: ours vs CHEKPEDS's (#63)

**Report generated:** 2026-11-20
**Data current as of:** crashes through 2026-11-15 (NYC Open Data h9gi-nx95); LION 26D

Made by `pipeline/pick_intersections.py --compare`.


- Ours: crashes that injured or killed someone, 2024-11-01 to 2026-10-31, in 90-ft circles around 45,473 intersections from LION 26D. Counts 44 down to 11. Tie at the cutoff: 67 of 103 intersections with 11 crashes kept (more people injured or killed in the window first, then the lower LION node ID).
- Twin corners: 1785 corners less than 50 ft apart were merged into 856 places before ranking (797 of them pairs), so one crossing takes one spot. 17 of the 500 are merged places; a crash inside two of a place's circles counts once.
- CHEKPEDS's: `nyc_highcrash_intersections` as copied from CARTO. Their counts run 51 down to 11, from whenever GreenInfo last refreshed the list (the date is not recorded). "Now" below is our count for their own circle in our window.

**Overlap: 319 of 500 of CHEKPEDS's circles are in our 500** (their center within 90 ft of one of our 500 corners; 296 distinct corners). 204 of ours are new.

By borough (theirs / ours):

| borough | theirs | ours |
|---|---|---|
| Bronx | 78 | 97 |
| Brooklyn | 212 | 197 |
| Manhattan | 79 | 76 |
| Queens | 114 | 112 |
| Staten Island | 17 | 18 |

### Top 10, ours

| rank | intersection | borough | crashes |
|---|---|---|---|
| 1 | BRUCKNER BOULEVARD & LEGGETT AVENUE | Bronx | 44 |
| 2 | BRUCKNER BOULEVARD & HUNTS POINT AVENUE | Bronx | 43 |
| 3 | BRUCKNER BOULEVARD & EAST 138 STREET | Bronx | 40 |
| 4 | MEEKER AVENUE & METROPOLITAN AVENUE & RODNEY STREET | Brooklyn | 40 |
| 5 | BUFFALO AVENUE & EASTERN PARKWAY | Brooklyn | 39 |
| 6 | ATLANTIC AVENUE & PENNSYLVANIA AVENUE | Brooklyn | 36 |
| 7 | BRUCKNER BOULEVARD & EAST TREMONT AVENUE | Bronx | 33 |
| 8 | ROCKAWAY PARKWAY & SHORE PARKWAY | Brooklyn | 33 |
| 9 | JAMAICA AVENUE & PENNSYLVANIA AVENUE | Brooklyn | 32 |
| 10 | KENT AVENUE & WILLIAMSBURG ST EAST | Brooklyn | 32 |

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
| ASTORIA BLVD N & STEINWAY ST | Queens | 20 | 11 | 530 |
| EASTERN PKWY & TROY AVE | Brooklyn | 20 | 8 | 885 |
| 188 ST & GRAND CENTRAL PKWY WB EN 188 ST | Queens | 19 | 22 | - |
| E 183 ST & GRAND CONCOURSE | Bronx | 19 | 10 | 605 |
| DELANCEY ST & ESSEX ST | Manhattan | 19 | 10 | 611 |
| CLINTON ST & DELANCEY ST | Manhattan | 18 | 16 | - |
| BAISLEY BLVD & ROCKAWAY BLVD | Queens | 17 | 10 | 600 |
| ATLANTIC AVE & KINGSTON AVE | Brooklyn | 17 | 10 | 644 |
| BOWERY & DELANCEY ST | Manhattan | 17 | 9 | 709 |
| BOWERY & KENMARE ST | Manhattan | 17 | 9 | 709 |
| NORTHERN BLVD & PARSONS BLVD | Queens | 17 | 8 | 1003 |
| CROSS BAY BLVD & N CONDUIT AVE | Queens | 16 | 10 | 554 |
| 30 AVE & 31 ST | Queens | 16 | 9 | 833 |

### Biggest additions: our highest-ranked that were not in theirs

| rank | intersection | borough | crashes |
|---|---|---|---|
| 11 | CHURCH AVENUE & OCEAN PARKWAY | Brooklyn | 32 |
| 14 | JAMAICA AVENUE & JERICHO TURNPIKE | Queens | 30 |
| 19 | BORDEN AVENUE & VAN DAM STREET | Queens | 28 |
| 20 | 3 AVENUE & CROSS BRONX EXPRESSWAY | Bronx | 27 |
| 27 | 20 AVENUE & WHITESTONE EXPRESSWAY | Queens | 25 |
| 36 | CLEARVIEW EXPRESSWAY & NORTHERN BOULEVARD | Queens | 24 |
| 43 | 168 STREET & GRAND CENTRAL PARKWAY | Queens | 23 |
| 49 | HORACE HARDING EXPRESSWAY & SPRINGFIELD BOULEVARD | Queens | 22 |
| 50 | FLATBUSH AVENUE EXTENSION & TILLARY STREET | Brooklyn | 22 |
| 70 | APOLLO STREET & MEEKER AVENUE & VANDERVOORT AVENUE | Brooklyn | 20 |
| 81 | EAST 177 STREET & GRAND CONCOURSE | Bronx | 19 |
| 83 | 164 STREET & GRAND CENTRAL PARKWAY | Queens | 19 |
| 85 | EAST BURNSIDE AVENUE & GRAND CONCOURSE | Bronx | 19 |
| 89 | HARLEM RIVER DRIVE & WEST 155 STREET | Manhattan | 19 |
| 92 | GRAND CENTRAL PARKWAY & MAIN STREET | Queens | 19 |
