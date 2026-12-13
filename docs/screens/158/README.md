# Camera captures for #158, case 7

Case 7 is ChatGPT-User fetching the San Francisco OKF article, framed from outside. On a
phone its caption was cut. `before-*` is `main` (45f4855) and `after-*` is this branch.
Both were taken with [`capture.mjs`](capture.mjs), #154's script with three changes:

- **Real tap:** case 7 is taken a second time, as `7-okf-click`, with a real tap on its
  row in the agents list (Codex on #158). The script keeps only that row in the panel's
  feed (`?debug`, `setLiveState`) so the row is listed and can be tapped. The tap opens
  the article's details sheet, as it does for a reader. `7-okf-fits` still selects
  through the scene and serves as the geometry baseline.
- **`sheet:`** in each line says whether the details sheet was open when measured.
- **`ONLY=<case,case>`** runs just those cases.

Setup and timing as in [`../154/README.md`](../154/README.md). `shotReport().pair` gains
`badgeInFrame`: every vertex of the satellite's octahedron, as rendered at that moment
(hover and spin included), inside the HUD's free rectangle. It is `null` for a reader.

## Results

| Case 7 | Satellite | Badge | Caption | Destination | Eye |
|---|---|---|---|---|---|
| Desktop, scene select, before → after | in → in | – → in | whole → whole | in → in | 105.7 → 105.7 (unchanged) |
| Phone, scene select, before → after | in → in | – → in | **cut → whole** | in → in | 105.8 → 132.6 |
| Phone, tap with sheet, before → after | in → in | – → in | **cut → whole** | in → in | 105.8 → 125.2 |

- **Cases 1–6:** same `interior`, end and caption results as before. Case 5 (Sossusvlei)
  keeps its destination-only shot (eye 114) on both screens.
- **Noise in the first before run:** case 2 (Aman) and desktop `7-okf-click` differed
  because the before and after runs shared the machine. Run alone, both match
  (`before-retake-report.txt`). Aman's label varying between runs is case 2 of #158.
- **Still open:** OpenAI's other satellites hover at the same headquarters, and one of
  their icons can partly overlap the caption (`after-narrow-7-okf-click.jpg`). This
  change doesn't address that.
