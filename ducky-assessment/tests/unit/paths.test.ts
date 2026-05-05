import { describe, it, expect } from 'vitest';
import os from 'os';
import path from 'path';
import {
  resolveAIToolPaths,
  pathToTool,
  duckyDir,
  sessionFilePath,
  eventsFilePath,
  reportFilePath,
} from '../../src/core/paths.js';

describe('resolveAIToolPaths', () => {
  it('returns an object with all known AI tool sections', () => {
    const p = resolveAIToolPaths();
    expect(p).toHaveProperty('cursor');
    expect(p).toHaveProperty('claude');
    expect(p).toHaveProperty('codex');
    expect(p).toHaveProperty('copilot');
    expect(p).toHaveProperty('shellHistory');
  });

  it('cursor paths are under HOME', () => {
    const p = resolveAIToolPaths();
    expect(p.cursor.root).toBe(path.join(os.homedir(), '.cursor'));
    expect(p.cursor.aiTrackingDb).toContain('ai-code-tracking.db');
  });

  it('claude paths respect CLAUDE_CONFIG_DIR env override', () => {
    const original = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = '/custom/claude';
    const p = resolveAIToolPaths();
    expect(p.claude.root).toBe('/custom/claude');
    expect(p.claude.history).toBe('/custom/claude/history.jsonl');
    if (original === undefined) {
      delete process.env.CLAUDE_CONFIG_DIR;
    } else {
      process.env.CLAUDE_CONFIG_DIR = original;
    }
  });

  it('copilot paths respect COPILOT_HOME env override', () => {
    const original = process.env.COPILOT_HOME;
    process.env.COPILOT_HOME = '/custom/copilot';
    const p = resolveAIToolPaths();
    expect(p.copilot.root).toBe('/custom/copilot');
    if (original === undefined) {
      delete process.env.COPILOT_HOME;
    } else {
      process.env.COPILOT_HOME = original;
    }
  });

  it('shell history zsh path is under HOME', () => {
    const p = resolveAIToolPaths();
    expect(p.shellHistory.zsh).toBe(path.join(os.homedir(), '.zsh_history'));
  });
});

describe('pathToTool', () => {
  const cases: Array<[string, string]> = [
    ['/Users/me/.cursor/projects/foo/agent-transcripts/session.jsonl', 'cursor'],
    ['/Users/me/Library/Application Support/Cursor/logs/main.log', 'cursor'],
    ['/Users/me/.claude/sessions/abc123', 'claude'],
    ['/Users/me/.claude/history.jsonl', 'claude'],
    ['/Users/me/.codex/sessions/2026/01/foo', 'codex'],
    ['/Users/me/.copilot/logs/session.log', 'copilot'],
    ['/Users/me/.local/windsurf/cache', 'windsurf'],
    ['/Users/me/.codeium/config', 'codeium'],
    ['/Users/me/.config/aider/settings.yml', 'aider'],
    ['/Users/me/.continue/config.yaml', 'continue'],
    ['/Users/me/Library/Application Support/ollama/models', 'ollama'],
    ['/Users/me/totally-unrelated/path/file.ts', 'unknown'],
  ];

  for (const [inputPath, expectedTool] of cases) {
    it(`maps "${inputPath.split('/').slice(-2).join('/')}" to "${expectedTool}"`, () => {
      expect(pathToTool(inputPath)).toBe(expectedTool);
    });
  }
});

describe('path helpers', () => {
  const projectRoot = '/tmp/my-project';

  it('duckyDir returns <root>/.ducky', () => {
    expect(duckyDir(projectRoot)).toBe('/tmp/my-project/.ducky');
  });

  it('sessionFilePath returns <root>/.ducky/session.json', () => {
    expect(sessionFilePath(projectRoot)).toBe('/tmp/my-project/.ducky/session.json');
  });

  it('eventsFilePath returns <root>/.ducky/events.jsonl', () => {
    expect(eventsFilePath(projectRoot)).toBe('/tmp/my-project/.ducky/events.jsonl');
  });

  it('reportFilePath returns <root>/ducky-report.json (at project root, not .ducky/)', () => {
    expect(reportFilePath(projectRoot)).toBe('/tmp/my-project/ducky-report.json');
    expect(reportFilePath(projectRoot)).not.toContain('.ducky');
  });
});
