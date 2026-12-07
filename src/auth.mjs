import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { transaction } from './db.mjs'
import { formBody, redirect } from './http.mjs'
import { escapeHtml, page } from './view.mjs'

const cookieName = 'catraca_session'
const sessionSeconds = 7 * 24 * 60 * 60
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

export const seedAccounts = Object.freeze({
  organizerA: Object.freeze({ id: 'organizer-a', name: 'Organizador A', email: 'organizador.a@catraca.test', password: 'CatracaDemo-A1', role: 'organizer' }),
  organizerB: Object.freeze({ id: 'organizer-b', name: 'Organizador B', email: 'organizador.b@catraca.test', password: 'CatracaDemo-B1', role: 'organizer' }),
  participant: Object.freeze({ id: 'participant-demo', name: 'Participante da seed', email: 'participante@catraca.test', password: 'CatracaDemo-P1', role: 'participant' }),
})

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}

function verifies(password, storedHash) {
  const [salt, hash] = storedHash.split(':')
  const expected = Buffer.from(hash, 'hex')
  return timingSafeEqual(expected, scryptSync(password, salt, expected.length))
}

const dummyPasswordHash = hashPassword(randomBytes(32).toString('hex'))

function sessionHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

function sessionToken(req) {
  const field = (req.headers.cookie ?? '').split(';').map(entry => entry.trim())
    .find(entry => entry.startsWith(`${cookieName}=`))
  const token = field?.slice(cookieName.length + 1)
  return /^[0-9a-f]{64}$/.test(token ?? '') ? token : null
}

function sessionCookie(req, token, maxAge) {
  const secure = req.socket?.encrypted ? '; Secure' : ''
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`
}

function accountForm(kind, user, { error = '', values = {}, status = 200 } = {}) {
  const signup = kind === 'signup'
  const title = signup ? 'Criar conta' : 'Entrar'
  const action = signup ? '/cadastro' : '/entrar'
  const contextLink = signup
    ? '<p>Já tem conta? <a href="/entrar">Entrar</a></p>'
    : '<p>Primeira vez? <a href="/cadastro">Criar conta</a></p>'
  return page(title, `<section class="panel form-panel">
  <h1>${title}</h1>
  ${error ? `<p class="notice error" role="alert">${escapeHtml(error)}</p>` : ''}
  <form method="post" action="${action}" class="stack">
    ${signup ? `<label>Nome<input name="name" autocomplete="name" maxlength="120" value="${escapeHtml(values.name)}" required></label>` : ''}
    <label>E-mail<input name="email" type="email" autocomplete="email" maxlength="254" value="${escapeHtml(values.email)}" required></label>
    <label>Senha<input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" ${signup ? 'minlength="8" ' : ''}maxlength="256" required></label>
    <button>${title}</button>
  </form>
  ${contextLink}
</section>`, user, status)
}

export function createAuth(db) {
  const publicAccount = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?')
  const accountByEmail = db.prepare('SELECT id, name, email, role, password_hash FROM users WHERE email = ?')
  const accountExists = db.prepare('SELECT 1 FROM users WHERE email = ?')
  const insertAccount = db.prepare(`
    INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(email) DO NOTHING
  `)
  const accountForSession = db.prepare(`
    SELECT users.id, users.name, users.email, users.role FROM sessions
    JOIN users ON users.id = sessions.user_id WHERE sessions.id = ? AND sessions.expires_at > ?
  `)
  const insertSession = db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id = ?')
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?')

  function seed() {
    transaction(db, () => {
      for (const { id, name, email, password, role } of Object.values(seedAccounts)) {
        if (!accountExists.get(email)) insertAccount.run(id, name, email, hashPassword(password), role)
      }
    })
  }

  function authenticate(req) {
    const token = sessionToken(req)
    return token ? accountForSession.get(sessionHash(token), Date.now()) ?? null : null
  }

  function replaceSession(req, user) {
    const token = randomBytes(32).toString('hex')
    const now = Date.now()
    const previous = sessionToken(req)
    transaction(db, () => {
      if (previous) deleteSession.run(sessionHash(previous))
      deleteExpiredSessions.run(now)
      insertSession.run(sessionHash(token), user.id, now + sessionSeconds * 1000)
    })
    return redirect(user.role === 'organizer' ? '/organizador' : '/', {
      'Set-Cookie': sessionCookie(req, token, sessionSeconds),
      'Cache-Control': 'no-store',
    })
  }

  function registerRoutes(router) {
    router.add('GET', '/cadastro', ({ user }) => accountForm('signup', user))
    router.add('GET', '/entrar', ({ user }) => accountForm('signin', user))

    router.add('POST', '/cadastro', async ({ req, user }) => {
      const data = await formBody(req)
      const name = (data.name ?? '').trim()
      const email = (data.email ?? '').trim().toLowerCase()
      const password = data.password ?? ''
      const values = { name, email }
      if (!name || name.length > 120 || email.length > 254 || !emailPattern.test(email) || password.length < 8 || password.length > 256) {
        return accountForm('signup', user, { status: 422, error: 'Informe nome, e-mail válido e uma senha de 8 a 256 caracteres.', values })
      }
      const id = randomUUID()
      if (!insertAccount.run(id, name, email, hashPassword(password), 'participant').changes) {
        return accountForm('signup', user, { status: 409, error: 'Já existe uma conta com esse e-mail.', values })
      }
      return replaceSession(req, publicAccount.get(id))
    })

    router.add('POST', '/entrar', async ({ req, user }) => {
      const data = await formBody(req)
      const email = (data.email ?? '').trim().toLowerCase()
      const password = data.password ?? ''
      const account = accountByEmail.get(email)
      const validPassword = password.length <= 256 && verifies(password, account?.password_hash ?? dummyPasswordHash)
      if (!account || !validPassword) {
        return accountForm('signin', user, { status: 401, error: 'E-mail ou senha incorretos.', values: { email } })
      }
      return replaceSession(req, account)
    })

    router.add('POST', '/sair', ({ req }) => {
      const token = sessionToken(req)
      if (token) deleteSession.run(sessionHash(token))
      return redirect('/', { 'Set-Cookie': sessionCookie(req, '', 0), 'Cache-Control': 'no-store' })
    })
  }

  return { authenticate, seed, registerRoutes }
}
