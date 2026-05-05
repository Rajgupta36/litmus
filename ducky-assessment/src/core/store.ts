import fs from 'fs';
import path from 'path';
import { duckyDir, eventsFilePath } from './paths.js';
import type { DuckyEvent } from '../report/types.js';

export function ensureDuckyDir(projectRoot: string): void {
  const dir = duckyDir(projectRoot);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function appendEvent(projectRoot: string, event: DuckyEvent): void {
  const filePath = eventsFilePath(projectRoot);
  const line = JSON.stringify(event) + '\n';
  fs.appendFileSync(filePath, line, 'utf8');
}

export function readAllEvents(projectRoot: string): DuckyEvent[] {
  const filePath = eventsFilePath(projectRoot);
  if (!fs.existsSync(filePath)) return [];

  const raw = fs.readFileSync(filePath, 'utf8');
  const events: DuckyEvent[] = [];

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed) as DuckyEvent);
    } catch {
      // Skip malformed lines — append-only log can have partial writes at crash
    }
  }

  return events;
}

export function countEvents(projectRoot: string): number {
  const filePath = eventsFilePath(projectRoot);
  if (!fs.existsSync(filePath)) return 0;

  let count = 0;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split('\n')) {
    if (line.trim()) count++;
  }
  return count;
}

/** Create a store helper bound to a project root — convenience wrapper for daemon. */
export function createStore(projectRoot: string) {
  ensureDuckyDir(projectRoot);

  return {
    append: (event: DuckyEvent) => appendEvent(projectRoot, event),
    readAll: () => readAllEvents(projectRoot),
    count: () => countEvents(projectRoot),
    eventsPath: () => eventsFilePath(projectRoot),
    daemonLogPath: () => path.join(duckyDir(projectRoot), 'daemon.log'),
  };
}

export type Store = ReturnType<typeof createStore>;
