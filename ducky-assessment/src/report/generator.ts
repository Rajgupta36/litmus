import fs from 'fs';
import { readAllEvents } from '../core/store.js';
import { reportFilePath } from '../core/paths.js';
import { snapshotCursorAIDb } from '../trackers/sqlite.js';
import type {
  DuckyEvent,
  DuckyReport,
  SessionData,
  AITool,
  FilesystemTrackerReport,
  ProcessTrackerReport,
  GitTrackerReport,
  ShellTrackerReport,
  NetworkTrackerReport,
  SqliteTrackerReport,
  ReportSummary,
} from './types.js';

const DUCKY_VERSION = '1.0.0';

// ─── Filesystem ──────────────────────────────────────────────────────────────

function buildFilesystemReport(events: DuckyEvent[]): FilesystemTrackerReport {
  const fsEvents = events.filter((e) => e.tracker === 'filesystem' && e.event !== 'daemon_started' && e.event !== 'daemon_stopping');
  const byTool: Record<string, number> = {};

  const mapped = fsEvents.map((e) => {
    const tool = e.tool as AITool;
    byTool[tool] = (byTool[tool] ?? 0) + 1;
    return {
      ts: e.ts,
      tool,
      path: String(e.data.path ?? e.data.relativePath ?? ''),
      event: e.event,
      category: String(e.data.category ?? 'file'),
    };
  });

  return {
    totalFileEvents: mapped.length,
    byTool,
    events: mapped,
  };
}

// ─── Process ─────────────────────────────────────────────────────────────────

function buildProcessReport(events: DuckyEvent[]): ProcessTrackerReport {
  const processEvents = events.filter((e) => e.tracker === 'process');
  const runtimeSeconds: Record<string, number> = {};
  const detectedToolsSet = new Set<AITool>();

  const mapped = processEvents.map((e) => {
    const tool = e.tool as AITool;
    detectedToolsSet.add(tool);

    if (e.event === 'process_stopped') {
      const runtime = Number(e.data.runtimeSeconds ?? 0);
      runtimeSeconds[tool] = (runtimeSeconds[tool] ?? 0) + runtime;
    }

    return {
      ts: e.ts,
      tool,
      event: e.event as 'started' | 'stopped',
      pid: Number(e.data.pid ?? 0),
      processName: String(e.data.processName ?? ''),
    };
  });

  const totalObservationSeconds = Object.values(runtimeSeconds).reduce((a, b) => a + b, 0);

  return {
    detectedTools: [...detectedToolsSet],
    runtimeSeconds,
    processEvents: mapped,
    totalObservationSeconds,
  };
}

// ─── Git ─────────────────────────────────────────────────────────────────────

function buildGitReport(events: DuckyEvent[]): GitTrackerReport {
  const gitEvents = events.filter((e) => e.tracker === 'git' && e.event === 'commit_detected');

  let aiCoAuthoredCommits = 0;
  let aiKeywordCommits = 0;

  const commits = gitEvents.map((e) => {
    const hasAISignature = Boolean(e.data.hasAISignature);
    const coAuthors = (e.data.coAuthors as string[]) ?? [];

    if (hasAISignature) aiKeywordCommits++;
    if (coAuthors.length > 0) aiCoAuthoredCommits++;

    return {
      ts: e.ts,
      message: String(e.data.firstLine ?? ''),
      hasAISignature,
      coAuthors,
    };
  });

  return {
    commitsAdded: gitEvents.length,
    aiCoAuthoredCommits,
    aiKeywordCommits,
    commits,
  };
}

// ─── Shell ───────────────────────────────────────────────────────────────────

