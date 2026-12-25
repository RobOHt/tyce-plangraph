# PlanGraph

**Live** <https://roboht.github.io/tyce-plangraph/>

PlanGraph opens a construction drawing set and turns the references on it into links. Hover over `4/A-501` and the detail shows up beside it, click and you are on that sheet with a way back. References that lead nowhere turn red and are listed next to the drawing with what the sheet has instead.

![A note on a FEMA sheet that names two details that do not exist](docs/uat/01-lead-nowhere.png)

## What it finds

In FEMA's published plans for strengthening houses with a garage below, 16 of the 452 references lead nowhere. Six sheets say "See details 4 & 5 on Sheet D8 for footing details", and D8 stops at detail 3. The footing details are on D8.1.

In the Living Light house by the University of Tennessee it is 9 of 367. The door and window schedules send you to detail C4 on A-501 four times, and A-501 has no C4.

I looked up all 25 on the drawings, the note as printed and the sheet that it names.

![Hovering over a marker shows the detail from the other sheet](docs/uat/02-hover.png)

## Try it on your own set

Open a PDF exported from a CAD or BIM program, or drop it on the page. It is read in the browser and never uploaded. A set of 74 sheets took 1.5 seconds in Chrome on an M-series Mac.

## How it works

1. **Text and circles.** [pdf.js](https://mozilla.github.io/pdf.js/) gives the position of every piece of text and every line. Some programs draw a circle as four curves and some as forty loose strokes, so circles are fitted from the pieces.
2. **Sheet numbers.** A title block prints the number in the same spot on every sheet, in large type, with a different value each time. The reader looks for the spot where that holds.
3. **Details.** A number or letter in a marker with a name beside it, including names that take two lines.
4. **References.** Notes such as `Detail 1, Sheet D5`, `Details 4 & 5 on Sheet D8`, `A-213/5` and `2/-`, also when they run onto the next line, notes that only name a sheet such as `See Sheet S3` or `REFERENCE P-501`, and markers with one sheet, two sheets or an elevation number at each pointer.
5. **Following them.** Calling a reference dead is a claim about somebody's drawings, so a detail is only called missing when other details could be read on its sheet. A sheet is only called missing when every drawing in the file has a number that could be read, the set's own list of sheets does not name it, and the file does not look like part of a larger set. Otherwise it says that it could not check.

It runs on rules and calls no AI model. The rules are in [`src/engine`](src/engine) and use nothing but pdf.js.

## How well it reads

I tested it in three rounds. In each round the rules were frozen first, then sheets were picked at random, cut into pictures and read by a separate model (Claude Sonnet) that never saw PlanGraph's output. Where the two disagreed, the drawing decided. The count covers references that name both a detail and a sheet. It does not cover notes that only name a sheet, or whether a link lands on the right drawing.

| Round | Sheets | References | Found | Made up |
|---|---|---|---|---|
| 1, four sets the rules were not written for | 40 | 53 | 46 | 0 |
| 2, five more sets the rules were not written for | 57 | 243 | 71 | 14 |
| 3, other sheets from ten of the sets | 47 | 126 | 126 | 0 |

Round 2 is the one to remember. One office numbers its sheets `A2-312` and another draws its circles as loose strokes, and each of those habits took most of a set down until there was a rule for it. A new office can do that again, so expect a new set to need a new rule now and then. The sheets and references are in [`eval/rounds.json`](eval/rounds.json).

## What it cannot do

- Scans, and sheets whose lettering was exported as lines, have no text to read.
- It checks that a detail is there and not that it is the right one. The same FEMA set sends the reader to detail 4 on D7 for a footing, and that detail is a plywood diaphragm.
- Figures and tables are not followed.

## Run it

```bash
npm install
npm run dev                          # the page
npm test                             # 56 tests, two of them read the real drawing sets
npm run read -- path/to/set.pdf      # the same reader on the command line
npm run build
```

## The drawings

- **FEMA P-1100-2B**, October 2019, [plan set for living space over garage dwellings](https://www.fema.gov/sites/default/files/2020-08/fema_seismic-retrofit-family-dwellings-garage_p-1100-2b.pdf). Prepared by the Applied Technology Council for the California Earthquake Authority and FEMA. FEMA says most material on its site [may be copied without permission](https://www.fema.gov/about/website-information), and this file carries no copyright notice.
- **Living Light**, University of Tennessee, U.S. Department of Energy Solar Decathlon 2011, [as built drawings](https://web.archive.org/web/20111017194311/http://www.solardecathlon.gov/past/2011/pdfs/tenn_cd.pdf). Every sheet is marked "COPYRIGHT: NONE: PROJECT IS PUBLIC DOMAIN".

Neither FEMA, the Department of Energy nor the university has anything to do with this project.

## Corrections

The first version of this page went up on December 23, 2026 and described two bugs in how Tyce shows citations on drawings. I was wrong about both. I have since clicked all 29 citations in the same chat and every one highlighted the right place, so I took the claims down and built this instead.

Until December 25 the page listed a tenth dead end on the Living Light house, detail B on S-301. The marker says A1, which is there. The B is a zone letter of the sheet's border that is printed over the marker, and I had only looked at the sheet and not at the marker. Zone letters are now left out before anything else is read.
