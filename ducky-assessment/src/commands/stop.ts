import { readSession, clearSession, isSessionActive } from '../core/session.js';
import { generateReport } from '../report/generator.js';
import { reportFilePath } from '../core/paths.js';

export async function stopCommand(options: { projectRoot?: string }): Promise<void> {
  const cwd = options.projectRoot ?? process.cwd();
  const session = readSession(cwd);

  if (!session) {
    console.log('\n⚠️  No active ducky session found in this directory.');
    console.log('   Run `ducky start` to begin tracking.\n');
    process.exit(0);
  }

  if (!isSessionActive(cwd)) {
    console.log('\n⚠️  Session file found but daemon is no longer running.');
    console.log('   Generating report from captured events...\n');
  } else {
    console.log(`\n  Stopping daemon (PID ${session.daemonPid})...`);

    // Send SIGTERM to the daemon for graceful shutdown
    try {
      process.kill(session.daemonPid, 'SIGTERM');
    } catch (err) {
      const e = err as NodeJS.ErrnoException;
      if (e.code !== 'ESRCH') {
        console.error(`  Warning: could not signal daemon: ${e.message}`);
      }
    }

    // Wait for daemon to finish writing final events (up to 3 seconds)
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  // Generate the report
  const stoppedAt = new Date().toISOString();
  const startedAt = session.startedAt;
  const durationSeconds = Math.round(
    (new Date(stoppedAt).getTime() - new Date(startedAt).getTime()) / 1000,
  );

  console.log('  Generating report...\n');

  let report;
  try {
    report = await generateReport(cwd, session, stoppedAt);
  } catch (err) {
    console.error(`  ✗ Report generation failed: ${(err as Error).message}`);
    clearSession(cwd);
    process.exit(1);
  }

  clearSession(cwd);

  const reportPath = reportFilePath(cwd);

  // Print terminal summary
  const { summary } = report.tracking;
  const durationStr = formatDuration(durationSeconds);

  console.log(`╔════════════════════════════════════════════════╗`);
  console.log(`║           ducky — Session Report               ║`);
  console.log(`╚════════════════════════════════════════════════╝`);
  console.log(``);
  console.log(`  Session ID    : ${session.sessionId}`);
  console.log(`  Started       : ${startedAt}`);
  console.log(`  Stopped       : ${stoppedAt}`);
  console.log(`  Duration      : ${durationStr}`);
  console.log(`  Project       : ${cwd}`);
  console.log(``);
  console.log(`  ─── AI Signal Summary ───────────────────────`);
  console.log(``);
  console.log(`  Tools detected      : ${summary.aiToolsDetected.join(', ') || 'none'}`);
  console.log(`  Estimated AI events : ${summary.estimatedAIInteractions}`);
  console.log(`  Total raw events    : ${summary.totalEvents}`);
  console.log(`  Session intensity   : ${summary.sessionIntensityEventsPerHour.toFixed(1)} events/hour`);
  console.log(``);

  if (summary.topTools.length > 0) {
    console.log(`  ─── Tool Breakdown ──────────────────────────`);
    console.log(``);
    for (const { tool, interactionCount } of summary.topTools) {
      console.log(`  ${tool.padEnd(16)}: ${interactionCount} interactions`);
    }
    console.log(``);
  }

  if (report.tracking.git.commitsAdded > 0) {
    console.log(`  ─── Git Activity ────────────────────────────`);
    console.log(``);
    console.log(`  Commits added       : ${report.tracking.git.commitsAdded}`);
    console.log(`  AI co-authored      : ${report.tracking.git.aiCoAuthoredCommits}`);
    console.log(``);
  }

  if (report.tracking.sqlite.available && report.tracking.sqlite.netNewRows > 0) {
    console.log(`  ─── Cursor AI DB ────────────────────────────`);
    console.log(``);
    console.log(`  Net new DB rows     : ${report.tracking.sqlite.netNewRows}`);
    console.log(``);
  }

  console.log(`  ─── Report ──────────────────────────────────`);
  console.log(``);
  console.log(`  ✓ Full report saved to: ${reportPath}`);
  console.log(``);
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
