import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
function run(command, cwd = '.') {
  const result = spawnSync('npm ' + command, { cwd, shell: true, stdio: 'inherit' })
  if (result.status !== 0) process.exit(result.status || 1)
}
for (const cwd of ['.', 'backend', 'frontend'])
  if (!existsSync(cwd + '/node_modules')) run('ci', cwd)
run('run migrate')
run('run seed')
run('run dev')
