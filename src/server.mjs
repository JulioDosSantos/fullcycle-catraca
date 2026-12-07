import { readFileSync } from 'node:fs'
import { createAuth } from './auth.mjs'
import { openDatabase } from './db.mjs'
import { createEvents } from './events.mjs'
import { createRouter, json, serve } from './http.mjs'
import { registerOrganizerRoutes } from './organizer.mjs'
import { registerPartnerRoutes } from './partner.mjs'
import { createPurchases } from './purchases.mjs'
import { errorPage } from './view.mjs'

const db = openDatabase(process.env.CATRACA_DB ?? '.data/catraca.sqlite')
const router = createRouter()
const auth = createAuth(db)
const events = createEvents(db)
const purchases = createPurchases(db)
auth.seed()
auth.registerRoutes(router)
events.registerRoutes(router)
purchases.registerRoutes(router)
registerOrganizerRoutes(router, { db, events })
registerPartnerRoutes(router, { events, purchases, key: process.env.CATRACA_PARTNER_KEY ?? 'catraca-demo-partner-2026' })
const styles = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
router.add('GET', '/health', () => json({ status: 'ok' }))
router.add('GET', '/assets/style.css', () => new Response(styles, {
  headers: { 'Content-Type': 'text/css; charset=utf-8' },
}))

const server = serve(router, auth.authenticate, errorPage)
const settlement = setInterval(() => purchases.settle(), 100)
settlement.unref()
server.listen(Number(process.env.CATRACA_PORT ?? 3011), process.env.CATRACA_BIND ?? '127.0.0.1', () => {
  console.log(`Catraca ouvindo na porta ${server.address().port}`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    clearInterval(settlement)
    server.close(() => db.close())
  })
}
