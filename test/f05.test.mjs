import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAuth, seedAccounts } from '../src/auth.mjs'
import { openDatabase } from '../src/db.mjs'
import { createEvents } from '../src/events.mjs'
import { createRouter, serve } from '../src/http.mjs'
import { registerOrganizerRoutes } from '../src/organizer.mjs'
import { createPurchases } from '../src/purchases.mjs'
import { errorPage } from '../src/view.mjs'

async function fixture(context) {
  const db = openDatabase(':memory:')
  const auth = createAuth(db)
  const events = createEvents(db)
  const purchases = createPurchases(db, { fastMs: 5, slowMs: 30_000 })
  const router = createRouter()
  auth.seed()
  auth.registerRoutes(router)
  events.registerRoutes(router)
  purchases.registerRoutes(router)
  registerOrganizerRoutes(router, { db, events })
  const server = serve(router, auth.authenticate, errorPage)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  context.after(async () => {
    await new Promise(resolve => server.close(resolve))
    db.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const request = (path, cookie, fields) => fetch(base + path, {
    method: fields ? 'POST' : 'GET',
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
    body: fields ? new URLSearchParams(fields) : undefined,
  })
  const signIn = async role => {
    const { email, password } = seedAccounts[role]
    const response = await request('/entrar', undefined, { email, password })
    assert.equal(response.status, 303)
    return response.headers.get('set-cookie').split(';')[0]
  }
  return { db, events, purchases, request, signIn }
}

function fields(overrides = {}) {
  return {
    name: 'Workshop de música', startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 16),
    venue: 'Espaço do bairro', capacity: '4', price: '100,00', ...overrides,
  }
}

async function create(request, cookie, values = fields()) {
  const response = await request('/organizador', cookie, values)
  assert.equal(response.status, 303)
  const path = response.headers.get('location')
  assert.match(path, /^\/organizador\/eventos\/[a-f0-9-]+$/)
  return { path, id: path.split('/').at(-1) }
}

async function assertMetric(request, path, cookie, expected) {
  const body = await (await request(path, cookie)).text()
  for (const [key, value] of Object.entries(expected)) {
    assert.ok(body.includes(`data-metric="${key}">${value}</dd>`), `métrica ${key} deve ser ${value}`)
  }
  return body
}

test('F05-C1 manages a draft in a permanent URL and validates editable fields', async context => {
  const { request, signIn, events } = await fixture(context)
  const owner = await signIn('organizerA')
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 16)
  const rejected = await request('/organizador', owner, fields({ startsAt: yesterday }))
  assert.equal(rejected.status, 422)
  assert.match(await rejected.text(), /data de início deve estar no futuro/)
  const { path, id } = await create(request, owner)
  const draft = await (await request(path, owner)).text()
  assert.match(draft, /Rascunho/)
  assert.match(draft, /Publicar/)
  assert.match(draft, /Salvar alterações/)
  const { status } = await request(`${path}/editar`, owner, fields({ name: 'Workshop editado', price: '150.00' }))
  assert.equal(status, 303)
  assert.equal(events.findOwned(seedAccounts.organizerA.id, id).price_cents, 15_000)
  assert.equal((await request(`${path}/publicar`, owner, {})).status, 303)
  const published = await (await request(path, owner)).text()
  assert.match(published, /Workshop editado/)
  assert.match(published, /Publicado/)
  assert.match(published, /Validar ingresso/)
  assert.match(published, /Cancelar evento/)
})

