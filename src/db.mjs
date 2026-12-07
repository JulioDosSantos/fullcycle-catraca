import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export function openDatabase(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('organizer', 'participant'))
    );
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      organizer_id TEXT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      venue TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity >= 1),
      price_cents INTEGER NOT NULL CHECK (price_cents > 0),
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'cancelled'))
    );
    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      event_id TEXT NOT NULL REFERENCES events(id),
      participant_id TEXT REFERENCES users(id),
      buyer_email TEXT NOT NULL,
      price_cents INTEGER NOT NULL CHECK (price_cents > 0),
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
      checked_in INTEGER NOT NULL DEFAULT 0 CHECK (checked_in IN (0, 1)),
      due_at INTEGER NOT NULL,
      approval INTEGER NOT NULL CHECK (approval IN (0, 1)),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tickets_occupancy ON tickets(event_id, status);
    CREATE INDEX IF NOT EXISTS tickets_settlement ON tickets(status, due_at);
    CREATE INDEX IF NOT EXISTS tickets_history ON tickets(participant_id, created_at);
  `)
  return db
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