function buildShellReport(events: DuckyEvent[]): ShellTrackerReport {
  const shellEvents = events.filter((e) => e.tracker === 'shell');
  const commandCounts: Record<string, number> = {};

  const commands = shellEvents.map((e) => {
    const tool = e.tool as AITool;
    const raw = String(e.data.raw ?? '');

    // Extract the binary name (first word) for counting
    const bin = raw.split(/\s+/)[0] ?? raw;
    commandCounts[bin] = (commandCounts[bin] ?? 0) + 1;

    return { ts: e.ts, raw, tool };
  });

  return {
    totalAICommandsObserved: commands.length,
    commandCounts,
    commands,
  };
}

// ─── Network ─────────────────────────────────────────────────────────────────

function buildNetworkReport(events: DuckyEvent[]): NetworkTrackerReport {
  const netEvents = events.filter((e) => e.tracker === 'network');
  const toolsWithActivity = new Set<AITool>();

  const observations = netEvents.map((e) => {
    const tool = e.tool as AITool;
    toolsWithActivity.add(tool);
    return {
      ts: e.ts,
      tool,
      processName: String(e.data.processName ?? ''),
      connectionCount: Number(e.data.connectionCount ?? 0),
    };
  });

  return {
    observationCount: observations.length,
    toolsWithNetworkActivity: [...toolsWithActivity],
    observations,
  };
}

// ─── SQLite ──────────────────────────────────────────────────────────────────

function buildSqliteReport(
  events: DuckyEvent[],
  session: SessionData,
): SqliteTrackerReport {
  const startSnapshot = session.sqliteStartSnapshot;

  // Get stop snapshot from daemon_stopping event
  const stopEvent = events.find((e) => e.event === 'daemon_stopping');
  const stopRowCount = stopEvent ? Number(stopEvent.data.cursorDbRowsAtStop ?? 0) : 0;
  const stopLatestEventTs = stopEvent
    ? (stopEvent.data.cursorLatestEventTs as string | undefined)
    : undefined;

  if (!startSnapshot && !stopEvent) {
    return {
      available: false,
      startRowCount: 0,
      stopRowCount: 0,
      netNewRows: 0,
    };
  }

  const startRowCount = startSnapshot?.rowCount ?? 0;
  const netNewRows = Math.max(0, stopRowCount - startRowCount);

  return {
    available: true,
    startRowCount,
    stopRowCount,
    netNewRows,
    startLatestEventTs: startSnapshot?.latestEventTs,
    stopLatestEventTs,
  };
}

// ─── Summary ─────────────────────────────────────────────────────────────────

function buildSummary(
  events: DuckyEvent[],
  durationSeconds: number,
  processReport: ProcessTrackerReport,
  fsReport: FilesystemTrackerReport,
  gitReport: GitTrackerReport,
  shellReport: ShellTrackerReport,
  sqliteReport: SqliteTrackerReport,
): ReportSummary {
  const allToolsSet = new Set<AITool>();

  // Collect all tools seen across all trackers
  for (const tool of processReport.detectedTools) allToolsSet.add(tool);
  for (const tool of Object.keys(fsReport.byTool) as AITool[]) {
    if (tool !== 'unknown') allToolsSet.add(tool);
  }

  // Estimate AI interactions:
  // - Each filesystem change to an AI artifact = 1 interaction
  // - Each unique process start = 1 interaction
  // - Each shell AI command = 1 interaction
  // - Net new SQLite rows / 5 (heuristic: ~5 DB rows per code generation)
  const processStarts = processReport.processEvents.filter((e) => e.event === 'started').length;
  const sqliteInteractions = Math.floor(sqliteReport.netNewRows / 5);
  const estimatedAIInteractions =
    fsReport.totalFileEvents + processStarts + shellReport.totalAICommandsObserved + sqliteInteractions;

  // Build top tools by interaction count
  const toolInteractionMap = new Map<AITool, number>();

  for (const [tool, count] of Object.entries(fsReport.byTool)) {
    if (tool !== 'unknown') {
      toolInteractionMap.set(tool as AITool, (toolInteractionMap.get(tool as AITool) ?? 0) + count);
    }
  }
  for (const ev of processReport.processEvents) {
    if (ev.event === 'started' && ev.tool !== 'unknown') {
      toolInteractionMap.set(ev.tool, (toolInteractionMap.get(ev.tool) ?? 0) + 1);
    }
  }
  for (const cmd of shellReport.commands) {
    if (cmd.tool !== 'unknown') {
      toolInteractionMap.set(cmd.tool, (toolInteractionMap.get(cmd.tool) ?? 0) + 1);
    }
  }

  const topTools = [...toolInteractionMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([tool, interactionCount]) => ({ tool, interactionCount }));

  const aiToolsDetected = [...allToolsSet].filter((t) => t !== 'unknown');

  const hours = durationSeconds / 3600;
  const sessionIntensityEventsPerHour =
    hours > 0 ? Math.round(estimatedAIInteractions / hours) : 0;

  return {
    totalEvents: events.length,
    aiToolsDetected,
    estimatedAIInteractions,
    topTools,
    sessionIntensityEventsPerHour,
  };
}

