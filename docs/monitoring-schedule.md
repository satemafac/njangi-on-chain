# When the monitors run

GitHub does not run `schedule:` triggers on time on this repository. In the
week to 2026-12-27 it started:

| Workflow | Cron says | Runs that week | Should have been |
|---|---|---|---|
| `uptime.yml` | every 5 minutes | 31 | 2,016 |
| `contract-monitor.yml` | every 10 minutes | 30 | 1,008 |
| `readiness.yml` | hourly | 29 | 168 |

The gaps were 3 to 8 hours. GitHub documents scheduled runs as best effort.

## The ticker

`workflow_dispatch` runs start at once, so `monitor-ticker.yml` uses those.
Each run:

1. waits 5 minutes (the wait timer on the `monitor-ticker` environment, which
   holds no runner);
2. starts every monitor that is due: uptime every 5 minutes, contracts every
   10, database hourly (`scripts/monitor-ticker.mjs`);
3. queues the next run.

Start-up time adds up to a minute or so to each round. The `schedule:`
triggers stay on as a backup, and an hourly one on the ticker restarts the
chain if it breaks. That restart can itself be hours late.

It needs no secret and no new account.

## One-time setup

The ticker does nothing useful until a repository admin sets the timer:

1. GitHub → Settings → Environments → New environment, named exactly
   `monitor-ticker` (or open it, if a run already created it).
2. Tick **Wait timer**, enter `5`, save the protection rules.
3. Actions → monitor-ticker → Run workflow.

About 5 minutes later the run is green and a new one is waiting. If the timer
is missing, the run goes red, says so, and does not queue another.

To stop the ticker, disable it in the Actions tab.

## Who hears about a failure

GitHub emails a failed run to the person who started it. Nobody starts these,
so each monitor opens an issue assigned to the repository owner instead, one
per outage. Check that GitHub notifies you about assigned issues (Settings →
Notifications). The Slack/Discord webhooks still work when set.

## What this does not cover

- **GitHub being down, or the ticker chain breaking.** Nothing outside GitHub
  notices.
- **Text messages, phone calls, checks every minute.**

An outside monitor on `https://njangionchain.com/api/health` covers both. It
needs an account; see "Uptime monitoring" in `docs/deployment-guide.md`. Set
one up before real funds are live.
