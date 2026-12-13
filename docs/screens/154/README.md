# Camera captures for #154

`before-*` is main before #154: one satellite per bot and country, hovering over
the country the request came from. `after-*` is this branch: one satellite per bot,
over its operator's headquarters (`agentSpot` in `src/data/live.ts`). Both sets were
taken by [`capture.mjs`](capture.mjs). The `after` set was retaken once the script
was improved for Codex's review of PR #157: the outside frame of a place is taken
during the pause before the dive, `shotReport()` checks outside shots too, and there
is a seventh case. The `before` set predates that, so it has no outside frames and no
case 7. The full reports for every case and view are in `before-report.txt` and
`after-report.txt`. Only the frames that show something are kept here.

## Setup

| | |
|---|---|
| URL | `http://localhost:<port>/?live=demo-shots` (`pnpm dev`) |
| Before | a worktree of main with this branch's `src/data/live.ts` copied in, for the new demo rows |
| Browser | headless Chrome over the DevTools protocol, software WebGL (SwiftShader) |
| Desktop | 1600 × 1000, device pixel ratio 1 |
| Narrow | 390 × 844, DPR 2, mobile and touch emulation |

These are not the #135 settings: desktop there was DPR 1.9 in a real window, so
the images differ in sharpness, and in framing by a few units.

`node capture.mjs <baseUrl> <outDir> <tag> [debugPort]` (set `CHROME` to the
browser's path if it is not the default Windows one). For every case it loads the
page, waits for the scene and the agent rows, turns **Follow** off, presses
**Reset view**, clicks the row, waits 7 s, then saves the frame and
`__scene.shotReport()` with the eye's distance from the centre (`eyeR`). Headless
Chrome only draws frames while it is asked for something, so the script polls
during each wait.

`shotReport().pair` checks the last live row flown to from any shot, outside ones
included: whether the satellite and the destination are in frame, whether the
agent's caption is whole inside the HUD's free rectangle, and whether a stand-in
is in frame (null when none is shown).

A place lands outside, pauses 1 s while its border flashes, then dives inside.
Headless Chrome can stall longer than that between polls, so the script holds
that one timer: on landing it waits 1 s, saves `*-outside.jpg` with its report
(`outside` in the report), then lets the dive go and waits 8 s more.

Three rows were added to `DEMO_SHOTS` for this PR: Claude-SearchBot on the
Sossusvlei OKF article, Amazonbot on Namibia, and ChatGPT-User on the San
Francisco OKF article. The panel lists five rows (`AGENT_ROWS`), so the last two
are selected through `__scene.select` with the same pair a click would pass.

## Results

| Case | Desktop before → after | Narrow before → after |
|---|---|---|
| 1 Architecture | inside → inside | inside, topic label cut → inside, all labels whole |
| 2 Aman | inside → inside | inside, GPTBot caption cut → inside, caption whole, Aman label varies (see below) |
| 3 New Zealand | inside → inside | inside, badge cut at the right edge → inside, whole (eye 49.6, was 40.7) |
| 4 Wilderness | inside → inside | inside → inside |
| 5 Sossusvlei (OKF) | outside → outside | outside → outside |
| 6 Namibia (stand-in) | inside, stand-in shown → same | inside, stand-in shown → same |
| 7 San Francisco (OKF) | *after only*: outside, both ends and the caption in frame | *after only*: outside, both ends in frame, caption cut |

No shot that went inside before falls back outside now. Article fetches have no
interior shot in either version: the camera frames the article from outside, its
whole curve when it fits (case 7), else the destination alone (case 5, where the
satellite and its caption are out of frame on purpose).

Outside, agent captions were hidden: only the wheel's family names and the
selection are labelled there (#88). The caption of the agent a live row flies to
is now held, as an interior shot holds it, so case 7 names ChatGPT-User.

The outside frames of the two places (cases 3 and 6) show the border flash, the
stand-in and its beam to the target: the report has the stand-in and the
destination in frame, the real satellite out of it.

## Known gaps

- Narrow case 3: the Bay Area satellites (Anthropic, OpenAI, Perplexity) sit close
  together, and their captions overlap each other and a sector label. No caption is
  cut at the frame edge.
- Narrow case 7: the satellite sits at the left edge, close to the eye, and its
  caption does not fit. The outside article shot (`framePair`) fits the curve's
  points, not the agent's caption.
- Narrow case 6, outside: the Namibia label sits over the stand-in's badge. The
  stand-in carries no caption of its own.
- Narrow case 2: the Aman label was whole in the first `after` run (eye 48.2) and
  under the readers bar in the second (eye 46.3); the interior shot holds the agent's
  caption, not the entity's. The `before` run had it whole and GPTBot's caption cut.
- Before and after were taken on one machine with software rendering; frame timing
  can shift a flight by a fraction of a second between runs.
