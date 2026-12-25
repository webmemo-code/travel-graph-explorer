# Travel Graph Explorer

**Live:** [webmemo-code.github.io/travel-graph-explorer](https://webmemo-code.github.io/travel-graph-explorer/?live=demo)

**Guide:** [How the travel graph works](https://webmemo-code.github.io/travel-graph-explorer/guide/): the ontology, each output (JSON-LD, taxonomies, EntityMap, llms.txt, OKF), discovery, AI-traffic measurement and an article index, built from [guide/](guide/) with every deploy.

**OKF use case:** [Schema.org JSON-LD web publishing](https://github.com/open-knowledge-format/open-knowledge-format/pull/31), our two blogs as a use case in the Open Knowledge Format repo.

![The globe from outside, with live readers and AI agents](docs/screens/globe-outside.jpg)

![Inside the globe: the topic wheel in the spotlight](docs/screens/globe-inside.jpg)

The interactive 3D graph explorer is based on data from 
[travelmemo.com](https://travelmemo.com) and [reisememo.ch](https://reisememo.ch).

Every cylinder is one entity from the ontology both blogs share: a place, a
topic, an organization, a trip or an author.

## Two views

**◍ Globe.** It opens from outside, with Switzerland facing you. Fly inside to
see the places hanging on their shells and the topics standing on a wheel in
the middle.

**⬡ How it works.** The ontology is a small globe, the single source of
truth. Stacked above it are the two WordPress sites, the generated outputs
(JSON-LD, taxonomies, EntityMap, llms.txt, OKF, photos) and the groups that
read them. Click any tile for a plain-language explanation.

![How it works](docs/screens/how-it-works.jpg)

## Reading the globe

**On the skin**

| Encoding | Meaning |
|---|---|
| Dotted land | True geography (Natural Earth); a selected country is outlined |
| Soft grey coastline | A rough outline of continents, large islands and islands with articles, from outside only; it stays when an AI agent's light hides the dotted land |
| Dot | One article at the place it is about (orange Travelmemo, grey Reisememo); brightness and size = relative search tier |
| Two bars on a country | Articles per blog on a log scale: orange Travelmemo, grey Reisememo |

**Inside**

| Encoding | Meaning |
|---|---|
| Cylinder | One entity. Width = articles; height = how often AI agents fetched it in the last 30 days, stretched over the range of its class; no fetches = a flat disc |
| Spotlight | Entities are grey ghosts; colour follows the centre of the screen. Places orange (deep to pale by level), topics violet by family, organizations rose, trips gold, people ivory. The selection, its neighbours and search hits stay lit. At most 8 labels at a time (5 on phones) |
| Pulse | An entity pulses softly in its colour, about once a second, while a reader or an AI agent is on it; with reduced motion it holds full colour instead. From outside, an agent's fetch shows as a soft pulse on the skin above it |
| Place shells | Places by level: continents nearest you, sights nearest the skin. Countries carry their flag; companies hang over their headquarters with their logo |
| Topic wheel | Topics stand on a level wheel in the middle. Direction = family. Distance from the hub = articles on both blogs, on one log scale for all families: few near the hub, many towards the rim. The scale is a faint disc of bands that narrow towards each decade's end, like log paper, labelled 1, 10, 100, 1000 articles. Family names can appear even from the opening view. The two authors sit in the projection hub at its centre: every theme starts with them |
| Gold tubes | Trips, drawn stop by stop in itinerary order |
| Halo / outline | Top 10% or top 25% search performer / orphan with no article yet |

**Select** an entity (click it, search, or follow the guided tour, which opens below the equator looking up at Europe) and its
article dots light up, with rays out to each. A place also opens its **lens**:
the regions, towns and sights inside it with their article counts per blog,
and the photos of its articles. An article draws rays to its entities.
**Reset view** flies back to the start.

**Deeplinks:** `?select=<key>` opens the globe with one place, topic or article
selected, and the address bar follows every selection, so copying it shares
the current view. Keys are `places/saint-tropez` for an entity and
`post:travelmemo:41308` for an article (a system card such as `sys:jsonld` opens in How it works)
([example](https://webmemo-code.github.io/travel-graph-explorer/?select=post:travelmemo:41308)).
An unknown key opens the normal start view.

![The lens on Switzerland](docs/screens/lens.jpg)

## Live

**Live** (the pill at the right of the top bar, globe view, or `?live` in the
URL). Off, it reads ▶ CONNECT LIVE; on, a green LIVE VISITORS, or amber with what
is missing while the feed is degraded (connecting, no feed, one blog only, AI
agents only). The panels around the globe show the page views per blog, the
AI agents by purpose and what each output served; the globe is framed between
them. A page view is a distinct country, city and page title in GA4 Realtime
over the last 30 minutes, not a person. Under the count, the views split into
articles and other pages, such as the homepage, archives or titles the feed could
not match to an article. Now reading lists the article views, one row per place
and article, five at a time, newest first. GA4 gives no arrival time, so
"newest" means first seen by the viewer: a new row joins the top, and the rest
keep their places between polls.

- **Readers** of the last 30 minutes glow at their city, with a flowing line to
  the article they read (GA4 Realtime): solid orange for Travelmemo, dashed
  orange for Reisememo. The Now reading panel names their country in full
  ("Hamburg · Germany"); Swiss readers keep the short code ("Bern · CH").
- **AI agents** are satellites coloured by purpose (training, search, on a
  user's behalf). Each bot is one satellite over its operator's headquarters,
  an approximate location, not where the request came from, and beams to
  every article or entity it fetched. Bots of one operator sit side by side;
  a bot with no known operator waits near the north pole, labelled "location
  unknown". Agents on HTML article pages are not seen,
  because the page cache serves those without PHP, so the panel's note calls
  its list a live sample of entity pages and OKF articles. Served counts
  entity pages and EntityMap files apart; under
  it, a line from `system.json` gives the real 30-day split of AI-crawler
  requests across both blogs (cached pages included, images excluded), hidden
  when the file lacks it. A second line splits the article requests that came
  from AI answers by assistant (`ai_referral_share`), once enough days and
  requests were counted. Each satellite and each row
  in the AI agents panel carries the company's site icon
  (`node scripts/fetch-bot-icons.mjs` refreshes them), its purpose and route
  as one line after the name, and a jade EN or grey DE chip saying which blog
  was fetched. A new fetch for a place or topic triggers a visual cue. A place
  fetch lights its country's border, which fades out along a sine curve over
  two seconds. A topic flashes gold amber, then settles to a faint glow in the
  agent's colour while the agent stays in the feed. Its family's sector on the
  wheel flushes amber towards the rim and cools back with it. Topics also flash
  from inside the globe. Country borders and the dot over a topic's cylinder
  only show from outside.
- **Follow** (in the Now reading header, on by default): the feed is checked
  every 20 seconds, and the camera flies to each newly seen reader or agent so
  their location and destination are both in view (just the destination when
  the arc runs behind the globe), then circles it slowly until the next one.
  New visitors wait their turn, up to four at a time: each shot stays on
  screen for 8 seconds after it lands before the next one flies.
  The globe glows orange after a reader and jade after an AI agent, and keeps
  that light until a different visitor arrives or you click a row of the other
  kind. When one check brings both, the kind that differs from the current
  light goes first, for the camera and the light alike.
  An agent fetching an entity inside the globe is shown from inside: the
  entity and its label in front, the beam rising diagonally to the agent's
  satellite behind. A place is first shown from outside while its border
  flashes, then after a one-second pause the camera dives inside. Where no
  inside shot fits (some places on a phone), the camera stays
  outside and frames the agent over its shoulder, the agent in front and the
  spot above its target behind. When the agent's marker sits below the
  target's horizon, a stand-in
  marker, linked to it by a faint dashed line, takes its place for that shot
  and fades once you drag or zoom out. Dragging, selecting or the tour takes
  over; clicking any row frames its pair the same way.

## Data

The globe and the guide read committed snapshots in `public/`
(`graph.json`, `headings.json`, `system.json`), exported from both blogs every
night by `scripts/scheduled_viz_snapshot.ps1` in
[entity-map](https://github.com/webmemo-code/entity-map) and pushed here when
they change. `pnpm check:snapshot [graph.json] [headings.json]` runs the
guide's validation on a snapshot before it is committed, and rejects one that
loses OKF links or coordinates against the committed copy or against each
blog's last complete snapshot in Git history (planned removals go in
`scripts/snapshot-removals.json`).

`headings.json` holds each article's title and H2 outline and, from the
entity-map export of #149 on, its excerpt, update date and OKF Markdown link.
The article panel shows the excerpt under "In this article", the date as a
badge and the link as "Read in Markdown"; a snapshot without them shows the
panel as before. Its "Delivery trace" lists what the snapshot records about
the article (page, translation, OKF document, tags, photo location); checks
the export does not publish yet read "not checked yet". The Coverage panel
opens with each blog's nightly OKF check from `graph.json`: complete or
incomplete, the confirmed count and the check date. Failed articles and the
last complete date appear only when a check was incomplete.
`?coverage=unlinked` lists entities by their articles without a linked
counterpart on the other blog. Each count opens those articles, also when the
globe shows the other blog; `?select=<entity>&unlinked=en|de|both` shares that
list. `?coverage=changed` lists entities whose articles, status, parents or
translation links changed since each blog's newest complete snapshot that is at
least 30 days old. `pnpm build` works this out from Git history and writes
`dist/changes.json`, so the dev server has no comparison. While the history is
young, `pnpm build:changes --days 4` followed by `pnpm preview` shows one over a
shorter window. Complete snapshots start on 20 December 2026.

`pnpm okf:discovery` walks both OKF bundles for a fixed bilingual question
set (`--set hard`: place aliases and season) and writes a dated result to
`scripts/okf-discovery/results/`, to compare discovery before and after a
producer change.

## On a phone

The panels become a strip and swipeable cards (held sideways: the panels in
the left half, the globe in the right half). The top bar keeps Live, search,
Reset view and Tour as buttons.

<img src="docs/screens/phone.jpg" alt="The globe on a phone" width="300">

## Lifted from the Periodic Cube of AI

Inspired by Walter's [Periodic Cube of AI](https://webmemo.ch/periodic-cube-of-ai)
