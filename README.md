# Marathon Planner

A personal, mobile-first planner for a first marathon on **14 March 2027**. It keeps two priority runs (a midweek session and a weekend long run) and treats a third easy run as optional. Suggestions are explained and applied only after you confirm them.

The app is a training planner. It does not diagnose, clear you to train, or promise a finishing time.

## Privacy

Age, height, weight, clinician guidance, injury notes and symptoms are entered in the app and stored on the device (IndexedDB, with localStorage as a fallback). They are not in the source tree and are not sent anywhere. The app makes no network calls with your data.

Race date, distance, goal times, a 2–3 run week, and the recent 10K results in the seed plan are editable defaults.

## Setup

Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open the URL Vite prints. The first screen asks you to confirm the race and record clinician guidance before the planner will treat hard sessions as available.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run typecheck` | `vue-tsc` in strict mode |
| `npm test` | Vitest unit tests for planning, rescheduling, fuel, backup and file import |
| `npm run build` | Production build in `dist/` |
| `npm run preview` | Serve the production build |

GitHub Actions runs typecheck, tests and build on pull requests and on pushes to `main`. A push to `main`, or a manual run of the same workflow, also deploys `dist/` to GitHub Pages.

## Pages

The site is intended to be served at:

https://trystan-f.github.io/marathon-planner/

Vite’s `base` is `/marathon-planner/`. Routing uses the URL hash (`/#/calendar`), so refreshes work on GitHub Pages without a server. A copy of `index.html` is also written to `dist/404.html`. The PWA manifest `start_url` and `scope`, and the service worker, use the same subpath.

Pages source is **GitHub Actions** (`.github/workflows/pages.yml`). You can start a fresh deploy from the Actions tab with **Run workflow**. Re-running a failed attempt deletes any earlier `github-pages` artifact from that run before uploading, so the deploy step does not see two artifacts with the same name.

## Architecture

```
src/domain/     Pure planning code, file import, sync mapping and tests. No Vue.
sync-worker/    Cloudflare Worker for Garmin Connect and WHOOP. Tokens stay there.
src/stores/     Pinia store. Loads and saves one AppData document.
src/views/      Screens: setup, today, calendar, session, log, progress, stats, settings.
src/components/ Shell, workout steps, suggestions, mileage chart.
```

- **Dates** are `YYYY-MM-DD` calendar dates. Week arithmetic uses UTC date parts so a race day does not shift across timezones. “Today” is the Europe/London calendar date. Weeks start on Monday.
- **Distances** are metres, **durations** are seconds, **paces** are seconds per kilometre. The marathon pace uses 42.195 km, not 42 km.
- **The seed plan** is 15 weeks from 30 November 2026 through 8 March 2027. The marathon is a single session on Sunday 14 March 2027. It is a conditional baseline: the adaptation engine may hold or shorten, and it never increases a distance on its own.
- **Suggestions** come from `evaluate()` in `src/domain/adapt.ts`. Safety and injury rules outrank scheduling. A red WHOOP recovery, a low HRV week, or a poor night can propose an easier quality or long run today or tomorrow. Nothing is applied until you confirm it. Each suggestion lists the reason, the sessions that would change, the ones that would not, and the projected mileage. Applying one writes a change record. Undo restores future sessions and does not edit logs.
- **Fitness and fatigue** on Stats use Garmin Training Load only (42-day fitness, 7-day fatigue, form = fitness − fatigue). WHOOP strain on a day with no Garmin load is labelled and left out of those averages. The race estimate is a Riegel projection from a recent effort, plus a coarse reading of Garmin VO2 max when a run has one. Neither number is a promised finishing time.
- **Workouts** are ordered steps, including repeat groups. A timed recovery is labelled as an estimated distance. `omitFinalRecovery` means the recovery is between reps only.
- **Fuel** estimates use duration (or an easy-pace estimate), a carbohydrate target and the grams in one gel. Empty or invalid numbers do not produce `NaN` or `Infinity`.
- **Persistence** is schema version 1. Export is JSON for a full backup and CSV for workout summaries. Import validates the document before replacing local data.

## Product rules that matter

- Two-run weeks skip the optional run. Completed logs stay. A skipped optional run is labelled “Not this week”, not as a failure.
- Missed kilometres are not added to another day.
- Pending, unknown, restricted or absent clearance blocks strenuous prescriptions and long-run progression. You can still log what you did.
- Chest pain, fainting, severe breathlessness, sustained palpitations and exertional dizziness stop automatic prescriptions and show UK urgent-help guidance, including 999 when the symptom is an emergency.
- Hard padel, tennis or gym can turn Wednesday easy. A hard Friday is not stacked in front of a Saturday long run. There is no daily check-in. A missing check-in changes nothing, and older check-in rows stored on the device are kept but ignored. Symptoms on a run log still stop prescriptions.
- Travel and ski blocks are cutback weeks. Taper weeks do not catch up.
- Hiking and skiing kilometres are cross-training, not running. Chip time and GPS time are separate fields.
- A fourth run exists only if you turn it on and add it yourself.

## Known limitations

