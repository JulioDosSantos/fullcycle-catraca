import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { openDatabase, transaction } from '../src/db.mjs'
import { createEvents } from '../src/events.mjs'
import { createRouter, serve } from '../src/http.mjs'
import { createPurchases } from '../src/purchases.mjs'
import { errorPage } from '../src/view.mjs'

const organizer = { id: 'organizer', email: 'organizer@example.com', name: 'Organizador', role: 'organizer' }
const buyer = { id: 'buyer', email: 'buyer@example.com', name: 'Participante', role: 'participant' }
const other = { id: 'other', email: 'other@example.com', name: 'Outro participante', role: 'participant' }

function setup(context) {
  const db = openDatabase(':memory:')
  context.after(() => db.close())
  const insert = db.prepare('INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)')
  for (const user of [organizer, buyer, other]) insert.run(user.id, user.email, user.name, user.role, 'unused-in-test')
  return { db, events: createEvents(db), purchases: createPurchases(db) }
}

function eventFields(overrides = {}) {
  return {
    name: 'Noite de Jazz',
    startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
    venue: 'Centro',
    capacity: 2,
    priceCents: 10_000,
    ...overrides,
  }
}

function buy(purchases, eventId, ending, participant = null) {
  return purchases.buy({
    eventId,
    participantId: participant?.id,
    buyerEmail: participant?.email ?? 'parceiro@example.com',
    cardNumber: `400000000000${ending}`,
  })
}

function publish(events, overrides) {
  const event = events.create(organizer.id, eventFields(overrides))
  return events.publish(organizer.id, event.id)
}

function createWeb(context, purchases) {
  const router = createRouter()
  purchases.registerRoutes(router)
  const users = { buyer, other, organizer }
  const server = serve(router, req => users[req.headers['x-test-user']], errorPage)
  context.after(() => new Promise(resolve => server.close(resolve)))
  server.listen(0, '127.0.0.1')
  return once(server, 'listening').then(() => `http://127.0.0.1:${server.address().port}`)
}

function postPurchase(base, id, user, cardNumber = '4000000000000001') {
  return fetch(`${base}/comprar/${id}`, {
    method: 'POST',
    headers: user ? { 'x-test-user': user } : {},
    body: new URLSearchParams({ cardNumber }),
    redirect: 'manual',
  })
}

test('C03-01 and C03-05 show personal tickets only, including current status and unique code', async context => {
  const { db, events, purchases } = setup(context)
  const base = await createWeb(context, purchases)
  const event = publish(events)
  const websiteResponse = await postPurchase(base, event.id, 'buyer')
  assert.equal(websiteResponse.status, 303)
  assert.equal(websiteResponse.headers.get('location'), '/meus-ingressos')

  const website = db.prepare('SELECT id, code FROM tickets WHERE participant_id = ?').get(buyer.id)
  const partner = buy(purchases, event.id, '0001')
  assert.equal(purchases.find(website.id).status, 'pending')
  assert.equal(purchases.find(partner.id).participant_id, null)
  assert.notEqual(website.code, partner.code)
  assert.equal(events.findPublic(event.id).available_seats, 0)
  const history = user => fetch(`${base}/meus-ingressos`, { headers: { 'x-test-user': user } })
  const html = await (await history('buyer')).text()
  assert.match(html, /Noite de Jazz/)
  assert.match(html, /pendente/)
  assert.ok(html.includes(`<code>${website.code}</code>`))
  assert.ok(!html.includes(partner.code))
  assert.ok(!(await (await history('other')).text()).includes(website.code))
  assert.equal((await history('organizer')).status, 403)
  assert.equal((await postPurchase(base, event.id, 'organizer')).status, 403)
  assert.equal((await postPurchase(base, event.id)).headers.get('location'), '/entrar')
  const lastDue = db.prepare('SELECT MAX(due_at) AS latest FROM tickets').get().latest
  assert.equal(purchases.settle(lastDue), 2)
  assert.match(await (await history('buyer')).text(), /confirmado/)
})

