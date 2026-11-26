const fs = require('fs');
const path = require('path');
const { getConfig } = require('./config');

let adapter = null;

function normalizeParams(params = []) {
  return params.map((value) => {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value === undefined) return null;
    return value;
  });
}

function createSqliteAdapter(sqlitePath) {
  const { DatabaseSync } = require('node:sqlite');
  if (sqlitePath !== ':memory:') {
    fs.mkdirSync(path.dirname(sqlitePath), { recursive: true });
  }
  const db = new DatabaseSync(sqlitePath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  function runStatement(sql, params = []) {
    const trimmed = sql.trim();
    const bound = normalizeParams(params);
    try {
      const stmt = db.prepare(trimmed);
      if (/^(SELECT|PRAGMA|WITH)\b/i.test(trimmed)) {
        const rows = stmt.all(...bound);
        return [rows];
      }
      const info = stmt.run(...bound);
      return [
        {
          insertId: Number(info.lastInsertRowid || 0),
          affectedRows: Number(info.changes || 0),
        },
      ];
    } catch (err) {
      if (
        err.errstr?.includes('UNIQUE') ||
        err.errstr?.includes('PRIMARY KEY') ||
        err.message?.includes('UNIQUE constraint failed') ||
        err.message?.includes('PRIMARY KEY constraint failed')
      ) {
        err.code = 'ER_DUP_ENTRY';
      }
      throw err;
    }
  }

  return {
    client: 'sqlite',
    async execute(sql, params = []) {
      return runStatement(sql, params);
    },
    async query(sql, params = []) {
      return runStatement(sql, params);
    },
    async execScript(sql) {
      db.exec(sql);
    },
    async close() {
      db.close();
    },
  };
}

function createMysqlAdapter(mysqlConfig) {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({
    host: mysqlConfig.host,
    port: mysqlConfig.port,
    user: mysqlConfig.user,
    password: mysqlConfig.password,
    database: mysqlConfig.database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
  });

  return {
    client: 'mysql',
    execute: pool.execute.bind(pool),
    query: pool.query.bind(pool),
    async close() {
      await pool.end();
    },
  };
}

function getDb() {
  if (!adapter) {
    const config = getConfig();
    adapter =
      config.dbClient === 'mysql'
        ? createMysqlAdapter(config.mysql)
        : createSqliteAdapter(config.sqlitePath);
  }
  return adapter;
}

async function closeDb() {
  if (adapter) {
    const current = adapter;
    adapter = null;
    await current.close();
  }
}

module.exports = {
  execute: (sql, params) => getDb().execute(sql, params),
  query: (sql, params) => getDb().query(sql, params),
  getClientType: () => getDb().client,
  getDb,
  closeDb,
};