- Workout copy is still plain text. Nothing is sent to a watch. Garmin sync uses Garmin's unofficial Connect sign-in, so Garmin can change or block it. A CSV or FIT file is the fallback.
- The activities CSV does not include splits. Splits come from a FIT file or from the Garmin activity when sync can read them. Garmin often downloads a FIT inside a zip; unzip it first.
- Sync runs on the worker every six hours. The phone also syncs when you open it, pull down on Stats, or tap Sync now. WHOOP can also push a webhook. A run is not written onto the plan until you confirm it.
- File import remains available if sync is down.
- Insights (recovery nudges, fitness/fatigue, race estimate) use the Garmin and WHOOP rows already stored on the phone. No worker redeploy and no new database migration.
- Treadmill mode is on the session screen. It lists each step with km/h and min/km, and can ask the phone to keep the screen awake. It does not need a network. A 1% incline toggle does not change the speed.
- WHOOP workouts that are not runs (padel, tennis, strength) already arrive with the existing sync. A strain of 12 or more is treated like a hard cross-training day. Shoes are stored on the phone: add a pair in Settings, and Garmin runs use the default. No worker redeploy and no D1 migration.
- Long-run fuel (grams, fluid, timing, stomach) is stored on the log. The weekly review, on the plan and on Today each Sunday, compares planned and done running and shows one suggestion for next week. Applying it is still a separate confirmation.
- Fuel, pace and readiness notes are planning reminders, not medical, dietetic or coaching clearance.
- Heart rate is whatever the file, Garmin, WHOOP or you recorded. It is not interpreted as rhythm, safety or a fitness ceiling. Garmin is only worn for runs, so recovery, HRV, resting heart rate, sleep and daily strain come from WHOOP.
- Drag-and-drop moving works with a mouse. On a phone, use the date field on the session.
- The service worker caches the app shell after the first visit. Training data lives in IndexedDB. Synced copies also live in your private worker database, not in this repository.
- English (UK) only. One schema version; older or newer backup files are rejected.
- Holiday dates are never invented. You add travel and ski blocks yourself.
- The live site appears only after a successful Pages deploy from `main`.

## Import files

Set Garmin Connect and WHOOP to kilometres before you export.

1. Garmin CSV: connect.garmin.com → Activities → All Activities → scroll the list → **Export CSV** → Stats → Choose files.
2. One Garmin FIT: open the activity on connect.garmin.com (Safari on iPhone) → gear → **Export Original** → unzip → import the `.fit`.
3. WHOOP: app → More → App Settings → Data Export (Android: More → Data Export). Import `physiological_cycles.csv`, `sleeps.csv` and `workouts.csv` from the email. The link usually arrives within a day and expires after about a week.

## Automatic Garmin and WHOOP sync

The worker is the app in `sync-worker/`. It signs in to Garmin Connect, stores the session in the existing D1 `tokens` table, and creates or updates a running workout when the phone posts to `/garmin/workout` or `/garmin/workouts`. A later send updates the workout already stored on the phone, including its calendar date, instead of creating another one. There is no second worker and no extra KV namespace. Synced rows and OAuth tokens live in one D1 database. The HTTP API never returns tokens or the Garmin password. CORS allows only `https://trystan-f.github.io`. The phone sends `Authorization: Bearer <ACCESS_TOKEN>`.

Garmin Connect has no official activity API here. The worker signs in the way the Connect mobile app does. That can break, ask for a code, or refuse a datacentre address. The last error and the last good sync time show under Settings → Connections. There is no Garmin webhook; the cron and the phone pull instead.

1. WHOOP app: open [developer.whoop.com](https://developer.whoop.com/) and create an app. Redirect URI: `https://<worker-host>/oauth/whoop/callback`. Scopes: `read:recovery`, `read:cycles`, `read:sleep`, `read:workout`, `offline`. Copy the client id, client secret, and the webhook secret.
2. From `sync-worker/`:
   ```bash
   npx wrangler d1 create marathon-sync
   ```
   Put the printed database id in `wrangler.toml` in place of `REPLACE_WITH_D1_DATABASE_ID`.
   ```bash
   npx wrangler d1 execute marathon-sync --remote --file=schema.sql
   npx wrangler secret put ACCESS_TOKEN
   npx wrangler secret put GARMIN_EMAIL
   npx wrangler secret put GARMIN_PASSWORD
   npx wrangler secret put WHOOP_CLIENT_ID
   npx wrangler secret put WHOOP_CLIENT_SECRET
   npx wrangler secret put WHOOP_WEBHOOK_SECRET
   npx wrangler deploy
   ```
   `ACCESS_TOKEN` is a password you invent. `GARMIN_EMAIL` and `GARMIN_PASSWORD` are the Garmin Connect login. They never go in the repo or the phone.
3. WHOOP webhook: in the WHOOP developer dashboard, add `https://<worker-host>/whoop/webhook` as a v2 webhook URL. The six-hour cron still syncs if a webhook is missed.
4. After a worker change, redeploy from `sync-worker/` with `npx wrangler deploy`. In the app, Settings → Connections: paste the worker URL and the same `ACCESS_TOKEN`, then Connect WHOOP. A WHOOP read error includes the HTTP status. HTTP 401 or 403 means reconnect WHOOP there. Any other status is a rejected request, and reconnecting will not fix it. Garmin appears once the worker secrets are set. If Garmin asks for a verification code, type it there. Send to Garmin on a session, and Send this week to Garmin on the plan, use that same worker URL and access token. The first send creates the running workout and schedules it on the session's current date. Sending again, or moving a session that was already sent, updates that workout and its date. If Garmin no longer has the workout, one new one is created. If an update is refused, nothing new is created. Pace stays in min/km. Copy steps and the .FIT download stay on the session if the send cannot complete. This needs a worker redeploy after the send behaviour changes. It does not need a D1 migration. Opening the app, pulling down on Stats, or Sync now fetches Garmin runs since the plan start and WHOOP recovery, sleep and strain. A WHOOP run that overlaps a Garmin run adds strain to that Garmin activity. A WHOOP run with no Garmin match stays, marked WHOOP. A planned day still waits for confirmation and does not change the planned distance.
