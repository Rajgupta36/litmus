import fs from 'fs';
import path from 'path';
import chokidar, { FSWatcher } from 'chokidar';
import { resolveAIToolPaths, pathToTool } from '../core/paths.js';
import type { Store } from '../core/store.js';
import type { AITool } from '../report/types.js';

interface WatchTarget {
  globOrPath: string;
  tool: AITool;
  category: string;
  description: string;
}

function buildWatchTargets(): WatchTarget[] {
  const p = resolveAIToolPaths();

  return [
    // Cursor — agent transcripts (highest value: created per AI agent session)
    {
      globOrPath: path.join(p.cursor.projects, '**', 'agent-transcripts', '*.jsonl'),
      tool: 'cursor',
      category: 'agent_transcript',
      description: 'Cursor agent transcript',
    },
    // Cursor — AI tracking database mutation
    {
      globOrPath: p.cursor.aiTrackingDb,
      tool: 'cursor',
      category: 'ai_tracking_db',
      description: 'Cursor AI code-tracking database',
    },
    // Cursor — workspace canvases
    {
      globOrPath: path.join(p.cursor.projects, '**', 'canvases', '*.canvas.tsx'),
      tool: 'cursor',
      category: 'canvas',
      description: 'Cursor AI canvas file',
    },
    // Cursor — application log activity
    {
      globOrPath: path.join(p.cursor.logs, '**', '*.log'),
      tool: 'cursor',
      category: 'app_log',
      description: 'Cursor application log',
    },
    // Claude Code — sessions directory
    {
      globOrPath: path.join(p.claude.sessions, '**'),
      tool: 'claude',
      category: 'session',
      description: 'Claude Code session file',
    },
    // Claude Code — history (new entries = new interactions)
    {
      globOrPath: p.claude.history,
      tool: 'claude',
      category: 'history',
      description: 'Claude Code history log',
    },
    // Claude Code — paste cache (code pasted into Claude)
    {
      globOrPath: path.join(p.claude.pasteCache, '**'),
      tool: 'claude',
      category: 'paste_cache',
      description: 'Claude Code paste cache',
    },
    // Claude Code — projects
    {
      globOrPath: path.join(p.claude.projects, '**', '*.jsonl'),
      tool: 'claude',
      category: 'project_log',
      description: 'Claude Code project log',
    },
    // Codex — sessions
    {
      globOrPath: path.join(p.codex.sessions, '**'),
      tool: 'codex',
      category: 'session',
      description: 'OpenAI Codex session file',
    },
    // Codex — session index
    {
      globOrPath: p.codex.sessionIndex,
      tool: 'codex',
      category: 'session_index',
      description: 'OpenAI Codex session index',
    },
    // Copilot CLI — logs
    {
      globOrPath: path.join(p.copilot.logs, '**', '*.log'),
      tool: 'copilot',
      category: 'cli_log',
      description: 'GitHub Copilot CLI log',
    },
  ];
}

function categorizePath(filePath: string): string {
  const base = path.basename(filePath);
  if (base.endsWith('.jsonl')) return 'jsonl_log';
  if (base.endsWith('.log')) return 'log_file';
  if (base.includes('transcript')) return 'agent_transcript';
  if (base.includes('session')) return 'session';
  if (base.includes('history')) return 'history';
  if (base.includes('.db') || base.includes('.sqlite')) return 'database';
  return 'file';
}

export function startFilesystemTracker(store: Store): FSWatcher[] {
  const targets = buildWatchTargets();
  const watchers: FSWatcher[] = [];

  // Only watch paths that exist (chokidar handles missing paths gracefully but this avoids noise)
  const existingTargets = targets.filter((t) => {
    const base = t.globOrPath.split('*')[0];
    return fs.existsSync(base);
  });

  if (existingTargets.length === 0) {
    return watchers;
  }

  const globs = existingTargets.map((t) => t.globOrPath);

  const watcher = chokidar.watch(globs, {
    persistent: true,
    ignoreInitial: true,         // Don't fire for pre-existing files at startup
    followSymlinks: false,
    awaitWriteFinish: {
      stabilityThreshold: 500,
      pollInterval: 100,
    },
    ignored: [
      /node_modules/,
      /\.git\//,
      /Cache/,
      /GPUCache/,
      /IndexedDB/,
      /\.(lock|tmp|swp)$/,
    ],
  });

  const emitEvent = (eventType: string, filePath: string) => {
    const tool = pathToTool(filePath);
    const category = categorizePath(filePath);

    // Determine a human-readable label from the path
    const parts = filePath.split(path.sep);
    const relevantPart = parts.slice(-3).join('/');

    store.append({
      ts: new Date().toISOString(),
      tracker: 'filesystem',
      tool,
      event: eventType,
      data: {
        path: filePath,
        relativePath: relevantPart,
        category,
      },
    });
  };

  watcher
    .on('add', (filePath) => emitEvent('file_added', filePath))
    .on('change', (filePath) => emitEvent('file_changed', filePath))
    .on('unlink', (filePath) => emitEvent('file_removed', filePath))
    .on('error', (err) => {
      // Silently continue — filesystem tracker must never crash the daemon
      void err;
    });

  watchers.push(watcher);
  return watchers;
}

export function stopFilesystemTracker(watchers: FSWatcher[]): Promise<void> {
  return Promise.all(watchers.map((w) => w.close())).then(() => undefined);
}
