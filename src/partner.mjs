import { createHash, timingSafeEqual } from 'node:crypto'
import { HttpError, json, jsonBody } from './http.mjs'

const prefix = '/api/partner'
const localPart = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i
const domainLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i

function validEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || /\s/u.test(value)) return false
  const parts = value.split('@')
  if (parts.length !== 2) return false
  const [name, domain] = parts
  const labels = domain.split('.')
  return name.length <= 64 && localPart.test(name) && labels.length >= 2 && labels.every(label => domainLabel.test(label))
}

const digestKey = value => createHash('sha256').update(value).digest()

export function registerPartnerRoutes(router, { events, purchases, key }) {
  if (typeof key !== 'string' || !key.length) throw new TypeError('A API de parceiros precisa de uma chave de configuração')
  const expectedKey = digestKey(key)

  function protectedRoute(handler) {
    return context => {
      const suppliedKey = context.req.headers['x-api-key']
      if (typeof suppliedKey !== 'string' || !timingSafeEqual(digestKey(suppliedKey), expectedKey)) {
        throw new HttpError(401, 'unauthorized')
      }
      return handler(context)
    }
  }

  router.add('GET', `${prefix}/events`, protectedRoute(() => {
    const list = events.listPublic().map(event => ({
      id: event.id,
      name: event.name,
      startsAt: event.starts_at,
      priceCents: event.price_cents,
      availableSeats: event.available_seats,
    }))
    return json(list)
  }))

  router.add('POST', `${prefix}/events/:eventId/purchases`, protectedRoute(async ({ req, params }) => {
    const { buyerEmail, cardNumber } = await jsonBody(req)
    if (!validEmail(buyerEmail)) throw new HttpError(422, 'invalid_request')
    const ticket = purchases.buy({ eventId: params.eventId, participantId: null, buyerEmail, cardNumber })
    return json({ ticketId: ticket.id, code: ticket.code, status: ticket.status }, 202)
  }))

  router.add('GET', `${prefix}/tickets/:ticketId`, protectedRoute(({ params }) => {
    const ticket = purchases.find(params.ticketId)
    if (!ticket) throw new HttpError(404, 'ticket_not_found')
    return json({
      ticketId: ticket.id,
      code: ticket.code,
      eventId: ticket.event_id,
      status: ticket.status,
      checkedIn: ticket.checked_in === 1,
    })
  }))
}
