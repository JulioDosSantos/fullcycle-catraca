import { spawnSync } from 'node:child_process'

const compose = spawnSync('docker', ['compose', 'up', '--detach', '--build', '--wait'], { stdio: 'inherit' })
if (compose.error) console.error(compose.error.message)
if (compose.status === 0) {
  const port = process.env.CATRACA_HOST_PORT ?? 3011
  console.log(`Produto e API: http://127.0.0.1:${port}`)
}
process.exitCode = compose.status ?? 1
