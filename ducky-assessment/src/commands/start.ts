import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { v4 as uuidv4 } from 'uuid';
import { readSession, writeSession, isSessionActive } from '../core/session.js';
import { ensureDuckyDir } from '../core/store.js';
import { duckyDir, eventsFilePath } from '../core/paths.js';

export async function startCommand(options: { projectRoot?: string }): Promise<void> {
  const cwd = options.projectRoot ?? process.cwd();

  // Guard: prevent duplicate sessions
  if (isSessionActive(cwd)) {
    const session = readSession(cwd);
    console.log(`\n⚠️  ducky is already tracking this project.`);
    console.log(`   Session ID : ${session?.sessionId}`);
    console.log(`   Started at : ${session?.startedAt}`);
    console.log(`   Daemon PID : ${session?.daemonPid}`);
    console.log(`\n   Run \`ducky stop\` to end the session.\n`);
    process.exit(0);
  }

  // Ensure .ducky/ directory exists
  ensureDuckyDir(cwd);

  const sessionId = uuidv4();
  const startedAt = new Date().toISOString();

  // Resolve the daemon script path (dist/daemon.js relative to this file)
  const daemonPath = path.join(__dirname, '..', 'daemon.js');

  if (!fs.existsSync(daemonPath)) {
    console.error(`\n✗ Cannot find daemon at: ${daemonPath}`);
    console.error('  Run `npm run build` first.\n');
    process.exit(1);
  }

  // Spawn detached daemon process
  const daemonProcess = spawn(process.execPath, [daemonPath], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      DUCKY_PROJECT_ROOT: cwd,
    },
  });

  daemonProcess.unref(); // Allow parent (ducky start) to exit immediately

  const daemonPid = daemonProcess.pid;
  if (!daemonPid) {
    console.error('\n✗ Failed to spawn background daemon.\n');
    process.exit(1);
  }

  // Persist session data
  writeSession(cwd, {
    sessionId,
    startedAt,
    projectDirectory: cwd,
    daemonPid,
  });

  // Small delay to let daemon write its first log line
  await new Promise((resolve) => setTimeout(resolve, 300));

  const duckyDirPath = duckyDir(cwd);
  const eventsPath = eventsFilePath(cwd);

  console.log(`
╔════════════════════════════════════════════════╗
║           ducky — AI Usage Tracker             ║
╚════════════════════════════════════════════════╝

  ✓ Tracking started

  Session ID  : ${sessionId}
  Started at  : ${startedAt}
  Project dir : ${cwd}
  Daemon PID  : ${daemonPid}

  Data stored in : ${duckyDirPath}/
  Events log     : ${eventsPath}

  Tracking signals:
    • Filesystem — AI tool data dirs (Cursor, Claude, Codex, Copilot)
    • Processes  — AI tool process start/stop events
    • Git        — Commits with AI co-authorship signatures
    • Shell      — AI-related commands in shell history
    • Network    — Active connections from AI processes
    • SQLite     — Cursor AI code-tracking database diff

  Run \`ducky stop\` to end the session and generate a report.
  Run \`ducky status\` to check session statistics.
`);
}
