# Camera captures for #158, cases 7 and 6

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

## Case 6: the Namibia stand-in

Amazonbot fetching Namibia's entity page lands outside first, on the stand-in badge, before
the dive. On a phone the place label sat on the badge, so you could read neither.
`before-narrow-6-standin-outside.jpg` is `main` (45f4855); `after-*` is this branch.
`after-report.txt` is now a full rerun of every case on this branch.

The script gains two ways in, both with real app paths, and samples the stand-in about
every 100 ms while the outside shot is held and while the badge fades:

- **`6-standin-click`:** a real tap on Amazonbot's row, which opens the details sheet.
- **`6-standin-follow`:** Amazonbot's row is taken out of the feed and put back, so
  Camera follows picks it up as a new fetch.

`shotReport().standIn` says whether the whole badge (octahedron and icon) is inside the free
area, whether the label is placed and clear of the badge, the caption and the HUD, and which
slot it uses (0 above, 1 below, 2 right, 3 left).

| Case 6, outside shot | Badge whole | Label | Bad frames held / fading | Eye |
|---|---|---|---|---|
| Phone, scene select, before → after | – → in | **on the badge → below it** | – → 0 / 0 | 115.3 → 130.8 |
| Phone, tap with sheet | in | below | 0 / 0 | 145.2 |
| Phone, Camera follows | in | below | 0 / 0 | 130.8 |
| Desktop, scene select, before → after | – → in | below | – → 0 / 0 | 103.4 → 112.5 |
| Desktop, tap / Camera follows | in | below | 0 / 0 | 112.5 |

- **How:** the place label may move to one of four slots around its anchor, pushed clear
  of the badge and kept inside the free area. It keeps its slot while that slot stays valid,
  so it doesn't jump during hover or fade. The outside shot is fitted to the whole badge and,
  as for case 7, fitted again in flight when the details sheet opens.
- **Other cases:** same results as before. Two landings differ in distance only, with
  everything still in frame: desktop case 2 (eye 40 → 39.2, within run-to-run spread) and
  phone case 3 (49.6 → 43.6).
- **A flaky run:** one earlier full run had 7 overlapping frames in desktop
  `6-standin` while the shot was held. After Codex's review of PR #165 the badge's box is cut
  at the near plane instead of dropping corners behind it, and every screen box shares one
  refreshed camera. Since then, every desktop case, phone tap and follow, and two more
  retakes of desktop `6-standin` had no bad frame. `after-report.txt` takes those lines from
  that rerun and the other phone lines from the full run before it.
- **Missing evidence:** a line ends in `INCOMPLETE` when a place never held outside, a
  stand-in was never sampled there, or a DevTools call got no reply in 30 s. The first bad
  sample, if any, is logged with the boxes compared and the camera's pose.
- **Still open:** the label sits a little low, because the badge's obstacle box is drawn
  conservatively around its hover.
