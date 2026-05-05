import { execSync } from 'child_process';
import type { Store } from '../core/store.js';
import type { AITool } from '../report/types.js';

interface ProcessSnapshot {
  pid: number;
  name: string;
  tool: AITool;
  firstSeenTs: string;
  lastSeenTs: string;
}

/** Map of known AI-related process name patterns to tool names. */
const AI_PROCESS_PATTERNS: Array<{ pattern: RegExp; tool: AITool }> = [
  { pattern: /^cursor$/i, tool: 'cursor' },
  { pattern: /^cursor\s/i, tool: 'cursor' },
  { pattern: /cursor\s+helper/i, tool: 'cursor' },
  { pattern: /^claude$/i, tool: 'claude' },
  { pattern: /claude-code/i, tool: 'claude' },
  { pattern: /^codex$/i, tool: 'codex' },
  { pattern: /openai.*codex/i, tool: 'codex' },
  { pattern: /^copilot$/i, tool: 'copilot' },
  { pattern: /gh.*copilot/i, tool: 'copilot' },
  { pattern: /^windsurf$/i, tool: 'windsurf' },
  { pattern: /windsurf\s+helper/i, tool: 'windsurf' },
  { pattern: /^codeium$/i, tool: 'codeium' },
  { pattern: /^aider$/i, tool: 'aider' },
  { pattern: /^ollama$/i, tool: 'ollama' },
  { pattern: /^continue$/i, tool: 'continue' },
];

interface ParsedProcess {
  pid: number;
  name: string;
  tool: AITool;
}

function parseProcessList(): ParsedProcess[] {
  try {
    const output = execSync('ps aux', { encoding: 'utf8', timeout: 5000 });
    const results: ParsedProcess[] = [];
    const seen = new Set<number>();

    for (const line of output.split('\n').slice(1)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 11) continue;

      const pid = parseInt(parts[1], 10);
      if (isNaN(pid) || seen.has(pid)) continue;

      // Full command is everything from column 10 onward
      const fullCommand = parts.slice(10).join(' ');
      // Process name is just the binary name (col 10, basename)
      const processName = parts[10].split('/').pop() ?? parts[10];
      const combined = `${processName} ${fullCommand}`.trim();

      for (const { pattern, tool } of AI_PROCESS_PATTERNS) {
        if (pattern.test(processName) || pattern.test(combined)) {
          seen.add(pid);
          results.push({ pid, name: processName, tool });
          break;
        }
      }
    }

    return results;
  } catch {
    return [];
  }
}

export function startProcessTracker(store: Store, intervalMs = 5000): NodeJS.Timeout {
  // Key: `${pid}:${name}`, value: snapshot
  const activeProcesses = new Map<string, ProcessSnapshot>();

  const poll = () => {
    const now = new Date().toISOString();
    const current = parseProcessList();
    const currentKeys = new Set(current.map((p) => `${p.pid}:${p.name}`));

    // Detect new processes
    for (const proc of current) {
      const key = `${proc.pid}:${proc.name}`;
      if (!activeProcesses.has(key)) {
        activeProcesses.set(key, {
          pid: proc.pid,
          name: proc.name,
          tool: proc.tool,
          firstSeenTs: now,
          lastSeenTs: now,
        });

        store.append({
          ts: now,
          tracker: 'process',
          tool: proc.tool,
          event: 'process_started',
          data: {
            pid: proc.pid,
            processName: proc.name,
          },
        });
      } else {
        // Update last seen
        const snapshot = activeProcesses.get(key)!;
        snapshot.lastSeenTs = now;
      }
    }

    // Detect terminated processes
    for (const [key, snapshot] of activeProcesses.entries()) {
      if (!currentKeys.has(key)) {
        const firstSeen = new Date(snapshot.firstSeenTs).getTime();
        const runtimeSeconds = Math.round((Date.now() - firstSeen) / 1000);

        store.append({
          ts: now,
          tracker: 'process',
          tool: snapshot.tool,
          event: 'process_stopped',
          data: {
            pid: snapshot.pid,
            processName: snapshot.name,
            runtimeSeconds,
            firstSeenTs: snapshot.firstSeenTs,
          },
        });

        activeProcesses.delete(key);
      }
    }
  };

  // Initial scan immediately
  poll();

  return setInterval(poll, intervalMs);
}

export function stopProcessTracker(intervalId: NodeJS.Timeout): void {
  clearInterval(intervalId);
}
