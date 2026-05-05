export type TrackerName = 'filesystem' | 'process' | 'git' | 'shell' | 'network' | 'sqlite';

export type AITool =
  | 'cursor'
  | 'claude'
  | 'codex'
  | 'copilot'
  | 'windsurf'
  | 'codeium'
  | 'aider'
  | 'continue'
  | 'ollama'
  | 'chatgpt'
  | 'unknown';

export interface DuckyEvent {
  ts: string;
  tracker: TrackerName;
  tool: AITool;
  event: string;
  data: Record<string, unknown>;
}

export interface SessionData {
  sessionId: string;
  startedAt: string;
  projectDirectory: string;
  daemonPid: number;
  sqliteStartSnapshot?: SqliteSnapshot;
}

export interface SqliteSnapshot {
  capturedAt: string;
  rowCount: number;
  latestEventTs?: string;
}

export interface FilesystemTrackerReport {
  totalFileEvents: number;
  byTool: Record<string, number>;
  events: Array<{
    ts: string;
    tool: AITool;
    path: string;
    event: string;
    category: string;
  }>;
}

export interface ProcessTrackerReport {
  detectedTools: AITool[];
  runtimeSeconds: Record<string, number>;
  processEvents: Array<{
    ts: string;
    tool: AITool;
    event: 'started' | 'stopped';
    pid: number;
    processName: string;
  }>;
  totalObservationSeconds: number;
}

export interface GitTrackerReport {
  commitsAdded: number;
  aiCoAuthoredCommits: number;
  aiKeywordCommits: number;
  commits: Array<{
    ts: string;
    message: string;
    hasAISignature: boolean;
    coAuthors: string[];
  }>;
}

export interface ShellTrackerReport {
  totalAICommandsObserved: number;
  commandCounts: Record<string, number>;
  commands: Array<{
    ts: string;
    raw: string;
    tool: AITool;
  }>;
}

export interface NetworkTrackerReport {
  observationCount: number;
  toolsWithNetworkActivity: AITool[];
  observations: Array<{
    ts: string;
    tool: AITool;
    processName: string;
    connectionCount: number;
  }>;
}

export interface SqliteTrackerReport {
  available: boolean;
  startRowCount: number;
  stopRowCount: number;
  netNewRows: number;
  startLatestEventTs?: string;
  stopLatestEventTs?: string;
}

export interface ReportSummary {
  totalEvents: number;
  aiToolsDetected: AITool[];
  estimatedAIInteractions: number;
  topTools: Array<{ tool: AITool; interactionCount: number }>;
  sessionIntensityEventsPerHour: number;
}

export interface DuckyReport {
  metadata: {
    sessionId: string;
    startedAt: string;
    stoppedAt: string;
    durationSeconds: number;
    projectDirectory: string;
    duckyVersion: string;
  };
  tracking: {
    summary: ReportSummary;
    filesystem: FilesystemTrackerReport;
    processes: ProcessTrackerReport;
    git: GitTrackerReport;
    shellHistory: ShellTrackerReport;
    network: NetworkTrackerReport;
    sqlite: SqliteTrackerReport;
    timeline: Array<{
      ts: string;
      tracker: TrackerName;
      tool: AITool;
      detail: string;
    }>;
  };
}
