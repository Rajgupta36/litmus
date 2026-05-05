import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeSession, readSession, clearSession, isSessionActive } from '../../src/core/session.js';
import { ensureDuckyDir } from '../../src/core/store.js';
import type { SessionData } from '../../src/report/types.js';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ducky-session-test-'));
}

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  return {
    sessionId: 'test-session-123',
    startedAt: '2026-01-01T00:00:00.000Z',
    projectDirectory: '/tmp/project',
    daemonPid: process.pid, // Use current process — guaranteed running
    ...overrides,
  };
}

describe('session — readSession', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('returns null when no session file exists', () => {
    expect(readSession(tmpDir)).toBeNull();
  });

  it('returns null when session file is malformed JSON', () => {
    const sessionPath = path.join(tmpDir, '.ducky', 'session.json');
    fs.writeFileSync(sessionPath, 'NOT JSON');
    expect(readSession(tmpDir)).toBeNull();
  });
});

describe('session — writeSession / readSession round-trip', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('creates .ducky dir if it does not exist', () => {
    expect(fs.existsSync(path.join(tmpDir, '.ducky'))).toBe(false);
    writeSession(tmpDir, makeSession());
    expect(fs.existsSync(path.join(tmpDir, '.ducky'))).toBe(true);
  });

  it('reads back exactly what was written', () => {
    const session = makeSession({ sessionId: 'abc-123', daemonPid: 99999 });
    writeSession(tmpDir, session);
    const read = readSession(tmpDir);

    expect(read).not.toBeNull();
    expect(read!.sessionId).toBe('abc-123');
    expect(read!.daemonPid).toBe(99999);
    expect(read!.startedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('writes valid, pretty-printed JSON', () => {
    writeSession(tmpDir, makeSession());
    const raw = fs.readFileSync(path.join(tmpDir, '.ducky', 'session.json'), 'utf8');
    expect(() => JSON.parse(raw)).not.toThrow();
    // Pretty-printed means multi-line
    expect(raw.split('\n').length).toBeGreaterThan(1);
  });

  it('overwrites an existing session file', () => {
    writeSession(tmpDir, makeSession({ sessionId: 'first' }));
    writeSession(tmpDir, makeSession({ sessionId: 'second' }));
    expect(readSession(tmpDir)!.sessionId).toBe('second');
  });
});

describe('session — clearSession', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('removes the session file', () => {
    writeSession(tmpDir, makeSession());
    expect(readSession(tmpDir)).not.toBeNull();
    clearSession(tmpDir);
    expect(readSession(tmpDir)).toBeNull();
  });

  it('does not throw when no session file exists', () => {
    expect(() => clearSession(tmpDir)).not.toThrow();
  });
});

describe('session — isSessionActive', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = makeTempDir();
    ensureDuckyDir(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('returns false when no session file exists', () => {
    expect(isSessionActive(tmpDir)).toBe(false);
  });

  it('returns true when session points to a running process (current process)', () => {
    writeSession(tmpDir, makeSession({ daemonPid: process.pid }));
    expect(isSessionActive(tmpDir)).toBe(true);
  });

  it('returns false when session points to a non-existent PID', () => {
    // PID 999999999 is virtually guaranteed to not exist
    writeSession(tmpDir, makeSession({ daemonPid: 999999999 }));
    expect(isSessionActive(tmpDir)).toBe(false);
  });
});
