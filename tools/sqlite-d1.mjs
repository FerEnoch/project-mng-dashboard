import { DatabaseSync } from 'node:sqlite';

// Local D1-shaped adapter for tests and the local dev server.
// It executes the exact SQL the Pages Functions use, on Node's built-in SQLite.
export function createTestD1(schemaSql) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(schemaSql);

  const prepare = (sql) => {
    let params = [];
    const statement = {
      bind(...values) {
        params = values;
        return statement;
      },
      runSync() {
        const result = db.prepare(sql).run(...params);
        return {
          success: true,
          meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) },
          results: []
        };
      },
      run() {
        return Promise.resolve(statement.runSync());
      },
      first() {
        const row = db.prepare(sql).get(...params);
        return Promise.resolve(row ?? null);
      },
      all() {
        return Promise.resolve({ results: db.prepare(sql).all(...params) });
      }
    };
    return statement;
  };

  return {
    prepare,
    // Mirrors D1Database.batch(): ordered, transactional, all-or-nothing.
    batch(statements) {
      const results = [];
      db.exec('BEGIN');
      try {
        for (const statement of statements) results.push(statement.runSync());
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return Promise.resolve(results);
    },
    exec(sql) {
      db.exec(sql);
    },
    query(sql, ...params) {
      return db.prepare(sql).all(...params);
    },
    close() {
      db.close();
    }
  };
}
