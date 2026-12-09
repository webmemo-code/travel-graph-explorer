# Camera captures for #135

`before-*` is the camera before #135 (captured on PR #137). `after-*` is the camera
with the interior shot wired in (PR 3a) and the place sequence (PR 3b). Both use the recipe below, so each pair
can be compared one to one. Rows that only exist in the `after` set are marked
*after only*.

## Setup

| | |
|---|---|
| Graph snapshot | `public/graph.json` from aa99c54 (2026-12-07: Travelmemo 490, Reisememo 696 posts) |
| URL | `http://localhost:5179/?live=demo-shots` (`pnpm dev`; any port works) |
| Blog scope | Both (default) |
| Desktop | 1600 × 1000 window, device pixel ratio 1.9; saved at 1600 px wide |
| Narrow | 390 × 844, DPR 2, mobile + touch emulation (Chrome DevTools); saved at 780 px wide |
| Motion | normal (reduced motion off) |

`demo-shots` serves the same traffic on every poll: readers from seed 135 and the
agent rows in `DEMO_SHOTS` (`src/data/live.ts`). The `before` set had three rows.
PR 3a added a fourth, Wilderness Safaris, which falls back to the outside shot on
a phone. Only the first poll follows a row, the newest one (Architecture). Later
polls repeat the same rows, so live follow does not fly again.

In a dev build, `window.__scene.shotReport()` says whether an interior shot is
held, whether its entity's label rendered wholly inside the HUD's free rectangle, and whether the satellite
is inside the HUD's free rectangle. Every `after` capture checks it.

## Steps

Waits are measured from the click (or from the load, for the follow captures).

**Desktop.** Each row is clicked from the shot before it, not from home.

1. Load the URL with Follow left on. Wait 6 s for live follow to fly to Architecture → `after-desktop-1-topic-follow` (*after only*)
2. Turn **Follow** off, press **Reset view**, wait 2.5 s → `*-desktop-0-home`
3. Click the agent row **ClaudeBot → Architecture**, wait 3 s → `*-desktop-1-topic`
4. Click **GPTBot → Aman**, wait 3 s → `*-desktop-2-interior`
5. Click **PerplexityBot → New Zealand**, wait 3.5 s → `before-desktop-3-place`. In the `after` set, wait 6 s
   instead: the whole sequence (outside flight 1.9 s, pause 1 s, dive 2 s) → `after-desktop-3-place`
6. Click **OAI-SearchBot → Wilderness**, wait 3 s → `after-desktop-4-fallback` (*after only*; inside on desktop)

**Narrow.** Rows are on the **AI agents** card, second in the swipe row. A
selected row's detail panel replaces the list, so a reload starts each row after
the first.

1. Load the URL with Follow left on. Wait 6 s for live follow to fly to Architecture → `*-narrow-1-topic-follow`
2. Turn **Follow** off, press **Reset view**, wait 2.5 s → `*-narrow-0-home`
3. From home, click **OAI-SearchBot → Wilderness**, wait 3 s → `after-narrow-4-fallback` (*after only*)
4. Reload, turn Follow off, press Reset view, wait 2.5 s, click **PerplexityBot → New Zealand**, wait 3.5 s
   (`after`: 6 s) → `*-narrow-3-place-from-home`
5. Reload the same way, click **GPTBot → Aman**, wait 3 s → `after-narrow-2-interior-from-home` (*after only*)

Clicking a row selects the entity, so the detail panel opens. Live follow does
not open it.

**Place sequence** (*after only*). Start from home as in desktop step 5, or narrow
step 4. Frames are taken 0.3 s, 2.1 s, 3.4 s and 6 s after the click, and combined
into one sheet → `after-desktop-3-place-sequence`, `after-narrow-3-place-sequence`.

## What the after set shows

| Event | Desktop | Narrow |
|---|---|---|
| Architecture (wheel topic) | inside, below the wheel | outside: the label on top of the tick does not fit |
| Aman | inside | inside |
| New Zealand (place) | border flash outside, then the dive inside, above the Lens panel | border flash outside; no interior shot fits, so it stays outside |
| Wilderness Safaris | inside | outside (fallback) |

## Known gaps

- Automatic follow is only exercised for Architecture. The place sequence is
  captured from a click. Follow runs the same code, except that it skips the
  trip back out when the camera is already inside (a unit test covers that rule).
- On phones the interior shot fits less often (Architecture and New Zealand fall
  back). Tuning for narrow screens is left for its own PR.
