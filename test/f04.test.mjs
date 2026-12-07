import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createAuth, seedAccounts } from '../src/auth.mjs'
import { openDatabase } from '../src/db.mjs'
import { createEvents } from '../src/events.mjs'
import { createRouter, serve } from '../src/http.mjs'
import { registerPartnerRoutes } from '../src/partner.mjs'
import { createPurchases } from '../src/purchases.mjs'
import { errorPage } from '../src/view.mjs'

const demoKey = 'cart-qa-partner-demo'
const validSale = { buyerEmail: 'parceiro+compra@example.test', cardNumber: '4000000000000001' }
const organizerId = seedAccounts.organizerA.id
const participantId = seedAccounts.participant.id

async function setup(t) {
  const db = openDatabase(':memory:')
  const auth = createAuth(db)
  auth.seed()
  const events = createEvents(db)
  const purchases = createPurchases(db)
  const router = createRouter()
  auth.registerRoutes(router)
  purchases.registerRoutes(router)
  registerPartnerRoutes(router, { events, purchases, key: demoKey })
  const server = serve(router, auth.authenticate, errorPage)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await once(server, 'close')
    db.close()
  })

  const endpoint = `http://127.0.0.1:${server.address().port}`
  function api(path, { key = demoKey, body } = {}) {
    const headers = key === null ? {} : { 'X-Api-Key': key }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    return fetch(`${endpoint}/api/partner${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body })
  }

  function event({ capacity = 1, publish = true } = {}) {
    const draft = events.create(organizerId, {
      name: 'Café e montagem', venue: 'Auditório', startsAt: new Date(Date.now() + 86_400_000).toISOString(), capacity, priceCents: 12345,
    })
    return publish ? events.publish(organizerId, draft.id) : draft
  }

  async function buyOnWebsite(id) {
    const login = await fetch(endpoint + '/entrar', {
      method: 'POST', body: new URLSearchParams({ email: seedAccounts.participant.email, password: seedAccounts.participant.password }), redirect: 'manual',
    })
    assert.equal(login.status, 303)
    const cookie = login.headers.get('set-cookie').split(';')[0]
    const response = await fetch(`${endpoint}/comprar/${id}`, {
      method: 'POST', headers: { Cookie: cookie }, body: new URLSearchParams({ cardNumber: validSale.cardNumber }), redirect: 'manual',
    })
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('location'), '/meus-ingressos')
    return db.prepare('SELECT id, code FROM tickets WHERE event_id = ? AND participant_id = ?').get(id, participantId)
  }

  return { db, events, purchases, api, event, buyOnWebsite }
}

async function expectError(response, status, error) {
  assert.equal(response.status, status)
  assert.deepEqual(await response.json(), { error })
}

test('F04-C1: as três rotas validam a chave antes do atendimento', async t => {
  const { api } = await setup(t)
  for (const key of [null, 'chave-demo-incorreta']) {
    await expectError(await api('/events', { key }), 401, 'unauthorized')
    await expectError(await api('/events/evento-ausente/purchases', { key, body: '{' }), 401, 'unauthorized')
    await expectError(await api('/tickets/ticket-ausente', { key }), 401, 'unauthorized')
  }
})

test('F04-C2: a listagem contém apenas eventos publicados e os campos do contrato', async t => {
  const { api, event, db, events } = await setup(t)
  const draft = event({ publish: false })
  const list = async () => {
    const result = await api('/events')
    assert.equal(result.status, 200)
    return result.json()
  }
  assert.deepEqual(await list(), [])
  events.publish(organizerId, draft.id)
  assert.deepEqual(await list(), [{
    id: draft.id, name: draft.name, startsAt: draft.starts_at, priceCents: 12345, availableSeats: 1,
  }])
  db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(draft.id)
  assert.deepEqual(await list(), [])
})

test('F04-C3: corpo, disponibilidade e capacidade são verificados em ordem', async t => {
  const { api, db, event, buyOnWebsite } = await setup(t)
  const send = (id, fields) => api(`/events/${id}/purchases`, { body: JSON.stringify(fields) })
  const draft = event({ publish: false })
  const cancelled = event()
  db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ?").run(cancelled.id)
  for (const fields of [{}, { ...validSale, buyerEmail: 'falta-dominio' }, { ...validSale, buyerEmail: 'ana@example.test\n' }, { ...validSale, cardNumber: '123' }]) {
    await expectError(await send('evento-ausente', fields), 422, 'invalid_request')
  }
  for (const id of ['evento-ausente', draft.id, cancelled.id]) {
    await expectError(await send(id, validSale), 404, 'event_not_available')
  }

  const filledByWebsite = event()
  await buyOnWebsite(filledByWebsite.id)
  await expectError(await send(filledByWebsite.id, validSale), 409, 'sold_out')

  const sale = event()
  const result = await send(sale.id, validSale)
  assert.equal(result.status, 202)
  const ticket = await result.json()
  assert.deepEqual(Object.keys(ticket).sort(), ['code', 'status', 'ticketId'])
  assert.ok(ticket.ticketId && ticket.code)
  assert.equal(ticket.status, 'pending')
  assert.equal(db.prepare('SELECT participant_id FROM tickets WHERE id = ?').get(ticket.ticketId).participant_id, null)
  await expectError(await send(sale.id, validSale), 409, 'sold_out')
})

test('F04-C4: a consulta inclui os dois canais, expõe checkedIn booleano e retorna 404 para id ausente', async t => {
  const { api, db, event, purchases, buyOnWebsite } = await setup(t)
  const published = event({ capacity: 2 })
  const fromWebsite = await buyOnWebsite(published.id)
  const fromPartner = await (await api(`/events/${published.id}/purchases`, { body: JSON.stringify(validSale) })).json()
  purchases.settle(Date.now() + 5000)

  const lookup = async id => {
    const result = await api(`/tickets/${id}`)
    assert.equal(result.status, 200)
    return result.json()
  }
  const expected = (id, code, checkedIn) => ({ ticketId: id, code, eventId: published.id, status: 'confirmed', checkedIn })
  assert.deepEqual(await lookup(fromWebsite.id), expected(fromWebsite.id, fromWebsite.code, false))
  db.prepare('UPDATE tickets SET checked_in = 1 WHERE id = ?').run(fromPartner.ticketId)
  assert.deepEqual(await lookup(fromPartner.ticketId), expected(fromPartner.ticketId, fromPartner.code, true))
  await expectError(await api('/tickets/ticket-ausente'), 404, 'ticket_not_found')
})
