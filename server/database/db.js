// database/db.js
const Database = require('better-sqlite3');
const config   = require('../config');
const path     = require('path');

const db = new Database(path.resolve(config.DB_PATH));
db.pragma('journal_mode = WAL');

// ── Create tables ──────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    UNIQUE NOT NULL,
    password      TEXT    NOT NULL,
    display_name  TEXT    NOT NULL,
    role          TEXT    NOT NULL DEFAULT 'staff',
    channel_id    INTEGER,
    marker_number INTEGER DEFAULT NULL,   -- map marker assigned to this user
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS channels (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    UNIQUE NOT NULL,
    description TEXT,
    color       TEXT    DEFAULT '#4A90D9',
    created_at  TEXT    DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS zones (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL,
    x_percent   REAL,
    y_percent   REAL,
    user_id     INTEGER,
    color       TEXT    DEFAULT '#F5A623'
  );
`);

// ── Migration: add marker_number if upgrading an existing DB ──
// This is safe to run every time — it only fires if the column is missing
const columns = db.prepare(`PRAGMA table_info(users)`).all();
const hasMarker = columns.some(col => col.name === 'marker_number');
if (!hasMarker) {
  db.exec(`ALTER TABLE users ADD COLUMN marker_number INTEGER DEFAULT NULL`);
  console.log('[DB] Migration: added marker_number column to users table');
}

module.exports = db;