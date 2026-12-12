<p align="center">
  <img src="docs/images/banner.svg" alt="BenchFinder: find a good place to sit" width="100%">
</p>

# BenchFinder

Find a good place to sit.

BenchFinder is a mobile app that maps public benches: where they are, what shape they're in, whether they have a backrest, shade, or a view. Seeded from OpenStreetMap, kept alive by people who actually sit on them.

![Expo](https://img.shields.io/badge/Expo-SDK%2057-000020?logo=expo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20PostGIS-3FCF8E?logo=supabase&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre-vector%20tiles-396CB2?logo=maplibre&logoColor=white)

## How it works

<p align="center">
  <img src="docs/images/pipeline.svg" alt="Data flow: OpenStreetMap through osm-import into osm_features, promoted into bf_benches, then served by bench_tile through an edge function to a MapLibre circle layer" width="100%">
</p>

The map is drawn from tiles, not markers. `bench_tile(z, x, y)` builds a vector tile with `ST_AsMVT`, and an edge function serves it at `/tiles/benches/{z}/{x}/{y}.mvt` with a cache header and no auth. The phone never fetches benches as rows for the map, so it stays fast whether it shows one town or the whole planet. Row queries exist only for the detail sheet, the nearby list and the admin dashboard.

OpenStreetMap data stays in its own table. `osm-import` writes OpenStreetMap features as they are into `osm_features`, which clients can't write to. Benches are then promoted into `bf_benches` with `origin = 'osm'` and a `source_osm_id`, so every row knows whether it carries ODbL provenance and an export can leave those rows out.

Unknown is not the same as no. Backrest, armrests, lighting and seat count are nullable, and material can be `unknown`. `mapTags` only fills them in when the OSM tag says so plainly. A bench nobody has inspected is different from a bench without a backrest.

The full reasoning behind each of these calls is in [`BENCHFINDER_ARCHITECTURE.md`](BENCHFINDER_ARCHITECTURE.md).

## Verification instead of a review queue

<p align="center">
  <img src="docs/images/states.svg" alt="Verification states: unconfirmed, community, confirmed and verified in a row with forward arrows, each linked both ways to disputed" width="100%">
</p>

A review queue only moves as fast as the person reviewing it. So a new bench goes on the map straight away as `unconfirmed` (amber), and trust builds from there: confirmations from people standing near it, an in-person check, or two independent reports that it isn't there. Each colour in the picture is the colour the map draws for that state.

The client can't change a state. Transitions happen only inside `SECURITY DEFINER` functions, which check `verification_transition_allowed()` and log every change to `moderation_events`. The same table of allowed moves lives in `packages/domain` for the UI, and the picture is drawn by reading both and refusing to draw if they disagree. Every RLS policy has a pgTAP test for its allow case and its deny case.

The submit RPC isn't built yet. When it is, it will reject a bench more than 150 m from the phone's location fix, within 15 m of an existing bench, past 10 an hour or 30 a day, or from an account less than an hour old.

## Fewer benches as you zoom out

<p align="center">
  <img src="docs/images/zoom.svg" alt="Five panels from zoom 14 to zoom 10 showing the same points thinned to one per grid cell" width="100%">
</p>

At zoom 14 every bench is drawn. Further out, `compute_bench_min_zoom()` keeps one bench per grid cell, about four cells per tile edge, and stores the zoom at which each bench first appears. Each level picks only from the benches the level above kept, so zooming in adds benches and never swaps one for another. The tile query then needs only a `min_zoom <= z` filter next to its bounding-box test, and both are indexed.

The points in the picture are made up, clustered around Halton's towns, with the same count as the real Halton import (2,863). The thinning is the same rule the SQL runs.

## Repo layout

```
apps/
  mobile/            Expo app (expo-router, MapLibre Native, React Query)
packages/
  domain/            Pure domain logic, zero runtime dependencies
  api-contracts/     Zod schemas shared across every trust boundary
  data-access/       Supabase client + repositories
  config/            Shared tsconfig / eslint / prettier
supabase/
  migrations/        Forward-only SQL: schema, RLS, transitions, tiles
  functions/tiles/   Edge function that serves vector tiles
  tests/             pgTAP tests for RLS, transitions and tiles
tools/
  osm-import/        Overpass ingestion for a region's benches
  tile-debug/        Throwaway page for inspecting tile output
docs/images/         README pictures and the script that draws them
```

## Getting started

Prereqs: Node 22+, pnpm, Docker (for local Supabase), Supabase CLI.

```bash
pnpm install
supabase start           # local Postgres + PostGIS + auth
supabase db reset        # apply migrations
pnpm osm:import oakville # seed benches from OpenStreetMap
pnpm dev:mobile          # Expo dev server
```

Other useful commands:

```bash
pnpm test        # unit tests (vitest)
pnpm test:db     # pgTAP tests against real Postgres
pnpm typecheck
pnpm lint
```

Spatial logic is never mocked in tests. If a query touches PostGIS, the test runs against real Postgres. CI runs the unit tests, then starts Supabase, applies every migration from scratch and runs the pgTAP suites.

## Status

Built in phases, each with an exit criterion in the architecture doc. Where things stand:

| Phase           | State                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| 0 Foundation    | CI green. A dev build hasn't been installed on a physical Android phone or the iOS simulator yet.    |
| 1 Data and OSM  | 2,863 Halton benches imported into local Postgres, pgTAP green. No hosted Supabase project yet.      |
| 2 Tile pipeline | Done. Tiles checked through `tools/tile-debug`.                                                      |
| 3 Map screen    | Runs in the simulator. Still needs a run on a mid-range Android phone and an offline Halton basemap. |

Next up: bench detail sheet, auth and profiles, the submission flow, community verification, admin dashboard.

## The pictures

Every image in this README is an SVG drawn by `docs/images/draw.mjs`, which has no dependencies:

```bash
node docs/images/draw.mjs
```

It reads the allowed transitions from the migration, takes the marker colours from the map screen, and runs the min-zoom rule on its own points.

## Data licensing

Bench data derived from OpenStreetMap is © OpenStreetMap contributors and used under the [ODbL](https://www.openstreetmap.org/copyright). Community-contributed data is stored separately and never mixed into ODbL exports.
