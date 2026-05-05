import { execSync } from 'child_process';
import type { Store } from '../core/store.js';
import type { AITool } from '../report/types.js';

/**
 * Maps process name patterns to AI tools.
 * Used to filter lsof output to relevant connections.
 */
const AI_PROCESS_NAMES: Array<{ name: RegExp; tool: AITool }> = [
  { name: /^cursor$/i, tool: 'cursor' },
  { name: /cursor\s+helper/i, tool: 'cursor' },
  { name: /^claude$/i, tool: 'claude' },
  { name: /^codex$/i, tool: 'codex' },
  { name: /^copilot$/i, tool: 'copilot' },
  { name: /^windsurf$/i, tool: 'windsurf' },
  { name: /^ollama$/i, tool: 'ollama' },
  { name: /^aider$/i, tool: 'aider' },
];

interface NetworkConnection {
  pid: number;
  processName: string;
  tool: AITool;
  remoteAddr: string;
  state: string;
}

function parseLsofOutput(output: string): NetworkConnection[] {
  const connections: NetworkConnection[] = [];
  const lines = output.split('\n').slice(1); // skip header

  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    // lsof -i TCP format: COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
    if (parts.length < 9) continue;

    const processName = parts[0];
    const pid = parseInt(parts[1], 10);
    if (isNaN(pid)) continue;

    const nameField = parts[8] ?? '';
    // NAME field looks like: "host:port->remotehost:remoteport (ESTABLISHED)"
    const stateMatch = nameField.match(/\((\w+)\)/);
    const state = stateMatch ? stateMatch[1] : 'UNKNOWN';

    if (state !== 'ESTABLISHED') continue;

    const addrPart = nameField.replace(/\s*\([^)]+\)/, '').trim();
    const remoteAddr = addrPart.includes('->') ? addrPart.split('->')[1] : addrPart;

    // Match to AI tool
    let matchedTool: AITool | null = null;
    for (const { name, tool } of AI_PROCESS_NAMES) {
      if (name.test(processName)) {
        matchedTool = tool;
        break;
      }
    }

    if (!matchedTool) continue;

    connections.push({
      pid,
      processName,
      tool: matchedTool,
      remoteAddr,
      state,
    });
  }

  return connections;
}

function runLsof(): NetworkConnection[] {
  try {
    const output = execSync('lsof -i TCP -n -P', {
      encoding: 'utf8',
      timeout: 8000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return parseLsofOutput(output);
  } catch {
    return [];
  }
}

export function startNetworkTracker(store: Store, intervalMs = 30_000): NodeJS.Timeout {
  let previousKey = '';

  const poll = () => {
    const connections = runLsof();
    if (connections.length === 0) return;

    const now = new Date().toISOString();

    // Group by tool and count connections
    const byTool = new Map<AITool, { count: number; processName: string; addrs: string[] }>();

    for (const conn of connections) {
      const existing = byTool.get(conn.tool);
      if (existing) {
        existing.count++;
        if (!existing.addrs.includes(conn.remoteAddr)) {
          existing.addrs.push(conn.remoteAddr);
        }
      } else {
        byTool.set(conn.tool, {
          count: 1,
          processName: conn.processName,
          addrs: [conn.remoteAddr],
        });
      }
    }

    // Deduplicate: only emit if state has changed
    const currentKey = JSON.stringify([...byTool.entries()].map(([t, v]) => `${t}:${v.count}`));
    if (currentKey === previousKey) return;
    previousKey = currentKey;

    for (const [tool, info] of byTool.entries()) {
      store.append({
        ts: now,
        tracker: 'network',
        tool,
        event: 'network_activity_observed',
        data: {
          processName: info.processName,
          connectionCount: info.count,
          // Only record port numbers (not IPs) to avoid capturing sensitive data
          remotePorts: info.addrs.map((a) => {
            const portMatch = a.match(/:(\d+)$/);
            return portMatch ? portMatch[1] : 'unknown';
          }),
        },
      });
    }
  };

  // First poll after a short delay to let processes start
  const firstPoll = setTimeout(poll, 5000);
  const interval = setInterval(poll, intervalMs);

  // Return combined cleanup handle via a fake interval object
  const combinedHandle = {
    ...interval,
    [Symbol.toPrimitive]: () => interval[Symbol.toPrimitive]?.(),
  };

  // Store first timeout ref for cleanup — attach to interval object
  (interval as NodeJS.Timeout & { _firstPoll?: NodeJS.Timeout })._firstPoll = firstPoll;

  return interval;
}

export function stopNetworkTracker(intervalId: NodeJS.Timeout): void {
  const withFirst = intervalId as NodeJS.Timeout & { _firstPoll?: NodeJS.Timeout };
  if (withFirst._firstPoll) clearTimeout(withFirst._firstPoll);
  clearInterval(intervalId);
}
