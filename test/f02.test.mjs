import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openDatabase } from '../src/db.mjs'
import { createEvents } from '../src/events.mjs'
import { createRouter } from '../src/http.mjs'

function setup(testContext) {
  const db = openDatabase(':memory:')
  testContext.after(() => db.close())
  db.exec("INSERT INTO users VALUES ('a', 'A', 'a@example.com', 'hash', 'organizer'), ('b', 'B', 'b@example.com', 'hash', 'organizer')")
  return { db, events: createEvents(db) }
}

function draft(overrides = {}) {
  return {
    name: 'Jazz & Blues',
    startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    venue: 'Porão do Centro',
    capacity: 2,
    priceCents: 10_000,
    ...overrides,
  }
}

function ticket(db, event, code, status) {
  db.prepare(`INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, due_at, approval, created_at)
    VALUES (?, ?, ?, 'comprador@example.com', ?, ?, 0, 0, 0)`)
    .run(code, code, event.id, event.price_cents, status)
}

test('F02-C1 validates all required event fields on create and update', context => {
  const { events } = setup(context)
  const past = new Date(Date.now() - 86_400_000).toISOString()
  const invalid = [
    { name: ' ' }, { venue: '' }, { capacity: 0 }, { capacity: 2.5 },
    { priceCents: -1 }, { priceCents: 20.25 }, { startsAt: '2099-02-30T21:00:00Z' }, { startsAt: past },
  ]
  const event = events.create('a', draft())
  assert.throws(() => events.create('a', null), { status: 422, code: 'invalid_event' })
  for (const input of invalid) {
    assert.throws(() => events.create('a', draft(input)), { status: 422, code: 'invalid_event' })
    assert.throws(() => events.update('a', event.id, draft(input)), { status: 422, code: 'invalid_event' })
  }
  assert.equal(events.listOwned('a').length, 1)
  const updated = events.update('a', event.id, draft({ name: '  Jazz ao vivo  ' }))
  assert.equal(updated.name, 'Jazz ao vivo')
  assert.ok(Date.parse(updated.starts_at) > Date.now())
})

test('F02-C2 publishes drafts and counts pending and confirmed only without repricing tickets', context => {
  const { db, events } = setup(context)
  const event = events.create('a', draft())
  assert.equal(event.status, 'draft')
  assert.equal(events.findPublic(event.id), undefined)
  assert.deepEqual(events.listPublic(), [])
  assert.equal(events.publish('a', event.id).status, 'published')
  assert.equal(events.findPublic(event.id).available_seats, 2)

  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    ticket(db, event, status, status)
  }
  assert.equal(events.findPublic(event.id).occupied, 2)
  assert.equal(events.findPublic(event.id).available_seats, 0)
  assert.throws(() => events.update('a', event.id, draft({ capacity: 1 })), { code: 'capacity_below_occupied' })
  const updated = events.update('a', event.id, draft({ capacity: 3, priceCents: 15_000 }))
  assert.equal(updated.available_seats, 1)
  assert.equal(updated.price_cents, 15_000)
  const { min, max } = db.prepare('SELECT MIN(price_cents) AS min, MAX(price_cents) AS max FROM tickets').get()
  assert.deepEqual([min, max], [10_000, 10_000])
})

test('F02-C5 limits management to the owner and rejects any edit or re-publication after cancellation', context => {
  const { db, events } = setup(context)
  const event = events.create('a', draft())
  assert.deepEqual(events.listOwned('b'), [])
  assert.equal(events.findOwned('b', event.id), undefined)
  assert.throws(() => events.update('b', event.id, draft()), { status: 404 })
  assert.throws(() => events.publish('b', event.id), { status: 404 })

  events.publish('a', event.id)
  db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(event.id)
  assert.equal(events.findOwned('a', event.id).available_seats, 0)
  assert.equal(events.findPublic(event.id), undefined)
  assert.throws(() => events.update('a', event.id, draft()), { code: 'event_cancelled' })
  assert.throws(() => events.publish('a', event.id), { code: 'event_cancelled' })
})

test('F02-C2 renders only published events and replaces purchase when sold out', async context => {
  const { db, events } = setup(context)
  const publicEvent = events.create('a', draft({ capacity: 1 }))
  events.create('a', draft({ name: 'Rascunho oculto' }))
  events.publish('a', publicEvent.id)
  const router = createRouter()
  events.registerRoutes(router)
  const route = router.match('GET', '/')
  const visitor = await route.handler({}).text()
  assert.match(visitor, /Jazz &amp; Blues/)
  assert.doesNotMatch(visitor, /Rascunho oculto/)
  assert.match(visitor, /Entrar para comprar/)
  const user = { name: 'Pessoa', role: 'participant' }
  const participant = await route.handler({ user }).text()
  assert.ok(participant.includes(`action="/comprar/${publicEvent.id}"`))
  assert.match(participant, /Comprar ingresso/)
  const organizer = await route.handler({ user: { name: 'Pessoa', role: 'organizer' } }).text()
  assert.doesNotMatch(organizer, /Comprar ingresso/)
  ticket(db, publicEvent, 'ULTIMA', 'pending')
  const soldOut = await route.handler({ user }).text()
  assert.match(soldOut, /Ingressos esgotados/)
  assert.doesNotMatch(soldOut, /Comprar ingresso/)
})