test('C03-02 and C03-07 validate availability and keep the original price without storing a card', context => {
  const { db, events, purchases } = setup(context)
  const event = events.create(organizer.id, eventFields({ capacity: 1 }))
  assert.throws(() => buy(purchases, event.id, '0001'), { status: 404, code: 'event_not_available' })
  events.publish(organizer.id, event.id)
  for (const cardNumber of ['123', '4000000000000001\n', 'A000000000000001', 4000000000000001]) {
    assert.throws(() => purchases.buy({ eventId: event.id, buyerEmail: buyer.email, cardNumber }), {
      status: 422, code: 'invalid_request',
    })
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM tickets').get().total, 0)
  const first = buy(purchases, event.id, '0001')
  assert.equal(events.findPublic(event.id).available_seats, 0)
  assert.throws(() => buy(purchases, event.id, '0001'), { status: 409, code: 'sold_out' })
  events.update(organizer.id, event.id, eventFields({ capacity: 2, priceCents: 15_000 }))
  const second = buy(purchases, event.id, '0001')
  assert.equal(purchases.find(first.id).price_cents, 10_000)
  assert.equal(purchases.find(second.id).price_cents, 15_000)
  assert.deepEqual(db.prepare('PRAGMA table_info(tickets)').all().map(item => item.name), [
    'id', 'code', 'event_id', 'participant_id', 'buyer_email', 'price_cents',
    'status', 'checked_in', 'due_at', 'approval', 'created_at',
  ])
})

test('C03-03 uses default short and long timings, preserves confirmations, and frees refusals', context => {
  const { db, events, purchases } = setup(context)
  const event = publish(events, { capacity: 5 })
  const expected = [
    ['0001', 2600, 'confirmed'], ['0002', 2600, 'declined'],
    ['0003', 33_000, 'confirmed'], ['0004', 33_000, 'declined'], ['0500', 2600, 'declined'],
  ]
  const timing = db.prepare('SELECT due_at, created_at FROM tickets WHERE id = ?')
  for (const [ending, interval, status] of expected) {
    const ticket = buy(purchases, event.id, ending)
    const { due_at: dueAt, created_at: createdAt } = timing.get(ticket.id)
    assert.equal(dueAt - createdAt, interval)
    assert.equal(purchases.settle(dueAt - 1), 0)
    assert.equal(purchases.find(ticket.id).status, 'pending')
    assert.equal(purchases.settle(dueAt), 1)
    assert.equal(purchases.find(ticket.id).status, status)
  }
  assert.equal(events.findPublic(event.id).available_seats, 3)
})

test('C03-04 receives 30 simultaneous HTTP requests twice with exactly 5 reservations', async context => {
  const { events, purchases } = setup(context)
  const base = await createWeb(context, purchases)
  for (const name of ['Rodada um', 'Rodada dois']) {
    const event = publish(events, { name, capacity: 5 })
    const responses = await Promise.all(Array.from({ length: 30 }, () => postPurchase(base, event.id, 'buyer')))
    const counts = responses.reduce((acc, response) => {
      acc[response.status] = (acc[response.status] ?? 0) + 1
      return acc
    }, {})
    assert.deepEqual(counts, { 303: 5, 409: 25 })
    await Promise.all(responses.map(response => response.arrayBuffer()))
    assert.equal(events.findPublic(event.id).occupied, 5)
  }
})

test('C03-06 keeps terminal states after a cancelled event receives late results', context => {
  const { db, events, purchases } = setup(context)
  const event = publish(events)
  const fast = buy(purchases, event.id, '0001')
  const slow = buy(purchases, event.id, '0003')
  const timing = db.prepare('SELECT due_at FROM tickets WHERE id = ?')
  assert.equal(purchases.settle(timing.get(fast.id).due_at), 1)
  transaction(db, () => {
    db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(event.id)
    db.prepare(`UPDATE tickets SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
      WHERE event_id = ? AND status IN ('pending', 'confirmed')`).run(event.id)
  })
  assert.equal(purchases.settle(timing.get(slow.id).due_at + 1), 0)
  assert.equal(purchases.find(fast.id).status, 'refunded')
  assert.equal(purchases.find(slow.id).status, 'cancelled')
})
