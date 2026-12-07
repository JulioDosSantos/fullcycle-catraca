import { readFileSync } from 'node:fs'
import { openDatabase } from './db.mjs'
import { createRouter, json, serve } from './http.mjs'
import { errorPage } from './view.mjs'

const db = openDatabase(process.env.CATRACA_DB ?? '.data/catraca.sqlite')
const router = createRouter()
const styles = readFileSync(new URL('./style.css', import.meta.url), 'utf8')
router.add('GET', '/health', () => json({ status: 'ok' }))
router.add('GET', '/assets/style.css', () => new Response(styles, {
  headers: { 'Content-Type': 'text/css; charset=utf-8' },
}))

const server = serve(router, () => undefined, errorPage)
server.listen(Number(process.env.CATRACA_PORT ?? 3011), process.env.CATRACA_BIND ?? '127.0.0.1', () => {
  console.log(`Catraca ouvindo na porta ${server.address().port}`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()))
}
