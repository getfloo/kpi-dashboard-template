# KPI dashboard template for floo

A KPI dashboard for your team: every metric you track on one page, with targets and trends, kept current by people and by the scripts and agents that push numbers through its API.

![KPI dashboard running on floo, with sample data](docs/screenshot.png)

## What you get

- Sign-in for your team with floo accounts. Admins create and edit metrics; members record values.
- A dashboard of metric cards: latest value, change since the previous value, target status and a sparkline. Each metric has a page with its full chart, history table and a form to record a value.
- Managed Postgres with Drizzle migrations that run once per deploy.
- An agent API: push one value, push many in one call, or read a metric with its history, using your own floo key or an app API key. The OpenAPI document is generated from the same validators the app uses.
- Reuse the metric key and `recordedAt` on retries. The last write for that instant replaces the value and source. A stale retry can overwrite a correction. Omitting `recordedAt` uses the server time.

## Test a late reading on local Postgres

From a clean clone on macOS or Linux, run as a regular user with Node.js 24 and the PostgreSQL 17 server tools on `PATH`.

```sh
npm ci --ignore-scripts --no-audit --no-fund
scripts/test-postgres
```

The [test](tests/history.postgres.test.ts) writes order counts at 09:00 and 09:10, then fills in 09:05. Two retries of the same instant keep one point. Correcting 104 to 105 changes the previous reading. A batch with an unknown metric returns 404 and leaves the saved history intact.

```text
PASS: 3 readings after restart, latest 112, previous 105
```

The script calls the API handlers with a synthetic identity, restarts a disposable local Postgres database, reapplies migrations and reads the rows back. It needs no Floo account or hosted database. It skips the gateway and scheduler.

Ask your agent to extend the check: “Replay the old 09:05 value after the correction. Show which write wins and how you would keep an older source version from replacing a newer one.”

## Deploy with your agent

Paste this into Claude Code, Codex or Cursor:

```text
Deploy the template at https://github.com/getfloo/kpi-dashboard-template on floo for me.
Follow https://getfloo.com/agents.md to create a floo-hosted project, replace its
starter code with this template's files (keep the project's [app] name in
floo.app.toml), push, and give me the live URL.
```

Or do it yourself. Click **Use this template** on GitHub to create your own repo, then:

```sh
git clone https://github.com/<you>/<your-repo>.git
cd <your-repo>
floo deploy --preflight
floo deploy
```

`floo.app.toml` is already in the repo, so there is no `floo init` step. `floo deploy` connects your repository, creates the app and deploys it. If floo has no access to the repository yet, it stops with a link to install the floo GitHub App; finish that and run `floo deploy` again. Every push after that deploys to dev. Invite your team with `floo apps invite teammate@example.com --role member --app kpi-dashboard`.

### Push a value from a script

Mint an app API key with the `api` scope (the raw key is printed once):

```sh
floo apps consumers create nightly-agent
floo apps keys create nightly-agent --consumer nightly-agent --scope api
```

Then send it as `Authorization: Bearer` to the app URL that `floo status` prints:

```sh
curl -X POST "$APP_URL/api/metrics/weekly_signups/points" \
  -H "Authorization: Bearer $FLOO_APP_KEY" \
  -H "Content-Type: application/json" \
  -d '{"value": 412, "recordedAt": "2026-10-30"}'
```

Leave out `recordedAt` to record the current time. Send many values at once with `POST /api/points` and `{"points": [{"metric": "weekly_signups", "value": 412}, ...]}`. The full contract is at `/api/openapi.json` (with the key) and `/api-docs` (signed in).

## Customize

Give your agent prompts like these:

- "Add a weekly agent job that reads our signups from the product database and pushes them to `weekly_signups` every Monday at 09:00 UTC."
- "Group metrics into sections like Growth, Reliability and Support, with a filter at the top of the dashboard."
- "Add a 'warning' status when a metric is within 10% of its target, and show it on the cards."
- "Let admins add a note to any recorded value, shown in the history table and returned by the API."
- "Post to our Slack channel when a metric goes off target."

## Local development

```sh
npm install
floo dev --fixture-user you@example.com --fixture-role admin
floo run --service web -- npm run seed
```

`floo dev` runs the app against your dev database, signed in as the fixture user (the default role is `member`). `npm run seed` adds eight sample metrics with a few weeks of history, and is safe to rerun. It never runs on deploy. `npm test` runs typecheck, lint and tests without a database.

## How it works

| Route | Who | What |
|---|---|---|
| `/` | Signed in | Dashboard of metric cards |
| `/metrics/<key>` | Signed in | Chart, history table, record a value |
| `/metrics/new`, `/metrics/<key>/edit` | Admins | Create or edit a metric |
| `/api-docs` | Signed in | API reference |
| `/api/*` | Members' floo keys, or app API keys with the `api` scope | JSON API |

**Roles.** floo sends each person's app role, `admin` or `member`. Server actions check it: only admins create or edit metrics, anyone signed in records values. An API key holding the `api` scope can create and edit metrics and record values. A member's own floo key on `/api` carries their role, so the same admin rule applies there.

**Data model.** `metrics`: `key` (unique, stable, used in URLs and the API), `name`, `unit`, `target`, `direction` (`higher` or `lower` is better), `owner`. `data_points`: `metric_id`, `value`, `recorded_at` (unique per metric), and the source that recorded it: a user, or the API consumer that holds the key.

**Status and change.** A metric is on target when its latest value is at or above the target (or at or below it when lower is better). Change compares the latest value with the one recorded before it.

**API.**

| Method | Path | Does |
|---|---|---|
| `GET` | `/api/metrics` | Every metric with its latest value, previous value and status |
| `POST` | `/api/metrics` | Create a metric |
| `GET` | `/api/metrics/{key}?limit=100` | A metric with its most recent values, oldest first |
| `PATCH` | `/api/metrics/{key}` | Change a metric's name, unit, target, direction or owner |
| `POST` | `/api/metrics/{key}/points` | Record one value |
| `POST` | `/api/points` | Record up to 1,000 values across metrics, all or nothing |

`AGENTS.md` is the working guide for coding agents: layout, identity rules, schema changes and deploys.

---

Built on [floo](https://getfloo.com): build internal software.
