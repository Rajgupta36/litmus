import { readSession, isSessionActive } from '../core/session.js';
import { countEvents, readAllEvents } from '../core/store.js';

export function statusCommand(options: { projectRoot?: string }): void {
  const cwd = options.projectRoot ?? process.cwd();
  const session = readSession(cwd);

  if (!session) {
    console.log('\n  No active ducky session in this directory.');
    console.log('  Run `ducky start` to begin tracking.\n');
    return;
  }

  const active = isSessionActive(cwd);
  const now = new Date();
  const startedAt = new Date(session.startedAt);
  const elapsedSeconds = Math.round((now.getTime() - startedAt.getTime()) / 1000);

  const eventCount = countEvents(cwd);

  console.log(`
╔════════════════════════════════════════════════╗
║           ducky — Session Status               ║
╚════════════════════════════════════════════════╝

  Status      : ${active ? '● Running' : '○ Daemon stopped (stale session)'}
  Session ID  : ${session.sessionId}
  Started at  : ${session.startedAt}
  Elapsed     : ${formatDuration(elapsedSeconds)}
  Daemon PID  : ${session.daemonPid}
  Project dir : ${cwd}

  Events captured : ${eventCount}
`);

  // Show a quick breakdown of recent events
  if (eventCount > 0) {
    const events = readAllEvents(cwd);
    const toolCounts = new Map<string, number>();
    const trackerCounts = new Map<string, number>();

    for (const ev of events) {
      if (ev.tool !== 'unknown') {
        toolCounts.set(ev.tool, (toolCounts.get(ev.tool) ?? 0) + 1);
      }
      trackerCounts.set(ev.tracker, (trackerCounts.get(ev.tracker) ?? 0) + 1);
    }

    if (toolCounts.size > 0) {
      console.log('  Tools observed:');
      for (const [tool, count] of [...toolCounts.entries()].sort((a, b) => b[1] - a[1])) {
        console.log(`    ${tool.padEnd(14)}: ${count} events`);
      }
      console.log('');
    }

    if (trackerCounts.size > 0) {
      console.log('  Events by tracker:');
      for (const [tracker, count] of [...trackerCounts.entries()].sort((a, b) => b[1] - a[1])) {
        console.log(`    ${tracker.padEnd(14)}: ${count}`);
      }
      console.log('');
    }

    // Show last 5 events
    const recent = events.slice(-5);
    console.log('  Recent events:');
    for (const ev of recent) {
      const ts = new Date(ev.ts).toLocaleTimeString();
      console.log(`    [${ts}] ${ev.tracker}/${ev.tool}: ${ev.event}`);
    }
    console.log('');
  }
}

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (minutes < 60) return `${minutes}m ${secs}s`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${hours}h ${mins}m ${secs}s`;
}
