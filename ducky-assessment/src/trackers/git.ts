import fs from 'fs';
import path from 'path';
import chokidar, { FSWatcher } from 'chokidar';
import type { Store } from '../core/store.js';

const AI_COMMIT_PATTERNS = [
  /co-authored-by:\s*(github copilot|cursor|claude|codex|chatgpt|openai|anthropic)/i,
  /generated\s+by\s+(ai|gpt|claude|cursor|copilot|codex)/i,
  /\b(ai[- ]generated|ai[- ]assisted|gpt[- ]generated)\b/i,
  /🤖/,
];

const AI_COAUTHOR_PATTERN = /Co-authored-by:\s*(.+)/gi;

function detectAISignatures(message: string): {
  hasAISignature: boolean;
  coAuthors: string[];
} {
  const coAuthors: string[] = [];
  let match: RegExpExecArray | null;

  const coAuthorRegex = /Co-authored-by:\s*(.+)/gi;
  while ((match = coAuthorRegex.exec(message)) !== null) {
    coAuthors.push(match[1].trim());
  }

  const hasAISignature = AI_COMMIT_PATTERNS.some((re) => re.test(message));

  return { hasAISignature, coAuthors };
}

function readCommitMessage(gitDir: string): string | null {
  const msgFile = path.join(gitDir, 'COMMIT_EDITMSG');
  if (!fs.existsSync(msgFile)) return null;
  try {
    return fs.readFileSync(msgFile, 'utf8').trim();
  } catch {
    return null;
  }
}

export function startGitTracker(cwd: string, store: Store): FSWatcher | null {
  const gitDir = path.join(cwd, '.git');
  if (!fs.existsSync(gitDir)) {
    return null;
  }

  let lastCommitMessage: string | null = null;

  const watcher = chokidar.watch(
    [
      path.join(gitDir, 'COMMIT_EDITMSG'),
      path.join(gitDir, 'refs', 'heads'),
      path.join(gitDir, 'ORIG_HEAD'),
      path.join(gitDir, 'MERGE_HEAD'),
    ],
    {
      persistent: true,
      ignoreInitial: true,
      followSymlinks: false,
    },
  );

  watcher.on('change', (filePath) => {
    const now = new Date().toISOString();
    const basename = path.basename(filePath);

    if (basename === 'COMMIT_EDITMSG') {
      const message = readCommitMessage(gitDir);
      // Deduplicate — chokidar may fire multiple times for one commit
      if (!message || message === lastCommitMessage) return;
      lastCommitMessage = message;

      const { hasAISignature, coAuthors } = detectAISignatures(message);
      const firstLine = message.split('\n')[0].slice(0, 200);

      store.append({
        ts: now,
        tracker: 'git',
        tool: hasAISignature ? 'cursor' : 'unknown',
        event: 'commit_detected',
        data: {
          firstLine,
          hasAISignature,
          coAuthors,
          messageLength: message.length,
        },
      });
    } else if (basename === 'ORIG_HEAD') {
      store.append({
        ts: now,
        tracker: 'git',
        tool: 'unknown',
        event: 'rebase_or_amend',
        data: { trigger: basename },
      });
    } else if (basename === 'MERGE_HEAD') {
      store.append({
        ts: now,
        tracker: 'git',
        tool: 'unknown',
        event: 'merge_in_progress',
        data: {},
      });
    }
  });

  watcher.on('add', (filePath) => {
    const basename = path.basename(filePath);
    if (basename === 'COMMIT_EDITMSG') return; // handled above on change

    const now = new Date().toISOString();
    store.append({
      ts: now,
      tracker: 'git',
      tool: 'unknown',
      event: 'git_ref_created',
      data: { path: filePath },
    });
  });

  watcher.on('error', () => {
    // Silent — git tracker must not crash daemon
  });

  return watcher;
}

export function stopGitTracker(watcher: FSWatcher | null): Promise<void> {
  if (!watcher) return Promise.resolve();
  return watcher.close();
}
