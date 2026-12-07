import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { createAuth, seedAccounts } from '../src/auth.mjs'
import { openDatabase } from '../src/db.mjs'
import { createRouter, json, serve } from '../src/http.mjs'
import { errorPage } from '../src/view.mjs'

async function setup(t) {
  const db = openDatabase(':memory:')
  const auth = createAuth(db)
  const router = createRouter()
  auth.registerRoutes(router)
  router.add('GET', '/test/session', ({ user }) => json(user))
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
  const get = (path, cookie = '') => fetch(endpoint + path, { headers: { Cookie: cookie } })
  const post = (path, fields = {}, cookie = '') => fetch(endpoint + path, {
    method: 'POST', body: new URLSearchParams(fields), headers: { Cookie: cookie }, redirect: 'manual',
  })
  return { db, auth, get, post }
}

function assertSessionCookie(response, maxAge) {
  const cookie = response.headers.get('set-cookie')
  assert.match(cookie, /^catraca_session=/)
  assert.match(cookie, /; Path=\/; HttpOnly; SameSite=Lax; Max-Age=/)
  if (maxAge !== undefined) assert.match(cookie, new RegExp(`Max-Age=${maxAge}$`))
  return cookie.split(';')[0]
}

test('F01-C1: formulário público cria e autentica um participante', async t => {
  const { get, post } = await setup(t)
  const form = await get('/cadastro')
  assert.equal(form.status, 200)
  assert.match(await form.text(), /<form method="post" action="\/cadastro"/)

  const response = await post('/cadastro', { name: 'Ana Silva', email: 'Ana@example.test', password: 'Catraca-123' })
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('location'), '/')
  const account = await (await get('/test/session', assertSessionCookie(response))).json()
  assert.equal(typeof account.id, 'string')
  assert.deepEqual(account, { id: account.id, name: 'Ana Silva', email: 'ana@example.test', role: 'participant' })
})

test('F01-C2: login e logout permitem entrar novamente na conta', async t => {
  const { get, post } = await setup(t)
  const fields = { name: 'Rui', email: 'rui@example.test', password: 'Catraca-123' }
  const signup = await post('/cadastro', fields)
  const cookie = assertSessionCookie(signup)
  const original = await (await get('/test/session', cookie)).json()

  const logout = await post('/sair', {}, cookie)
  assert.equal(logout.status, 303)
  assert.equal(logout.headers.get('location'), '/')
  assert.equal(assertSessionCookie(logout, 0), 'catraca_session=')
  assert.equal(await (await get('/test/session', cookie)).json(), null)

  const form = await get('/entrar')
  assert.match(await form.text(), /<form method="post" action="\/entrar"/)
  const login = await post('/entrar', { email: fields.email, password: fields.password })
  assert.equal(login.status, 303)
  assert.equal(login.headers.get('location'), '/')
  assert.deepEqual(await (await get('/test/session', assertSessionCookie(login))).json(), original)
})

test('F01-C3: seed é idempotente e as três contas conseguem entrar', async t => {
  const { db, auth, get, post } = await setup(t)
  auth.seed()
  const firstSeed = db.prepare('SELECT id, email, role, password_hash FROM users ORDER BY id').all()
  auth.seed()
  assert.deepEqual(db.prepare('SELECT id, email, role, password_hash FROM users ORDER BY id').all(), firstSeed)
  assert.equal(firstSeed.length, 3)

  for (const { password, ...expected } of Object.values(seedAccounts)) {
    const login = await post('/entrar', { email: expected.email, password })
    assert.equal(login.status, 303)
    assert.equal(login.headers.get('location'), expected.role === 'organizer' ? '/organizador' : '/')
    assert.deepEqual(await (await get('/test/session', assertSessionCookie(login))).json(), expected)
  }
})
