import { randomBytes, randomUUID } from 'node:crypto'
import { transaction } from './db.mjs'
import { formBody, HttpError, redirect } from './http.mjs'
import { escapeHtml, page } from './view.mjs'

const ticketColumns = 'id, code, event_id, participant_id, price_cents, status, checked_in'
const ticketLabels = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
}

function requireParticipant(user) {
  if (user?.role !== 'participant') {
    throw new HttpError(403, 'participant_required', 'Área exclusiva para participantes')
  }
}

function historyPage(user, tickets) {
  const items = tickets.map(ticket => `
    <article class="card">
      <h2>${escapeHtml(ticket.event_name)}</h2>
      <p><span class="badge">${ticketLabels[ticket.status]}</span></p>
      <p>Código <code>${escapeHtml(ticket.code)}</code></p>
    </article>
  `).join('')
  const content = items
    ? `<div class="grid">${items}</div>`
    : '<p>Você ainda não comprou ingressos.</p><a href="/">Ver eventos</a>'
  return page('Meus ingressos', `<section class="panel"><h1>Meus ingressos</h1>${content}</section>`, user)
}

export function createPurchases(db, { fastMs = 2600, slowMs = 33000 } = {}) {
  const eligibleEvent = db.prepare(`
    SELECT e.capacity, e.price_cents,
      (SELECT COUNT(*) FROM tickets
        WHERE event_id = e.id AND status IN ('pending', 'confirmed')) AS occupied
    FROM events e
    WHERE e.id = ? AND e.status = 'published'
  `)
  const reserve = db.prepare(`
    INSERT INTO tickets
      (id, code, event_id, participant_id, buyer_email, price_cents, due_at, approval, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(code) DO NOTHING
    RETURNING ${ticketColumns}
  `)
  const findTicket = db.prepare(`SELECT ${ticketColumns} FROM tickets WHERE id = ?`)
  const pendingPayments = db.prepare(`
    UPDATE tickets
    SET status = CASE approval WHEN 1 THEN 'confirmed' ELSE 'declined' END
    WHERE status = 'pending' AND due_at <= ?
      AND EXISTS (SELECT 1 FROM events WHERE events.id = tickets.event_id AND events.status = 'published')
  `)
  const participantHistory = db.prepare(`
    SELECT tickets.code, tickets.status, events.name AS event_name
    FROM tickets JOIN events ON events.id = tickets.event_id
    WHERE tickets.participant_id = ?
    ORDER BY tickets.created_at DESC, tickets.id DESC
  `)

  function buy({ eventId, participantId = null, buyerEmail, cardNumber }) {
    if (typeof cardNumber !== 'string' || cardNumber.length !== 16 || /[^0-9]/u.test(cardNumber)) {
      throw new HttpError(422, 'invalid_request', 'Informe um cartão com 16 dígitos')
    }
    const ending = cardNumber.slice(-4)
    const approval = Number(ending === '0001' || ending === '0003')
    const delay = ending === '0003' || ending === '0004' ? slowMs : fastMs

    return transaction(db, () => {
      const event = eligibleEvent.get(eventId)
      if (!event) throw new HttpError(404, 'event_not_available', 'Evento indisponível para compra')
      if (event.occupied >= event.capacity) throw new HttpError(409, 'sold_out', 'Ingressos esgotados')

      const id = randomUUID()
      const createdAt = Date.now()
      for (let attempt = 0; attempt < 3; attempt++) {
        const code = randomBytes(6).toString('hex').toUpperCase()
        const ticket = reserve.get(
          id, code, eventId, participantId, buyerEmail, event.price_cents, createdAt + delay, approval, createdAt,
        )
        if (ticket) return ticket
      }
      throw new HttpError(503, 'ticket_code_unavailable', 'Tente comprar novamente')
    })
  }

  function registerRoutes(router) {
    router.add('POST', '/comprar/:eventId', async ({ req, user, params }) => {
      if (!user) return redirect('/entrar')
      requireParticipant(user)
      const { cardNumber } = await formBody(req)
      buy({ eventId: params.eventId, participantId: user.id, buyerEmail: user.email, cardNumber })
      return redirect('/meus-ingressos')
    })
    router.add('GET', '/meus-ingressos', ({ user }) => {
      if (!user) return redirect('/entrar')
      requireParticipant(user)
      return historyPage(user, participantHistory.all(user.id))
    })
  }

  return {
    buy,
    find: id => findTicket.get(id),
    settle: (now = Date.now()) => pendingPayments.run(now).changes,
    registerRoutes,
  }
}
