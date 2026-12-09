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
PR 3a added a fourth, Wilderness Safaris, which fell back to the outside shot on
a phone until the phone tuning PR. Only the first poll follows a row, the newest one (Architecture). Later
polls repeat the same rows, so live follow does not fly again.

In a dev build, `window.__scene.shotReport()` says whether an interior shot is
held, whether its entity's label rendered wholly inside the HUD's free rectangle, whether the satellite
is inside it, and whether the agent's caption rendered wholly inside it (`agentLabel`). Every `after`
capture checks it. The satellite's own check is a point, so only `agentLabel` catches a clipped caption.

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
3. From home, click **OAI-SearchBot → Wilderness**, wait 3 s → `after-narrow-4-interior` (*after only*)
4. Reload, turn Follow off, press Reset view, wait 2.5 s, click **PerplexityBot → New Zealand**, wait 3.5 s
   (`after`: 6 s) → `*-narrow-3-place-from-home`
5. Reload the same way, click **GPTBot → Aman**, wait 3 s → `after-narrow-2-interior-from-home` (*after only*)

Clicking a row selects the entity, so the detail panel opens. Live follow does
not open it.

**Place sequence** (*after only*). Start from home as in desktop step 5, or narrow
step 4. Frames are taken 0.3 s, 2.1 s, 3.4 s and 6 s after the click (narrow: 2.0 s for the
second; the row is clicked from a script, since the click tool itself takes seconds), and combined
into one sheet → `after-desktop-3-place-sequence`, `after-narrow-3-place-sequence`.

## What the after set shows

| Event | Desktop | Narrow |
|---|---|---|
| Architecture (wheel topic) | inside, below the wheel | inside, from the wider grid: satellite top left, beam down to the topic |
| Aman | inside (a new shot: the old one cut off GPTBot's caption) | inside |
| New Zealand (place) | border flash outside, then the dive inside, above the Lens panel | border flash outside, then the dive inside, above the detail sheet; PerplexityBot's caption whole, the eye 14 units out |
| Wilderness Safaris | inside | inside, from the wider grid; the selection's lines faded, reader arcs and the entity's glow still busy |

While an interior shot is held, the agent's caption is drawn first and whole, and
the selection's focus and hotspot lines fade to a quarter of their strength, so the beam reads first.
The orange lines left in the Wilderness frames are live reader arcs. For comparison,
the exterior fallback it replaced is `after-narrow-4-fallback.jpg` on main before this PR.
`after-desktop-3-place-sequence.jpg` predates the fading; its last frame lands on the same shot.

On a phone, `frameAgentInterior` tries a wider grid of eyes when the first finds
nothing: shallow tilts (10–20° off the agent line) and nearer and farther eyes.
A scan over every entity inside the globe and the four demo satellites, at
390 × 844 with the HUD, the agent's caption included: 876 of 896 pairs (98%) get an interior shot,
up from 732 (82%). One that fit before is lost because its caption cannot be whole; all 20 left are
places. At 1600 × 1000 with the HUD 896 of 896 fit (895 before), but 596 shots moved: they had cut
off the agent's caption. A nearer eye than 14 units now costs a little score, so a wider shot wins
where one fits; the first grid starts at 14, so this only touches the wider one.

## Known gaps

- Automatic follow is only exercised for Architecture. The place sequence is
  captured from a click. Follow runs the same code, except that it skips the
  trip back out when the camera is already inside (a unit test covers that rule).
- On phones, 20 of 896 entity and agent pairs still fall back, all of them places.
- Other agents' captions may still be cut off at the frame edge; only the fetching agent's is held.
