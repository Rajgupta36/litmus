import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  appendEvent,
  readAllEvents,
  countEvents,
  ensureDuckyDir,
  createStore,
} from '../../src/core/store.js';
import type { DuckyEvent } from '../../src/report/types.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ducky-test-'));
}

function makeEvent(overrides: Partial<DuckyEvent> = {}): DuckyEvent {
  return {
    ts: new Date().toISOString(),
    tracker: 'filesystem',
    tool: 'cursor',
    event: 'file_changed',
    data: { path: '/some/file.ts' },
    ...overrides,
  };
}

describe('store — ensureDuckyDir', () => {
  it('creates .ducky directory if it does not exist', () => {
    const tmpDir = makeTempDir();
    const duckyPath = path.join(tmpDir, '.ducky');
    expect(fs.existsSync(duckyPath)).toBe(false);
    ensureDuckyDir(tmpDir);
    expect(fs.existsSync(duckyPath)).toBe(true);
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('is idempotent — does not throw if .ducky already exists', () => {
    const tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
    expect(() => ensureDuckyDir(tmpDir)).not.toThrow();
    fs.rmSync(tmpDir, { recursive: true });
  });
});

describe('store — appendEvent / readAllEvents', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('returns empty array when no events file exists', () => {
    expect(readAllEvents(tmpDir)).toEqual([]);
  });

  it('appends one event and reads it back', () => {
    const event = makeEvent();
    appendEvent(tmpDir, event);
    const events = readAllEvents(tmpDir);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      tracker: 'filesystem',
      tool: 'cursor',
      event: 'file_changed',
    });
  });

  it('preserves insertion order across multiple appends', () => {
    const tools = ['cursor', 'claude', 'codex'] as const;
    for (const tool of tools) {
      appendEvent(tmpDir, makeEvent({ tool }));
    }
    const events = readAllEvents(tmpDir);
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.tool)).toEqual(tools);
  });

  it('skips malformed JSON lines without throwing', () => {
    const eventsPath = path.join(tmpDir, '.ducky', 'events.jsonl');
    fs.appendFileSync(eventsPath, '{"valid":true,"ts":"2026-01-01","tracker":"process","tool":"cursor","event":"test","data":{}}\n');
    fs.appendFileSync(eventsPath, 'CORRUPTED LINE\n');
    fs.appendFileSync(eventsPath, '{"valid":true,"ts":"2026-01-01","tracker":"git","tool":"claude","event":"commit","data":{}}\n');

    const events = readAllEvents(tmpDir);
    expect(events).toHaveLength(2);
  });

  it('handles empty lines between events', () => {
    const eventsPath = path.join(tmpDir, '.ducky', 'events.jsonl');
    fs.appendFileSync(eventsPath, '\n');
    appendEvent(tmpDir, makeEvent({ event: 'only_real_event' }));
    fs.appendFileSync(eventsPath, '\n\n');

    const events = readAllEvents(tmpDir);
    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('only_real_event');
  });
});

describe('store — countEvents', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('returns 0 when no file exists', () => {
    expect(countEvents(tmpDir)).toBe(0);
  });

  it('counts correctly after multiple appends', () => {
    for (let i = 0; i < 7; i++) {
      appendEvent(tmpDir, makeEvent({ event: `event_${i}` }));
    }
    expect(countEvents(tmpDir)).toBe(7);
  });
});

describe('store — createStore (bound helper)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('creates .ducky dir and exposes bound helpers', () => {
    const store = createStore(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, '.ducky'))).toBe(true);

    store.append(makeEvent({ event: 'bound_test' }));
    expect(store.count()).toBe(1);
    expect(store.readAll()[0].event).toBe('bound_test');
  });

  it('eventsPath and daemonLogPath return correct paths', () => {
    const store = createStore(tmpDir);
    expect(store.eventsPath()).toContain('.ducky');
    expect(store.eventsPath()).toContain('events.jsonl');
    expect(store.daemonLogPath()).toContain('.ducky');
    expect(store.daemonLogPath()).toContain('daemon.log');
  });
});
