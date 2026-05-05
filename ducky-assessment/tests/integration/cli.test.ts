/**
 * Integration tests — exercise the actual CLI binary (dist/index.js) via
 * child_process.execSync / spawnSync. These tests require `npm run build`
 * to have been run first.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execSync, spawnSync, SpawnSyncReturns } from 'child_process';

const DUCKY_BIN = path.resolve(__dirname, '../../dist/index.js');
const NODE = process.execPath;

function makeTempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ducky-integration-'));
  // Initialise as a git repo so the git tracker doesn't log warnings
  spawnSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

function runDucky(
  args: string[],
  opts: { cwd?: string; timeout?: number } = {},
): SpawnSyncReturns<string> {
  return spawnSync(NODE, [DUCKY_BIN, ...args], {
    cwd: opts.cwd ?? process.cwd(),
    encoding: 'utf8',
    timeout: opts.timeout ?? 8000,
    env: { ...process.env },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeAll(() => {
  // Verify the binary is compiled before running integration tests
  if (!fs.existsSync(DUCKY_BIN)) {
    throw new Error(
      `dist/index.js not found — run "npm run build" before integration tests.\nExpected: ${DUCKY_BIN}`,
    );
  }
});

describe('ducky --version', () => {
  it('prints the version number', () => {
    const result = runDucky(['--version']);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('ducky --help', () => {
  it('lists all three commands', () => {
    const result = runDucky(['--help']);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('start');
    expect(result.stdout).toContain('stop');
    expect(result.stdout).toContain('status');
  });
});

describe('ducky start', () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(async () => {
    // Always attempt to stop the daemon to avoid leaking processes
    runDucky(['stop', '--dir', projectDir], { timeout: 10000 });
    // Give it a moment to write the report before we wipe the dir
    await sleep(500);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('exits with code 0 and prints session info', () => {
    const result = runDucky(['start', '--dir', projectDir]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Tracking started');
    expect(result.stdout).toContain('Session ID');
    expect(result.stdout).toContain('Daemon PID');
  });

  it('creates .ducky/session.json with correct shape', () => {
    runDucky(['start', '--dir', projectDir]);

    const sessionPath = path.join(projectDir, '.ducky', 'session.json');
    expect(fs.existsSync(sessionPath)).toBe(true);

    const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    expect(session).toHaveProperty('sessionId');
    expect(session).toHaveProperty('startedAt');
    expect(session).toHaveProperty('daemonPid');
    expect(session).toHaveProperty('projectDirectory');
    expect(typeof session.daemonPid).toBe('number');
    expect(session.daemonPid).toBeGreaterThan(0);
  });

  it('creates .ducky/events.jsonl', async () => {
    runDucky(['start', '--dir', projectDir]);
    // Give the daemon a moment to write the daemon_started event
    await sleep(800);

    const eventsPath = path.join(projectDir, '.ducky', 'events.jsonl');
    expect(fs.existsSync(eventsPath)).toBe(true);
  });

  it('daemon process is actually running after start', () => {
    runDucky(['start', '--dir', projectDir]);

    const sessionPath = path.join(projectDir, '.ducky', 'session.json');
    const session = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));

    // process.kill(pid, 0) checks existence without sending a signal
    expect(() => process.kill(session.daemonPid, 0)).not.toThrow();
  });
});

describe('ducky start — duplicate guard', () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(async () => {
    runDucky(['stop', '--dir', projectDir], { timeout: 10000 });
    await sleep(500);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('refuses to start a second session and prints a warning', () => {
    runDucky(['start', '--dir', projectDir]);
    const second = runDucky(['start', '--dir', projectDir]);

    expect(second.status).toBe(0); // exits cleanly, not an error
    expect(second.stdout).toContain('already tracking');
  });

  it('does not overwrite the first session PID on duplicate start', () => {
    runDucky(['start', '--dir', projectDir]);
    const sessionPath = path.join(projectDir, '.ducky', 'session.json');
    const firstPid = JSON.parse(fs.readFileSync(sessionPath, 'utf8')).daemonPid;

    runDucky(['start', '--dir', projectDir]);
    const secondPid = JSON.parse(fs.readFileSync(sessionPath, 'utf8')).daemonPid;

    expect(firstPid).toBe(secondPid);
  });
});

describe('ducky stop', () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(() => {
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('prints a warning and exits 0 when no session is active', () => {
    const result = runDucky(['stop', '--dir', projectDir]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No active ducky session');
  });

  it('generates ducky-report.json after stopping', async () => {
    runDucky(['start', '--dir', projectDir]);
    await sleep(1000); // Let daemon capture at least one event

    const result = runDucky(['stop', '--dir', projectDir], { timeout: 15000 });
    expect(result.status).toBe(0);

    const reportPath = path.join(projectDir, 'ducky-report.json');
    expect(fs.existsSync(reportPath)).toBe(true);
  });

  it('report is valid JSON with required top-level keys', async () => {
    runDucky(['start', '--dir', projectDir]);
    await sleep(1000);
    runDucky(['stop', '--dir', projectDir], { timeout: 15000 });

    const reportPath = path.join(projectDir, 'ducky-report.json');
    const raw = fs.readFileSync(reportPath, 'utf8');
    const report = JSON.parse(raw);

    expect(report).toHaveProperty('metadata');
    expect(report).toHaveProperty('tracking');
    expect(report.metadata).toHaveProperty('sessionId');
    expect(report.metadata).toHaveProperty('startedAt');
    expect(report.metadata).toHaveProperty('stoppedAt');
    expect(report.metadata).toHaveProperty('durationSeconds');
    expect(report.metadata).toHaveProperty('projectDirectory');
    expect(report.metadata).toHaveProperty('duckyVersion');
  });

  it('report tracking section has all 7 subsections', async () => {
    runDucky(['start', '--dir', projectDir]);
    await sleep(1000);
    runDucky(['stop', '--dir', projectDir], { timeout: 15000 });

    const report = JSON.parse(
      fs.readFileSync(path.join(projectDir, 'ducky-report.json'), 'utf8'),
    );

    expect(report.tracking).toHaveProperty('summary');
    expect(report.tracking).toHaveProperty('filesystem');
    expect(report.tracking).toHaveProperty('processes');
    expect(report.tracking).toHaveProperty('git');
    expect(report.tracking).toHaveProperty('shellHistory');
    expect(report.tracking).toHaveProperty('network');
    expect(report.tracking).toHaveProperty('sqlite');
    expect(report.tracking).toHaveProperty('timeline');
  });

  it('clears .ducky/session.json after stop', async () => {
    runDucky(['start', '--dir', projectDir]);
    await sleep(500);
    runDucky(['stop', '--dir', projectDir], { timeout: 15000 });

    const sessionPath = path.join(projectDir, '.ducky', 'session.json');
    expect(fs.existsSync(sessionPath)).toBe(false);
  });

  it('daemon process is gone after stop', async () => {
    runDucky(['start', '--dir', projectDir]);
    const sessionPath = path.join(projectDir, '.ducky', 'session.json');
    const pid = JSON.parse(fs.readFileSync(sessionPath, 'utf8')).daemonPid;

    await sleep(500);
    runDucky(['stop', '--dir', projectDir], { timeout: 15000 });
    await sleep(1000);

    // After stop the daemon should be gone
    let processGone = false;
    try {
      process.kill(pid, 0);
    } catch {
      processGone = true;
    }
    expect(processGone).toBe(true);
  });
});

describe('ducky status', () => {
  let projectDir: string;

  beforeEach(() => {
    projectDir = makeTempProject();
  });

  afterEach(async () => {
    runDucky(['stop', '--dir', projectDir], { timeout: 10000 });
    await sleep(500);
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  it('reports no session when none is active', () => {
    const result = runDucky(['status', '--dir', projectDir]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No active ducky session');
  });

  it('shows session info when running', async () => {
    runDucky(['start', '--dir', projectDir]);
    await sleep(500);

    const result = runDucky(['status', '--dir', projectDir]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Running');
    expect(result.stdout).toContain('Session ID');
    expect(result.stdout).toContain('Daemon PID');
    expect(result.stdout).toContain('Events captured');
  });
});

describe('full session lifecycle', () => {
  it('start → status → stop produces a complete report', async () => {
    const projectDir = makeTempProject();

    try {
      // Start
      const startResult = runDucky(['start', '--dir', projectDir]);
      expect(startResult.status).toBe(0);

      await sleep(1200);

      // Status shows running
      const statusResult = runDucky(['status', '--dir', projectDir]);
      expect(statusResult.stdout).toContain('Running');

      // Stop
      const stopResult = runDucky(['stop', '--dir', projectDir], { timeout: 15000 });
      expect(stopResult.status).toBe(0);
      expect(stopResult.stdout).toContain('Full report saved');

      // Report exists and is valid JSON
      const reportPath = path.join(projectDir, 'ducky-report.json');
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

      expect(report.metadata.durationSeconds).toBeGreaterThanOrEqual(1);
      expect(Array.isArray(report.tracking.timeline)).toBe(true);
      expect(typeof report.tracking.summary.totalEvents).toBe('number');

      // Session file is gone
      expect(fs.existsSync(path.join(projectDir, '.ducky', 'session.json'))).toBe(false);
    } finally {
      fs.rmSync(projectDir, { recursive: true, force: true });
    }
  });
});
