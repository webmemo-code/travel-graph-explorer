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
| Desktop, scene select, before → after | in → in | – → in | whole → whole | in → in | 105.7 → 105.8 (same shot) |
| Phone, scene select, before → after | in → in | – → in | **cut → whole** | in → in | 105.8 → 125.2 |
| Phone, tap with sheet, before → after | in → in | – → in | **cut → whole** | in → in | 105.8 → 140.9 |

- **Cases 1–6:** same `interior`, end and caption results as before. Case 5 (Sossusvlei)
  keeps its destination-only shot (eye 114) on both screens.
- **The tap:** the details sheet opens as the flight starts and changes the free area, so a
  shot still in flight is fitted again for it (`refitAgentShot`). That is why the tap lands
  farther out than the scene select. Two retakes of case 7 on both screens gave the same
  results. Case 7 is from the retake after Codex's review of PR #160, where the caption is
  measured from the satellite's fixed anchor.
- **A missed tap in the first run:** a demo poll could restore the full list between
  keeping the row and tapping it. The tap then missed (`row:missing`) and the camera stayed
  home; desktop `7-okf-click` in `before-report.txt` shows this. The script now keeps the
  row and taps it in one step, with a retry. `before-retake-report.txt` has that case with
  a real tap. Aman's label varying between runs is case 2 of #158.
- **Still open:** OpenAI's other satellites hover at the same headquarters, and one of
  their icons can partly overlap the caption (`after-narrow-7-okf-click.jpg`). This
  change doesn't address that.
