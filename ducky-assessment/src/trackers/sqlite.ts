import fs from 'fs';
import path from 'path';
import { resolveAIToolPaths } from '../core/paths.js';
import type { SqliteSnapshot } from '../report/types.js';

/**
 * Reads Cursor's ai-code-tracking.db to capture a point-in-time snapshot.
 * Returns null if the database is unavailable or unreadable.
 *
 * We use dynamic require to avoid crashing the entire process if
 * better-sqlite3 native bindings fail to load (e.g. architecture mismatch).
 */
export function snapshotCursorAIDb(): SqliteSnapshot | null {
  const p = resolveAIToolPaths();
  const dbPath = p.cursor.aiTrackingDb;

  if (!fs.existsSync(dbPath)) return null;

  try {
    // Dynamic require so a missing native module doesn't crash startup
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3') as typeof import('better-sqlite3');
    const db = new Database(dbPath, { readonly: true, fileMustExist: true });

    // Discover available tables
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as Array<{ name: string }>;

    let rowCount = 0;
    let latestEventTs: string | undefined;

    for (const { name } of tables) {
      try {
        const countRow = db.prepare(`SELECT COUNT(*) as cnt FROM "${name}"`).get() as {
          cnt: number;
        };
        rowCount += countRow.cnt;

        // Look for a timestamp-like column
        const info = db.prepare(`PRAGMA table_info("${name}")`).all() as Array<{
          name: string;
          type: string;
        }>;
        const tsColumn = info.find(
          (col) =>
            /timestamp|created_at|time|date/i.test(col.name) &&
            !/integer/i.test(col.type),
        );

        if (tsColumn && countRow.cnt > 0) {
          const latestRow = db
            .prepare(
              `SELECT "${tsColumn.name}" as ts FROM "${name}" ORDER BY "${tsColumn.name}" DESC LIMIT 1`,
            )
            .get() as { ts: string } | undefined;

          if (latestRow?.ts) {
            if (!latestEventTs || latestRow.ts > latestEventTs) {
              latestEventTs = latestRow.ts;
            }
          }
        }
      } catch {
        // Skip tables we can't read
      }
    }

    db.close();

    return {
      capturedAt: new Date().toISOString(),
      rowCount,
      latestEventTs,
    };
  } catch {
    return null;
  }
}

/**
 * Also snapshots Codex's SQLite databases if present.
 */
export function snapshotCodexDbs(): { statRows: number; logRows: number } | null {
  const p = resolveAIToolPaths();
  const paths = [p.codex.stateSqlite, p.codex.logsSqlite];

  const existing = paths.filter((p) => fs.existsSync(p));
  if (existing.length === 0) return null;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3') as typeof import('better-sqlite3');

    let statRows = 0;
    let logRows = 0;

    for (const dbPath of existing) {
      const db = new Database(dbPath, { readonly: true, fileMustExist: true });
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all() as Array<{ name: string }>;

      for (const { name } of tables) {
        try {
          const row = db.prepare(`SELECT COUNT(*) as cnt FROM "${name}"`).get() as {
            cnt: number;
          };
          if (dbPath.includes('state')) {
            statRows += row.cnt;
          } else {
            logRows += row.cnt;
          }
        } catch {
          // skip
        }
      }
      db.close();
    }

    return { statRows, logRows };
  } catch {
    return null;
  }
}
