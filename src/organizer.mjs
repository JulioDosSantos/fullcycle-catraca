import { transaction } from './db.mjs'
import { formBody, HttpError, redirect } from './http.mjs'
import { dateLabel, escapeHtml, money, page } from './view.mjs'

const section = '/organizador'
const eventRoute = `${section}/eventos/:id`
const statusLabels = { draft: 'Rascunho', published: 'Publicado', cancelled: 'Cancelado' }
const checkInMessages = new Map([
  ['invalid', 'Ingresso inválido para este evento'],
  ['cancelled', 'Evento cancelado'],
  ['unconfirmed', 'Ingresso não confirmado'],
  ['used', 'Ingresso já utilizado'],
  ['admitted', 'Entrada liberada'],
])

const managementPath = id => `${section}/eventos/${encodeURIComponent(id)}`

function requireOrganizer(user) {
  if (user?.role !== 'organizer') {
    throw new HttpError(403, 'organizer_required', 'Área exclusiva para organizadores')
  }
}

function priceCents(value) {
  const amount = /^([0-9]+)(?:[.,]([0-9]{1,2}))?$/.exec(value?.trim() ?? '')
  if (!amount) return NaN
  return Number(amount[1]) * 100 + Number((amount[2] ?? '').padEnd(2, '0'))
}

function eventInput(values) {
  return {
    name: values.name,
    startsAt: values.startsAt,
    venue: values.venue,
    capacity: Number(values.capacity),
    priceCents: priceCents(values.price),
  }
}

function eventForm(action, submit, values = {}) {
  return `<form method="post" action="${action}">
    <label>Nome <input name="name" value="${escapeHtml(values.name)}" required></label>
    <label>Data e hora de início (UTC) <input type="datetime-local" name="startsAt" step="1" value="${escapeHtml(values.startsAt)}" required></label>
    <label>Local <input name="venue" value="${escapeHtml(values.venue)}" required></label>
    <label>Lotação <input type="number" name="capacity" min="1" step="1" value="${escapeHtml(values.capacity)}" required></label>
    <label>Preço (R$) <input name="price" inputmode="decimal" value="${escapeHtml(values.price)}" required></label>
    <button type="submit">${submit}</button>
  </form>`
}

function formValues(event) {
  return {
    name: event.name,
    startsAt: event.starts_at.slice(0, 19),
    venue: event.venue,
    capacity: event.capacity,
    price: (event.price_cents / 100).toFixed(2).replace('.', ','),
  }
}

function organizerPage(user, events, error = '', values = {}) {
  const list = events.map(event => `<article class="card">
    <h3><a href="${managementPath(event.id)}">${escapeHtml(event.name)}</a></h3>
    <p>${dateLabel(event.starts_at)} · ${escapeHtml(event.venue)}</p>
    <p><span class="badge">${statusLabels[event.status]}</span></p>
  </article>`).join('')
  const owned = list ? `<div class="grid">${list}</div>` : '<p>Você ainda não criou eventos.</p>'
  return page('Área do organizador', `
    <section class="hero"><h1>Área do organizador</h1></section>
    <section class="panel"><h2>Meus eventos</h2>${owned}</section>
    <section class="panel"><h2>Novo evento</h2>
      ${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}
      ${eventForm(section, 'Criar evento', values)}
    </section>`, user, error ? 422 : 200)
}

function metricsPanel(metrics, available) {
  const items = [
    ['confirmed', 'Confirmados', metrics.confirmed],
    ['pending', 'Pendentes', metrics.pending],
    ['checkedIn', 'Check-ins', metrics.checkedIn],
    ['available', 'Vagas disponíveis', available],
    ['revenue', 'Receita', money(metrics.revenue)],
    ['refunded', 'Estornados', metrics.refunded],
  ]
  const details = items.map(([key, label, value]) =>
    `<div><dt>${label}</dt><dd data-metric="${key}">${value}</dd></div>`).join('')
  return `<section class="panel"><h2>Painel do evento</h2><dl class="metrics">${details}</dl></section>`
}