test('F05-C2 and F05-C4 use the ticket purchase price and check-in status in the dashboard', async context => {
  const { request, signIn, purchases } = await fixture(context)
  const owner = await signIn('organizerA')
  const { path, id } = await create(request, owner)
  await request(`${path}/publicar`, owner, {})
  const first = purchases.buy({ eventId: id, participantId: seedAccounts.participant.id,
    buyerEmail: seedAccounts.participant.email, cardNumber: '4000000000000001' })
  await request(`${path}/editar`, owner, fields({ price: '150,00' }))
  purchases.buy({ eventId: id, buyerEmail: 'partner@example.com', cardNumber: '4000000000000001' })
  const declined = purchases.buy({ eventId: id, buyerEmail: 'declined@example.com', cardNumber: '4000000000000002' })
  purchases.settle(Date.now() + 100)
  await assertMetric(request, path, owner, { confirmed: 2, pending: 0, checkedIn: 0,
    available: 2, revenue: 'R$ 250,00', refunded: 0 })

  async function check(code) {
    const response = await request(`${path}/check-in`, owner, { code })
    assert.equal(response.status, 303)
    const next = response.headers.get('location')
    assert.ok(next.startsWith(`${path}?`))
    return (await request(next, owner)).text()
  }

  assert.match(await check(''), /Ingresso inválido para este evento/)
  assert.match(await check(declined.code), /Ingresso não confirmado/)
  assert.match(await check(first.code), /Entrada liberada/)
  assert.match(await check(first.code), /Ingresso já utilizado/)
  await assertMetric(request, path, owner, { checkedIn: 1, confirmed: 2, revenue: 'R$ 250,00' })
  assert.equal(purchases.find(first.id).status, 'confirmed')
  assert.equal(purchases.find(first.id).checked_in, 1)

  const inProgress = purchases.buy({ eventId: id, buyerEmail: 'slow@example.com', cardNumber: '4000000000000003' })
  assert.match(await check(inProgress.code), /Ingresso não confirmado/)
  const secondEvent = await create(request, owner, fields({ name: 'Outro workshop' }))
  await request(`${secondEvent.path}/publicar`, owner, {})
  const foreign = purchases.buy({ eventId: secondEvent.id, buyerEmail: 'other@example.com', cardNumber: '4000000000000001' })
  purchases.settle(Date.now() + 100)
  assert.match(await check(foreign.code), /Ingresso inválido para este evento/)
})

test('F05-C3 rejects late payment after cancelling seats from both channels', async context => {
  const { events, request, signIn, purchases } = await fixture(context)
  const owner = await signIn('organizerA')
  const { path, id } = await create(request, owner)
  assert.equal((await request(`${path}/cancelar`, owner, {})).status, 409)
  await request(`${path}/publicar`, owner, {})
  const pending = purchases.buy({ eventId: id, buyerEmail: 'late@example.com', cardNumber: '4000000000000003' })
  const confirmed = purchases.buy({ eventId: id, participantId: seedAccounts.participant.id,
    buyerEmail: seedAccounts.participant.email, cardNumber: '4000000000000001' })
  purchases.settle(Date.now() + 100)
  assert.equal((await request(`${path}/cancelar`, owner, {})).status, 303)
  assert.equal(purchases.find(pending.id).status, 'cancelled')
  assert.equal(purchases.find(confirmed.id).status, 'refunded')
  purchases.settle(Date.now() + 45_000)
  assert.equal(purchases.find(pending.id).status, 'cancelled')
  assert.equal(events.findPublic(id), undefined)
  assert.throws(() => purchases.buy({ eventId: id, buyerEmail: 'new@example.com', cardNumber: '4000000000000001' }),
    { code: 'event_not_available' })
  assert.equal((await request(`${path}/editar`, owner, fields())).status, 409)
  assert.equal((await request(`${path}/publicar`, owner, {})).status, 409)
  const page = await assertMetric(request, path, owner, { confirmed: 0, pending: 0, checkedIn: 0,
    available: 0, revenue: 'R$ 0,00', refunded: 1 })
  assert.match(page, /Evento cancelado/)
  assert.doesNotMatch(page, /Salvar alterações|Validar ingresso|Cancelar evento/)
  const previousCheckIn = await (await request(`${path}?check-in=admitted`, owner)).text()
  assert.match(previousCheckIn, /Evento cancelado/)
  assert.doesNotMatch(previousCheckIn, /Entrada liberada/)
})

test('F05-C5 keeps event details and actions in the organizer’s own area', async context => {
  const { request, signIn } = await fixture(context)
  const owner = await signIn('organizerA')
  const other = await signIn('organizerB')
  const participant = await signIn('participant')
  const event = await create(request, owner, fields({ name: 'Evento particular de A' }))
  const otherEvent = await create(request, other, fields({ name: 'Evento próprio de B' }))
  const index = await (await request('/organizador', other)).text()
  assert.match(index, /Evento próprio de B/)
  assert.doesNotMatch(index, /Evento particular de A/)
  assert.equal((await request(otherEvent.path, other)).status, 200)
  for (const [cookie, status] of [[other, 404], [participant, 403], [undefined, 403]]) {
    const denied = await request(event.path, cookie)
    assert.equal(denied.status, status)
    assert.doesNotMatch(await denied.text(), /Evento particular de A|data-metric/)
    for (const operation of ['editar', 'publicar', 'cancelar', 'check-in']) {
      assert.equal((await request(`${event.path}/${operation}`, cookie, fields())).status, status)
    }
  }
  assert.match(await (await request(event.path, owner)).text(), /Evento particular de A/)
})
