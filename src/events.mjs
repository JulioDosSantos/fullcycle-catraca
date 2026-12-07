import { randomUUID } from 'node:crypto'
import { transaction } from './db.mjs'
import { HttpError } from './http.mjs'
import { dateLabel, escapeHtml, money, page } from './view.mjs'

const eventRows = `
  SELECT e.*, (
    SELECT COUNT(*) FROM tickets t
    WHERE t.event_id = e.id AND t.status IN ('pending', 'confirmed')
  ) AS occupied
  FROM events e
`

const isoDateTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/

function futureDate(value) {
  if (typeof value === 'string' && isoDateTime.test(value)) {
    const day = value.slice(0, 10)
    const calendar = new Date(`${day}T00:00:00Z`)
    const instant = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`)
    if (Number.isFinite(instant) && !Number.isNaN(calendar.valueOf()) &&
        calendar.toISOString().slice(0, 10) === day && instant > Date.now()) {
      return new Date(instant).toISOString()
    }
  }
  throw new HttpError(422, 'invalid_event', 'A data de início deve estar no futuro')
}

function eventInput(input) {
  const { name, startsAt, venue, capacity, priceCents } = input ?? {}
  if (typeof name !== 'string' || !name.trim() || typeof venue !== 'string' || !venue.trim()) {
    throw new HttpError(422, 'invalid_event', 'Preencha o nome e o local do evento')
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    throw new HttpError(422, 'invalid_event', 'A lotação deve ser um inteiro maior ou igual a 1')
  }
  if (!Number.isSafeInteger(priceCents) || priceCents < 1) {
    throw new HttpError(422, 'invalid_event', 'O preço deve ser maior que zero')
  }
  return [name.trim(), futureDate(startsAt), venue.trim(), capacity, priceCents]
}

function withAvailability(row) {
  if (!row) return undefined
  return { ...row, available_seats: row.status === 'cancelled' ? 0 : row.capacity - row.occupied }
}

function soldOrPurchase(event, user) {
  if (event.available_seats === 0) return '<p class="badge">Ingressos esgotados</p>'
  if (!user) return '<a class="button" href="/entrar">Entrar para comprar</a>'
  if (user.role !== 'participant') return ''
  return `<form class="purchase-form" method="post" action="/comprar/${encodeURIComponent(event.id)}">
    <label>Número do cartão <input name="cardNumber" inputmode="numeric" pattern="[0-9]{16}" maxlength="16" required></label>
    <button type="submit">Comprar ingresso</button>
  </form>`
}

function eventCard(event, user) {
  const seats = event.available_seats === 1 ? '1 vaga disponível' : `${event.available_seats} vagas disponíveis`
  return `<article class="panel event-card">
    <h2>${escapeHtml(event.name)}</h2>
    <p><time datetime="${escapeHtml(event.starts_at)}">${dateLabel(event.starts_at)}</time> · ${escapeHtml(event.venue)}</p>
    <p class="event-meta"><strong>${money(event.price_cents)}</strong> · ${seats}</p>
    ${soldOrPurchase(event, user)}
  </article>`
}

export function createEvents(db) {
  const publicList = db.prepare(`${eventRows} WHERE e.status = 'published' ORDER BY e.starts_at, e.id`)
  const publicEvent = db.prepare(`${eventRows} WHERE e.status = 'published' AND e.id = ?`)
  const ownedList = db.prepare(`${eventRows} WHERE e.organizer_id = ? ORDER BY e.starts_at, e.id`)
  const ownedEvent = db.prepare(`${eventRows} WHERE e.organizer_id = ? AND e.id = ?`)
  const insert = db.prepare(`INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
  const edit = db.prepare(`UPDATE events SET name = ?, starts_at = ?, venue = ?, capacity = ?, price_cents = ?
    WHERE organizer_id = ? AND id = ?`)
  const publishDraft = db.prepare("UPDATE events SET status = 'published' WHERE organizer_id = ? AND id = ? AND status = 'draft'")

  const listPublic = () => publicList.all().map(withAvailability)
  const findOwned = (ownerId, id) => withAvailability(ownedEvent.get(ownerId, id))
  const editable = (ownerId, id) => {
    const event = findOwned(ownerId, id)
    if (!event) throw new HttpError(404, 'event_not_found', 'Evento não encontrado')
    if (event.status === 'cancelled') throw new HttpError(409, 'event_cancelled', 'Evento cancelado')
    return event
  }

  return {
    listPublic,
    findPublic(id) { return withAvailability(publicEvent.get(id)) },
    listOwned(ownerId) { return ownedList.all(ownerId).map(withAvailability) },
    findOwned,
    create(ownerId, input) {
      const id = randomUUID()
      insert.run(id, ownerId, ...eventInput(input))
      return findOwned(ownerId, id)
    },
    update(ownerId, id, input) {
      return transaction(db, () => {
        const event = editable(ownerId, id)
        const values = eventInput(input)
        if (input.capacity < event.occupied) {
          throw new HttpError(422, 'capacity_below_occupied', 'A lotação não pode ser menor que as vagas ocupadas')
        }
        edit.run(...values, ownerId, id)
        return findOwned(ownerId, id)
      })
    },
    publish(ownerId, id) {
      return transaction(db, () => {
        editable(ownerId, id)
        publishDraft.run(ownerId, id)
        return findOwned(ownerId, id)
      })
    },
    registerRoutes(router) {
      router.add('GET', '/', ({ user }) => {
        const events = listPublic()
        const content = events.length
          ? `<section class="event-grid" aria-label="Eventos disponíveis">${events.map(event => eventCard(event, user)).join('')}</section>`
          : '<p class="panel">Nenhum evento disponível no momento.</p>'
        return page('Vitrine', `<section class="hero"><h1>Vitrine de eventos</h1></section>${content}`, user)
      })
    },
  }
}
