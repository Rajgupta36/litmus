import fs from 'fs';
import { sessionFilePath, duckyDir } from './paths.js';
import type { SessionData } from '../report/types.js';

export function writeSession(projectRoot: string, data: SessionData): void {
  const dir = duckyDir(projectRoot);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(sessionFilePath(projectRoot), JSON.stringify(data, null, 2), 'utf8');
}

export function readSession(projectRoot: string): SessionData | null {
  const filePath = sessionFilePath(projectRoot);
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as SessionData;
  } catch {
    return null;
  }
}

export function clearSession(projectRoot: string): void {
  const filePath = sessionFilePath(projectRoot);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
}

export function isSessionActive(projectRoot: string): boolean {
  const session = readSession(projectRoot);
  if (!session) return false;

  // Verify the daemon process is actually still running
  try {
    process.kill(session.daemonPid, 0);
    return true;
  } catch {
    // Process not running — stale session file
    return false;
  }
}
