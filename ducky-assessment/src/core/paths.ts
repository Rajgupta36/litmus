import os from 'os';
import path from 'path';
import type { AITool } from '../report/types.js';

const HOME = os.homedir();
const APP_SUPPORT = path.join(HOME, 'Library', 'Application Support');

/**
 * Resolves all known AI tool data paths on this machine.
 * Respects documented environment variable overrides.
 */
export function resolveAIToolPaths() {
  const cursorRoot = path.join(HOME, '.cursor');
  const claudeRoot = process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, '.claude');
  const codexRoot = path.join(HOME, '.codex');
  const copilotRoot = process.env.COPILOT_HOME ?? path.join(HOME, '.copilot');

  return {
    cursor: {
      root: cursorRoot,
      projects: path.join(cursorRoot, 'projects'),
      agentTranscripts: path.join(cursorRoot, 'projects'),
      aiTracking: path.join(cursorRoot, 'ai-tracking'),
      extensions: path.join(cursorRoot, 'extensions'),
      appSupport: path.join(APP_SUPPORT, 'Cursor'),
      logs: path.join(APP_SUPPORT, 'Cursor', 'logs'),
      userStorage: path.join(APP_SUPPORT, 'Cursor', 'User', 'globalStorage'),
      workspaceStorage: path.join(APP_SUPPORT, 'Cursor', 'User', 'workspaceStorage'),
      aiTrackingDb: path.join(cursorRoot, 'ai-tracking', 'ai-code-tracking.db'),
    },
    claude: {
      root: claudeRoot,
      sessions: path.join(claudeRoot, 'sessions'),
      history: path.join(claudeRoot, 'history.jsonl'),
      pasteCache: path.join(claudeRoot, 'paste-cache'),
      projects: path.join(claudeRoot, 'projects'),
      plans: path.join(claudeRoot, 'plans'),
    },
    codex: {
      root: codexRoot,
      sessions: path.join(codexRoot, 'sessions'),
      sessionIndex: path.join(codexRoot, 'session_index.jsonl'),
      sqlite: path.join(codexRoot, 'sqlite'),
      stateSqlite: path.join(codexRoot, 'state_5.sqlite'),
      logsSqlite: path.join(codexRoot, 'logs_2.sqlite'),
    },
    copilot: {
      root: copilotRoot,
      logs: path.join(copilotRoot, 'logs'),
      sessionStore: path.join(copilotRoot, 'session-store.db'),
      cache: process.env.COPILOT_CACHE_HOME ?? path.join(HOME, 'Library', 'Caches', 'copilot'),
    },
    vscode: {
      extensions: path.join(HOME, '.vscode', 'extensions'),
      globalStorage: path.join(APP_SUPPORT, 'Code', 'User', 'globalStorage'),
    },
    shellHistory: {
      zsh: path.join(HOME, '.zsh_history'),
      bash: path.join(HOME, '.bash_history'),
      fish: path.join(HOME, '.local', 'share', 'fish', 'fish_history'),
    },
  };
}

export type AIToolPaths = ReturnType<typeof resolveAIToolPaths>;

/** Map a file path to the AI tool it belongs to. */
export function pathToTool(filePath: string): AITool {
  const normalized = filePath.toLowerCase();
  if (normalized.includes('/.cursor/') || normalized.includes('/cursor/')) return 'cursor';
  if (normalized.includes('/.claude/') || normalized.includes('/claude/')) return 'claude';
  if (normalized.includes('/.codex/') || normalized.includes('/codex/')) return 'codex';
  if (normalized.includes('/.copilot/') || normalized.includes('/copilot/')) return 'copilot';
  if (normalized.includes('windsurf')) return 'windsurf';
  if (normalized.includes('codeium')) return 'codeium';
  if (normalized.includes('aider')) return 'aider';
  if (normalized.includes('continue')) return 'continue';
  if (normalized.includes('ollama')) return 'ollama';
  return 'unknown';
}

/** Ducky session directory inside a project root. */
export function duckyDir(projectRoot: string): string {
  return path.join(projectRoot, '.ducky');
}

export function sessionFilePath(projectRoot: string): string {
  return path.join(duckyDir(projectRoot), 'session.json');
}

export function eventsFilePath(projectRoot: string): string {
  return path.join(duckyDir(projectRoot), 'events.jsonl');
}

export function reportFilePath(projectRoot: string): string {
  return path.join(projectRoot, 'ducky-report.json');
}
