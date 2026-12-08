# Camera captures for #135

`before-*` is the camera as it was before #135 (captured on PR #137). The `after-*`
captures from PR 3 use the same recipe, so each pair can be compared one to one.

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
three agent rows in `DEMO_SHOTS` (`src/data/live.ts`). Only the first poll follows a
row, the newest one (Architecture). Later polls repeat the same rows, so live
follow does not fly again.

## Steps

Waits are measured from the click (or from the load, for the follow capture).

**Desktop.** Each row is clicked from the shot before it, not from home.

1. Load the URL. Turn **Follow** off, press **Reset view**, wait 2.5 s → `before-desktop-0-home`
2. Click the agent row **ClaudeBot → Architecture**, wait 3 s → `before-desktop-1-topic`
3. Click **GPTBot → Aman**, wait 3 s → `before-desktop-2-interior`
4. Click **PerplexityBot → New Zealand**, wait 3.5 s → `before-desktop-3-place`

**Narrow**

1. Load the URL with Follow left on. Wait 6 s for live follow to fly to Architecture → `before-narrow-1-topic-follow`
2. Turn **Follow** off, press **Reset view**, wait 2.5 s → `before-narrow-0-home`
3. From home, click **PerplexityBot → New Zealand** (on the **AI agents** card, second in the swipe row), wait 3.5 s → `before-narrow-3-place-from-home`

Clicking a row selects the entity, so the detail panel opens. Live follow does
not open it.

## Known gaps

- The New Zealand captures are stills taken after the country border's 2 s flash
  has faded. PR 3 records the whole sequence (the flash from outside, then the
  move inside) on desktop and at narrow width.
- Automatic follow is only exercised for Architecture. If PR 3 needs follow to
  fly to New Zealand, the demo must add that row after the first poll.
- No fallback event yet. It is added once PR 2's framing checks show which
  events fall back.
