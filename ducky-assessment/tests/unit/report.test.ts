import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { generateReport } from '../../src/report/generator.js';
import { appendEvent, ensureDuckyDir } from '../../src/core/store.js';
import { reportFilePath } from '../../src/core/paths.js';
import type { SessionData, DuckyEvent, DuckyReport } from '../../src/report/types.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ducky-report-test-'));
}

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  return {
    sessionId: 'report-test-session',
    startedAt: new Date(Date.now() - 60_000).toISOString(),
    projectDirectory: '/tmp/test-project',
    daemonPid: process.pid,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<DuckyEvent> = {}): DuckyEvent {
  return {
    ts: new Date().toISOString(),
    tracker: 'filesystem',
    tool: 'cursor',
    event: 'file_changed',
    data: {},
    ...overrides,
  };
}

describe('generateReport', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('generates a valid JSON report file at project root', async () => {
    const session = makeSession({ projectDirectory: tmpDir });
    const stoppedAt = new Date().toISOString();

    await generateReport(tmpDir, session, stoppedAt);

    const reportPath = reportFilePath(tmpDir);
    expect(fs.existsSync(reportPath)).toBe(true);

    const raw = fs.readFileSync(reportPath, 'utf8');
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  it('report metadata contains correct session fields', async () => {
    const session = makeSession({ projectDirectory: tmpDir, sessionId: 'meta-test' });
    const stoppedAt = new Date().toISOString();

    const report = await generateReport(tmpDir, session, stoppedAt);

    expect(report.metadata.sessionId).toBe('meta-test');
    expect(report.metadata.projectDirectory).toBe(tmpDir);
    expect(report.metadata.startedAt).toBe(session.startedAt);
    expect(report.metadata.stoppedAt).toBe(stoppedAt);
    expect(report.metadata.durationSeconds).toBeGreaterThanOrEqual(0);
    expect(report.metadata.duckyVersion).toBe('1.0.0');
  });

  it('report has all required tracking sections', async () => {
    const session = makeSession({ projectDirectory: tmpDir });
    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking).toHaveProperty('summary');
    expect(report.tracking).toHaveProperty('filesystem');
    expect(report.tracking).toHaveProperty('processes');
    expect(report.tracking).toHaveProperty('git');
    expect(report.tracking).toHaveProperty('shellHistory');
    expect(report.tracking).toHaveProperty('network');
    expect(report.tracking).toHaveProperty('sqlite');
    expect(report.tracking).toHaveProperty('timeline');
  });

  it('aggregates filesystem events correctly', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({ tracker: 'filesystem', tool: 'cursor', event: 'file_added' }));
    appendEvent(tmpDir, makeEvent({ tracker: 'filesystem', tool: 'cursor', event: 'file_changed' }));
    appendEvent(tmpDir, makeEvent({ tracker: 'filesystem', tool: 'claude', event: 'file_added' }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.filesystem.totalFileEvents).toBe(3);
    expect(report.tracking.filesystem.byTool['cursor']).toBe(2);
    expect(report.tracking.filesystem.byTool['claude']).toBe(1);
  });

  it('aggregates process events and computes runtime', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({
      tracker: 'process',
      tool: 'cursor',
      event: 'process_started',
      data: { pid: 1234, processName: 'Cursor' },
    }));
    appendEvent(tmpDir, makeEvent({
      tracker: 'process',
      tool: 'cursor',
      event: 'process_stopped',
      data: { pid: 1234, processName: 'Cursor', runtimeSeconds: 120 },
    }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.processes.runtimeSeconds['cursor']).toBe(120);
    expect(report.tracking.processes.totalObservationSeconds).toBe(120);
    expect(report.tracking.processes.detectedTools).toContain('cursor');
  });

  it('detects AI-signed git commits', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({
      tracker: 'git',
      tool: 'cursor',
      event: 'commit_detected',
      data: {
        firstLine: 'feat: add dark mode',
        hasAISignature: true,
        coAuthors: ['GitHub Copilot <copilot@github.com>'],
        messageLength: 80,
      },
    }));
    appendEvent(tmpDir, makeEvent({
      tracker: 'git',
      tool: 'unknown',
      event: 'commit_detected',
      data: {
        firstLine: 'fix: typo',
        hasAISignature: false,
        coAuthors: [],
        messageLength: 10,
      },
    }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.git.commitsAdded).toBe(2);
    expect(report.tracking.git.aiCoAuthoredCommits).toBe(1);
    expect(report.tracking.git.aiKeywordCommits).toBe(1);
  });

  it('counts shell AI commands', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({
      tracker: 'shell',
      tool: 'claude',
      event: 'ai_command_observed',
      data: { raw: 'claude --help', historyFile: '/home/.zsh_history' },
    }));
    appendEvent(tmpDir, makeEvent({
      tracker: 'shell',
      tool: 'cursor',
      event: 'ai_command_observed',
      data: { raw: 'cursor .', historyFile: '/home/.zsh_history' },
    }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.shellHistory.totalAICommandsObserved).toBe(2);
    expect(Object.keys(report.tracking.shellHistory.commandCounts)).toContain('claude');
    expect(Object.keys(report.tracking.shellHistory.commandCounts)).toContain('cursor');
  });

  it('summary lists detected tools from all trackers', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({ tracker: 'filesystem', tool: 'cursor', event: 'file_changed', data: {} }));
    appendEvent(tmpDir, makeEvent({ tracker: 'process', tool: 'claude', event: 'process_started', data: { pid: 5678, processName: 'claude' } }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.summary.aiToolsDetected).toContain('cursor');
    expect(report.tracking.summary.aiToolsDetected).toContain('claude');
  });

  it('timeline excludes daemon_started events', async () => {
    const session = makeSession({ projectDirectory: tmpDir });

    appendEvent(tmpDir, makeEvent({ tracker: 'filesystem', tool: 'unknown', event: 'daemon_started', data: {} }));
    appendEvent(tmpDir, makeEvent({ tracker: 'git', tool: 'cursor', event: 'commit_detected', data: { firstLine: 'test', hasAISignature: false, coAuthors: [] } }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());
    const timelineEvents = report.tracking.timeline.map((e) => e.detail);

    expect(timelineEvents.some((d) => d.includes('daemon_started'))).toBe(false);
    expect(timelineEvents.some((d) => d.includes('Git commit'))).toBe(true);
  });

  it('sqlite section reports unavailable when no session snapshot exists', async () => {
    const session = makeSession({ projectDirectory: tmpDir });
    // No sqliteStartSnapshot on session object

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.sqlite.available).toBe(false);
    expect(report.tracking.sqlite.netNewRows).toBe(0);
  });

  it('sqlite section computes net new rows from start vs stop snapshots', async () => {
    const session = makeSession({
      projectDirectory: tmpDir,
      sqliteStartSnapshot: {
        capturedAt: new Date().toISOString(),
        rowCount: 100,
      },
    });

    // Simulate daemon_stopping event with stop row count
    appendEvent(tmpDir, makeEvent({
      tracker: 'filesystem',
      tool: 'unknown',
      event: 'daemon_stopping',
      data: { cursorDbRowsAtStop: 250, cursorLatestEventTs: null },
    }));

    const report = await generateReport(tmpDir, session, new Date().toISOString());

    expect(report.tracking.sqlite.available).toBe(true);
    expect(report.tracking.sqlite.startRowCount).toBe(100);
    expect(report.tracking.sqlite.stopRowCount).toBe(250);
    expect(report.tracking.sqlite.netNewRows).toBe(150);
  });

  it('durationSeconds is calculated correctly', async () => {
    const startedAt = new Date(Date.now() - 3_600_000).toISOString(); // 1 hour ago
    const stoppedAt = new Date().toISOString();
    const session = makeSession({ projectDirectory: tmpDir, startedAt });

    const report = await generateReport(tmpDir, session, stoppedAt);

    expect(report.metadata.durationSeconds).toBeGreaterThanOrEqual(3590);
    expect(report.metadata.durationSeconds).toBeLessThanOrEqual(3610);
  });
});