function managementPage(user, event, metrics, { result, error, values } = {}) {
  const path = managementPath(event.id)
  const feedback = result ? `<p role="status">${result}</p>` : ''
  let actions
  if (event.status === 'cancelled') {
    actions = '<section class="panel"><h2>Check-in</h2><p>Evento cancelado</p></section>'
  } else {
    const lifecycle = event.status === 'draft'
      ? `<form method="post" action="${path}/publicar"><button type="submit">Publicar</button></form>`
      : `<form method="post" action="${path}/cancelar"><p>O cancelamento é definitivo.</p>
          <button type="submit" class="danger">Cancelar evento</button></form>`
    actions = `<div class="grid">
      <section class="panel"><h2>Editar evento</h2>
        ${error ? `<p role="alert">${escapeHtml(error)}</p>` : ''}
        ${eventForm(`${path}/editar`, 'Salvar alterações', values ?? formValues(event))}
      </section>
      <section class="panel"><h2>Check-in</h2>${feedback}
        <form method="post" action="${path}/check-in">
          <label>Código do ingresso <input name="code"></label>
          <button type="submit">Validar ingresso</button>
        </form><hr>${lifecycle}
      </section>
    </div>`
  }
  const details = `<section class="hero">
    <a href="${section}">Meus eventos</a>
    <h1>${escapeHtml(event.name)}</h1>
    <p>${dateLabel(event.starts_at)} · ${escapeHtml(event.venue)}</p>
    <p><span class="badge">${statusLabels[event.status]}</span></p>
  </section>${metricsPanel(metrics, event.available_seats)}${actions}`
  return page(event.name, details, user, error ? 422 : 200)
}

export function registerOrganizerRoutes(router, { db, events }) {
  const metrics = db.prepare(`SELECT
    COUNT(*) FILTER (WHERE status = 'confirmed') AS confirmed,
    COUNT(*) FILTER (WHERE status = 'pending') AS pending,
    COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in = 1) AS checkedIn,
    COALESCE(SUM(price_cents) FILTER (WHERE status = 'confirmed'), 0) AS revenue,
    COUNT(*) FILTER (WHERE status = 'refunded') AS refunded
    FROM tickets WHERE event_id = ?`)
  const invitation = db.prepare('SELECT id, status, checked_in FROM tickets WHERE event_id = ? AND code = ?')
  const admit = db.prepare('UPDATE tickets SET checked_in = 1 WHERE id = ?')
  const cancelEvent = db.prepare("UPDATE events SET status = 'cancelled' WHERE id = ? AND organizer_id = ?")
  const cancelTickets = db.prepare(`UPDATE tickets
    SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
    WHERE event_id = ? AND status IN ('confirmed', 'pending')`)

  function owned(user, id) {
    const event = events.findOwned(user.id, id)
    if (!event) throw new HttpError(404, 'event_not_found', 'Evento não encontrado')
    return event
  }

  router.add('GET', section, ({ user }) => {
    requireOrganizer(user)
    return organizerPage(user, events.listOwned(user.id))
  })

  router.add('POST', section, async ({ req, user }) => {
    requireOrganizer(user)
    const values = await formBody(req)
    try {
      const event = events.create(user.id, eventInput(values))
      return redirect(managementPath(event.id))
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 422) throw error
      return organizerPage(user, events.listOwned(user.id), error.message, values)
    }
  })

  router.add('GET', eventRoute, ({ url, user, params }) => {
    requireOrganizer(user)
    const event = owned(user, params.id)
    const result = checkInMessages.get(url.searchParams.get('check-in'))
    return managementPage(user, event, metrics.get(event.id), { result })
  })

  router.add('POST', `${eventRoute}/editar`, async ({ req, user, params }) => {
    requireOrganizer(user)
    const values = await formBody(req)
    try {
      events.update(user.id, params.id, eventInput(values))
      return redirect(managementPath(params.id))
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 422) throw error
      const event = owned(user, params.id)
      return managementPage(user, event, metrics.get(event.id), { error: error.message, values })
    }
  })

  router.add('POST', `${eventRoute}/publicar`, ({ user, params }) => {
    requireOrganizer(user)
    events.publish(user.id, params.id)
    return redirect(managementPath(params.id))
  })

  router.add('POST', `${eventRoute}/cancelar`, ({ user, params }) => {
    requireOrganizer(user)
    transaction(db, () => {
      const event = owned(user, params.id)
      if (event.status === 'cancelled') throw new HttpError(409, 'event_cancelled', 'Evento cancelado')
      if (event.status !== 'published') {
        throw new HttpError(409, 'event_not_published', 'Somente eventos publicados podem ser cancelados')
      }
      cancelEvent.run(event.id, user.id)
      cancelTickets.run(event.id)
    })
    return redirect(managementPath(params.id))
  })

  router.add('POST', `${eventRoute}/check-in`, async ({ req, user, params }) => {
    requireOrganizer(user)
    const { code } = await formBody(req)
    const result = transaction(db, () => {
      const event = owned(user, params.id)
      const ticket = invitation.get(event.id, code?.trim().toUpperCase() ?? '')
      if (!ticket) return 'invalid'
      if (event.status === 'cancelled') return 'cancelled'
      if (ticket.status !== 'confirmed') return 'unconfirmed'
      if (ticket.checked_in) return 'used'
      admit.run(ticket.id)
      return 'admitted'
    })
    return redirect(`${managementPath(params.id)}?check-in=${result}`)
  })
}
