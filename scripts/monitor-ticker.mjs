#!/usr/bin/env node
// monitor-ticker — starts each monitor workflow when it is due, then queues
// the next tick. Run by .github/workflows/monitor-ticker.yml; the design and
// the one-time setup are in docs/monitoring-schedule.md.
//
// GitHub starts `schedule:` runs hours late on this repository, but it starts
// `workflow_dispatch` runs at once. So this script dispatches the monitors
// itself, and dispatches its own workflow to carry on. The pause between two
// ticks is the wait timer on the `monitor-ticker` environment, which holds no
// runner while it waits.
//
// Without that timer the ticks would follow each other with no pause. The
// script measures how long its own run waited and, when that is too short,
// exits 1 without queueing another tick.
//
// Exit codes: 0 all good, 1 something failed (the reason is printed).
//
// Env (all set by GitHub Actions except the token, which the workflow passes):
// GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_REF_NAME,
// GITHUB_API_URL.

const MINUTE = 60_000;

/** The ticker's own workflow file, dispatched again at the end of each tick. */
const SELF = 'monitor-ticker.yml';

/** A tick that began sooner than this after it was queued had no wait timer. */
const MIN_WAIT_MS = 2 * MINUTE;

/**
 * How often each monitor should run. A monitor is due slightly early, so a
 * tick that lands a few seconds short of the interval does not skip a turn.
 */
const MONITORS = [
  { workflow: 'uptime.yml', everyMinutes: 5 },
  { workflow: 'contract-monitor.yml', everyMinutes: 10 },
  // Hourly on purpose: each run wakes the database (see readiness.yml).
  { workflow: 'readiness.yml', everyMinutes: 60 },
];
const EARLY_MS = MINUTE;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const apiUrl = process.env.GITHUB_API_URL || 'https://api.github.com';
const token = requireEnv('GITHUB_TOKEN');
const repository = requireEnv('GITHUB_REPOSITORY');
const runId = requireEnv('GITHUB_RUN_ID');
const ref = requireEnv('GITHUB_REF_NAME');

async function github(path, body) {
  const response = await fetch(`${apiUrl}/repos/${repository}/actions/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to ${path}: ${(await response.text()).slice(0, 300)}`);
  }
  return body ? null : response.json();
}

const dispatch = (workflow) => github(`workflows/${workflow}/dispatches`, { ref });

async function startIfDue({ workflow, everyMinutes }) {
  const { workflow_runs: runs } = await github(`workflows/${workflow}/runs?branch=${encodeURIComponent(ref)}&per_page=1`);
  const age = runs.length > 0 ? Date.now() - Date.parse(runs[0].created_at) : Infinity;
  if (age < everyMinutes * MINUTE - EARLY_MS) {
    console.log(`${workflow}: ran ${Math.round(age / MINUTE)} min ago, not due`);
    return;
  }
  await dispatch(workflow);
  console.log(`${workflow}: started`);
}

const problems = [];
async function attempt(label, work) {
  try {
    await work();
  } catch (error) {
    problems.push(label);
    console.log(`::error title=Monitor ticker::${label}: ${String(error.message).replace(/[\r\n]+/g, ' ')}`);
  }
}

// One monitor that cannot be started must not stop the others.
for (const monitor of MONITORS) {
  await attempt(`could not start ${monitor.workflow}`, () => startIfDue(monitor));
}

// Last, so a tick that fails above still leads to another one.
await attempt('could not queue the next tick', async () => {
  const run = await github(`runs/${runId}`);
  const waited = Date.now() - Date.parse(run.run_started_at);
  // `!(>=)` so an unreadable date also stops the chain.
  if (!(waited >= MIN_WAIT_MS)) {
    throw new Error(
      'the "monitor-ticker" environment has no wait timer, so the next tick was not queued. ' +
        'Set it to 5 minutes: docs/monitoring-schedule.md, "One-time setup"',
    );
  }
  await dispatch(SELF);
  console.log('next tick queued');
});

process.exitCode = problems.length > 0 ? 1 : 0;
