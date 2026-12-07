import { spawnSync } from 'node:child_process'

const compose = spawnSync('docker', ['compose', 'down', '--remove-orphans'], { stdio: 'inherit' })
if (compose.error) console.error(compose.error.message)
process.exitCode = compose.status ?? 1
