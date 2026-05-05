#!/usr/bin/env node
/**
 * ducky daemon — runs as a detached background process.
 *
 * Invoked by `ducky start` via child_process.spawn with detached: true.
 * Receives configuration via environment variables:
 *   DUCKY_PROJECT_ROOT — absolute path to the monitored project directory
 *
 * Writes events to <project>/.ducky/events.jsonl
 * Writes a daemon.log for debugging.
 */

import fs from 'fs';
import path from 'path';
import { createStore } from './core/store.js';
import { readSession, writeSession } from './core/session.js';
import { snapshotCursorAIDb, snapshotCodexDbs } from './trackers/sqlite.js';
import { startFilesystemTracker, stopFilesystemTracker } from './trackers/filesystem.js';
import { startProcessTracker, stopProcessTracker } from './trackers/process.js';
import { startGitTracker, stopGitTracker } from './trackers/git.js';
import { startShellTracker, stopShellTracker } from './trackers/shell.js';
import { startNetworkTracker, stopNetworkTracker } from './trackers/network.js';

const _projectRoot = process.env.DUCKY_PROJECT_ROOT;

if (!_projectRoot) {
  process.stderr.write('DUCKY_PROJECT_ROOT not set — daemon exiting\n');
  process.exit(1);
}

// Narrowed: process.exit(1) above guarantees this is defined
const projectRoot: string = _projectRoot as string;

const store = createStore(projectRoot);
const logPath = store.daemonLogPath();

function log(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(logPath, line);
  } catch {
    // If we can't write logs, silently continue
  }
}

async function main() {
  log(`Daemon started (PID ${process.pid}), monitoring: ${projectRoot}`);

  // 1. Capture SQLite snapshots at session start
  const cursorStartSnapshot = snapshotCursorAIDb();
  const codexStartSnapshot = snapshotCodexDbs();

  if (cursorStartSnapshot) {
    log(`Cursor DB snapshot: ${cursorStartSnapshot.rowCount} rows`);
  }

  // Persist start snapshots into session data
  const session = readSession(projectRoot);
  if (session && cursorStartSnapshot) {
    session.sqliteStartSnapshot = cursorStartSnapshot;
    writeSession(projectRoot, session);
  }

  // 2. Emit session start event
  store.append({
    ts: new Date().toISOString(),
    tracker: 'filesystem',
    tool: 'unknown',
    event: 'daemon_started',
    data: {
      pid: process.pid,
      projectRoot,
      cursorDbRowsAtStart: cursorStartSnapshot?.rowCount ?? null,
      codexStateRowsAtStart: codexStartSnapshot?.statRows ?? null,
      codexLogRowsAtStart: codexStartSnapshot?.logRows ?? null,
    },
  });

  // 3. Start all trackers
  const fsWatchers = startFilesystemTracker(store);
  log(`Filesystem tracker started (${fsWatchers.length} watcher(s))`);

  const processInterval = startProcessTracker(store, 5000);
  log('Process tracker started (5s interval)');

  const gitWatcher = startGitTracker(projectRoot, store);
  log(`Git tracker ${gitWatcher ? 'started' : 'skipped (no .git dir)'}`);

  const shellInterval = startShellTracker(store, 30_000);
  log('Shell history tracker started (30s interval)');

  const networkInterval = startNetworkTracker(store, 30_000);
  log('Network tracker started (30s interval)');

  // 4. Graceful shutdown on SIGTERM (sent by `ducky stop`)
  process.on('SIGTERM', async () => {
    log('Received SIGTERM — shutting down gracefully');

    // Final SQLite snapshot
    const cursorStopSnapshot = snapshotCursorAIDb();
    const codexStopSnapshot = snapshotCodexDbs();

    store.append({
      ts: new Date().toISOString(),
      tracker: 'filesystem',
      tool: 'unknown',
      event: 'daemon_stopping',
      data: {
        pid: process.pid,
        cursorDbRowsAtStop: cursorStopSnapshot?.rowCount ?? null,
        cursorLatestEventTs: cursorStopSnapshot?.latestEventTs ?? null,
        codexStateRowsAtStop: codexStopSnapshot?.statRows ?? null,
      },
    });

    // Stop all trackers
    await stopFilesystemTracker(fsWatchers);
    stopProcessTracker(processInterval);
    await stopGitTracker(gitWatcher);
    stopShellTracker(shellInterval);
    stopNetworkTracker(networkInterval);

    log('All trackers stopped — daemon exiting');
    process.exit(0);
  });

  // Keep-alive: daemon must not exit on its own
  process.on('uncaughtException', (err) => {
    log(`Uncaught exception: ${err.message}\n${err.stack ?? ''}`);
    // Continue running — one tracker error must not kill the daemon
  });

  process.on('unhandledRejection', (reason) => {
    log(`Unhandled rejection: ${String(reason)}`);
  });

  log('All trackers running — daemon is alive');
}

main().catch((err: Error) => {
  log(`Fatal daemon error: ${err.message}`);
  process.exit(1);
});