// ─── Timeline ────────────────────────────────────────────────────────────────

function buildTimeline(events: DuckyEvent[]): DuckyReport['tracking']['timeline'] {
  return events
    .filter((e) => e.event !== 'daemon_started')
    .map((e) => ({
      ts: e.ts,
      tracker: e.tracker,
      tool: e.tool,
      detail: buildTimelineDetail(e),
    }));
}

function buildTimelineDetail(e: DuckyEvent): string {
  switch (e.event) {
    case 'file_added':
      return `New file: ${e.data.relativePath ?? e.data.path}`;
    case 'file_changed':
      return `Changed: ${e.data.relativePath ?? e.data.path}`;
    case 'file_removed':
      return `Removed: ${e.data.relativePath ?? e.data.path}`;
    case 'process_started':
      return `Process started: ${e.data.processName} (PID ${e.data.pid})`;
    case 'process_stopped':
      return `Process stopped: ${e.data.processName} after ${e.data.runtimeSeconds}s`;
    case 'commit_detected':
      return `Git commit: "${e.data.firstLine}"${e.data.hasAISignature ? ' [AI-signed]' : ''}`;
    case 'ai_command_observed':
      return `Shell: ${e.data.raw}`;
    case 'network_activity_observed':
      return `Network: ${e.data.processName} — ${e.data.connectionCount} connection(s)`;
    case 'daemon_stopping':
      return `Daemon stopped (Cursor DB rows at stop: ${e.data.cursorDbRowsAtStop ?? 'N/A'})`;
    default:
      return e.event;
  }
}

// ─── Main export ─────────────────────────────────────────────────────────────

export async function generateReport(
  cwd: string,
  session: SessionData,
  stoppedAt: string,
): Promise<DuckyReport> {
  const events = readAllEvents(cwd);
  const durationSeconds = Math.round(
    (new Date(stoppedAt).getTime() - new Date(session.startedAt).getTime()) / 1000,
  );

  const fsReport = buildFilesystemReport(events);
  const processReport = buildProcessReport(events);
  const gitReport = buildGitReport(events);
  const shellReport = buildShellReport(events);
  const networkReport = buildNetworkReport(events);
  const sqliteReport = buildSqliteReport(events, session);
  const summary = buildSummary(events, durationSeconds, processReport, fsReport, gitReport, shellReport, sqliteReport);
  const timeline = buildTimeline(events);

  const report: DuckyReport = {
    metadata: {
      sessionId: session.sessionId,
      startedAt: session.startedAt,
      stoppedAt,
      durationSeconds,
      projectDirectory: cwd,
      duckyVersion: DUCKY_VERSION,
    },
    tracking: {
      summary,
      filesystem: fsReport,
      processes: processReport,
      git: gitReport,
      shellHistory: shellReport,
      network: networkReport,
      sqlite: sqliteReport,
      timeline,
    },
  };

  // Write report to project root
  const outPath = reportFilePath(cwd);
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

  return report;
}
