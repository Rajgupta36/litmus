import fs from 'fs';
import { resolveAIToolPaths } from '../core/paths.js';
import type { Store } from '../core/store.js';
import type { AITool } from '../report/types.js';

/** Regex patterns that indicate AI tool usage in shell commands. */
const AI_SHELL_PATTERNS: Array<{ pattern: RegExp; tool: AITool }> = [
  { pattern: /\bcursor\b/i, tool: 'cursor' },
  { pattern: /\bclaude\b/i, tool: 'claude' },
  { pattern: /\bcodex\b/i, tool: 'codex' },
  { pattern: /\bcopilot\b/i, tool: 'copilot' },
  { pattern: /gh\s+copilot/i, tool: 'copilot' },
  { pattern: /\baider\b/i, tool: 'aider' },
  { pattern: /\bcontinue\b/i, tool: 'continue' },
  { pattern: /\bcodeium\b/i, tool: 'codeium' },
  { pattern: /\bwindsurf\b/i, tool: 'windsurf' },
  { pattern: /\bollama\b/i, tool: 'ollama' },
  { pattern: /npx\s+@anthropic-ai/i, tool: 'claude' },
  { pattern: /npx\s+@openai/i, tool: 'codex' },
  { pattern: /npx\s+claude/i, tool: 'claude' },
];

function detectAITool(command: string): AITool | null {
  for (const { pattern, tool } of AI_SHELL_PATTERNS) {
    if (pattern.test(command)) return tool;
  }
  return null;
}

/**
 * zsh extended history lines look like:
 *   `: 1234567890:0;actual command here`
 * Plain bash history lines are just the command.
 */
function parseHistoryLine(line: string): string {
  // Strip zsh extended history prefix `: <timestamp>:<elapsed>;<command>`
  const zshMatch = line.match(/^:\s*\d+:\d+;(.+)$/);
  if (zshMatch) return zshMatch[1].trim();
  return line.trim();
}

export function startShellTracker(store: Store, intervalMs = 30_000): NodeJS.Timeout {
  const p = resolveAIToolPaths();

  // Find the active shell history file
  const historyPath =
    fs.existsSync(p.shellHistory.zsh)
      ? p.shellHistory.zsh
      : fs.existsSync(p.shellHistory.bash)
        ? p.shellHistory.bash
        : fs.existsSync(p.shellHistory.fish)
          ? p.shellHistory.fish
          : null;

  if (!historyPath) {
    // No history file found — return a no-op interval
    return setInterval(() => undefined, intervalMs);
  }

  // Snapshot the byte offset at session start so we only read NEW commands
  let byteOffset = 0;
  try {
    const stat = fs.statSync(historyPath);
    byteOffset = stat.size;
  } catch {
    byteOffset = 0;
  }

  const poll = () => {
    try {
      const stat = fs.statSync(historyPath);
      const currentSize = stat.size;

      if (currentSize <= byteOffset) return;

      // Read only the new bytes since last poll
      const fd = fs.openSync(historyPath, 'r');
      const bytesToRead = currentSize - byteOffset;
      const buffer = Buffer.alloc(bytesToRead);
      fs.readSync(fd, buffer, 0, bytesToRead, byteOffset);
      fs.closeSync(fd);

      byteOffset = currentSize;

      const newText = buffer.toString('utf8');
      const lines = newText.split('\n');

      const now = new Date().toISOString();

      for (const line of lines) {
        const command = parseHistoryLine(line);
        if (!command) continue;

        const tool = detectAITool(command);
        if (!tool) continue;

        store.append({
          ts: now,
          tracker: 'shell',
          tool,
          event: 'ai_command_observed',
          data: {
            raw: command.slice(0, 500), // Truncate for safety
            historyFile: historyPath,
          },
        });
      }
    } catch {
      // Silently continue
    }
  };

  // Run once immediately to capture any commands since daemon startup
  poll();

  return setInterval(poll, intervalMs);
}

export function stopShellTracker(intervalId: NodeJS.Timeout): void {
  clearInterval(intervalId);
}
