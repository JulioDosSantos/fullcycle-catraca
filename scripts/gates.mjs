import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const list = directory => readdirSync(directory, { recursive: true })
  .filter(file => file.endsWith('.mjs')).map(file => join(directory, file))

let failed = false
for (const file of [...list('src'), ...list('scripts'), ...list('test')]) {
  const syntax = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' })
  failed ||= syntax.status !== 0
}
const tests = spawnSync(process.execPath, ['--test', ...list('test').filter(file => file.endsWith('.test.mjs'))], {
  stdio: 'inherit',
})
process.exitCode = failed || tests.status !== 0 ? 1 : 0
