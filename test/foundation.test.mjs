import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDatabase, transaction } from '../src/db.mjs'
import { createRouter } from '../src/http.mjs'
import { escapeHtml } from '../src/view.mjs'

test('foundation initializes schema and rolls back a broken transaction', () => {
  const db = openDatabase(':memory:')
  assert.throws(() => transaction(db, () => {
    db.exec("INSERT INTO users VALUES ('x','A','a@example.org','hash','organizer')")
    throw new Error('rollback')
  }), /rollback/)
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM users').get().total, 0)
  db.close()
})

test('routes preserve parameter and template escapes dynamic content', () => {
  const router = createRouter()
  router.add('GET', '/evento/:id', () => {})
  assert.deepEqual(router.match('GET', '/evento/1').params, { id: '1' })
  assert.equal(router.match('POST', '/evento/1'), undefined)
  assert.equal(escapeHtml('<Evento>'), '&lt;Evento&gt;')
})
