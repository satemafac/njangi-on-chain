/**
 * scripts/monitor-ticker.mjs end to end against a local stand-in for the
 * GitHub API. The case that matters most is the missing wait timer: queueing
 * another tick then would start workflow runs in an endless loop.
 */
import { spawn } from 'child_process';
import { readFileSync } from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../../..');
const script = path.join(repoRoot, 'scripts/monitor-ticker.mjs');
const workflow = (name: string) => readFileSync(path.join(repoRoot, '.github/workflows', name), 'utf8');

interface Github {
  /** Minutes since this tick was queued. */
  waited: number;
  /** Minutes since each monitor last ran; missing means it never did. */
  lastRun?: Record<string, number>;
  /** Refuse to start this workflow. */
  refuse?: string;
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

async function tick(options: Github) {
  const started: string[] = [];
  const server = http.createServer((req, res) => {
    const url = req.url ?? '';
    const name = /\/workflows\/([^/]+)\//.exec(url)?.[1] ?? '';
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      if (req.method === 'POST') {
        if (name === options.refuse) {
          res.writeHead(422).end('{"message":"disabled"}');
          return;
        }
        expect(JSON.parse(body)).toEqual({ ref: 'main' });
        started.push(name);
        res.writeHead(204).end();
        return;
      }
      const age = options.lastRun?.[name];
      const answer = url.includes('/workflows/')
        ? { workflow_runs: age === undefined ? [] : [{ created_at: minutesAgo(age) }] }
        : { run_started_at: minutesAgo(options.waited) };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try {
    const child = spawn(process.execPath, [script], {
      env: {
        PATH: process.env.PATH,
        GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        GITHUB_TOKEN: 'stub',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_RUN_ID: '1',
        GITHUB_REF_NAME: 'main',
      } as unknown as NodeJS.ProcessEnv,
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    const code = await new Promise<number | null>((done) => child.on('close', done));
    return { code, output, started };
  } finally {
    server.close();
  }
}

describe('monitor-ticker', () => {
  it('starts only the monitors that are due, then queues the next tick', async () => {
    const result = await tick({
      waited: 5.2,
      lastRun: { 'uptime.yml': 5.5, 'contract-monitor.yml': 5.5, 'readiness.yml': 30 },
    });
    expect(result.started).toEqual(['uptime.yml', 'monitor-ticker.yml']);
    expect(result.code).toBe(0);
  });

  it('starts a monitor that has never run, and one that is overdue', async () => {
    const result = await tick({ waited: 6, lastRun: { 'uptime.yml': 200, 'readiness.yml': 61 } });
    expect(result.started).toEqual(['uptime.yml', 'contract-monitor.yml', 'readiness.yml', 'monitor-ticker.yml']);
  });

  it('never queues another tick when the wait timer is missing', async () => {
    const result = await tick({ waited: 0.3 });
    expect(result.started).not.toContain('monitor-ticker.yml');
    expect(result.code).toBe(1);
    expect(result.output).toContain('has no wait timer');
  });

  it('keeps going, and goes red, when one monitor cannot be started', async () => {
    const result = await tick({ waited: 5, refuse: 'uptime.yml' });
    expect(result.started).toEqual(['contract-monitor.yml', 'readiness.yml', 'monitor-ticker.yml']);
    expect(result.code).toBe(1);
    expect(result.output).toContain('could not start uptime.yml');
  });
});

describe('the workflows around it', () => {
  it('waits on the environment, one chain at a time, with no secret', () => {
    const ticker = workflow('monitor-ticker.yml');
    expect(ticker).toMatch(/environment:\n\s+name: monitor-ticker\n\s+deployment: false/);
    expect(ticker).toMatch(/group: monitor-ticker\n\s+cancel-in-progress: false/);
    expect(ticker).not.toContain('secrets.');
  });

  it.each(['uptime.yml', 'readiness.yml', 'contract-monitor.yml'])('%s can be started by it', (name) => {
    expect(workflow(name)).toContain('workflow_dispatch:');
  });

  it.each(['uptime.yml', 'readiness.yml'])('%s opens an issue when it fails and closes it on recovery', (name) => {
    expect(workflow(name)).toContain('scripts/monitor-issue.sh open "$ISSUE_TITLE"');
    expect(workflow(name)).toContain('scripts/monitor-issue.sh close "$ISSUE_TITLE"');
  });
});
