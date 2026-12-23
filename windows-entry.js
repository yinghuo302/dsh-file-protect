// Dedicated entry: always run, including when launched through a symlink.
import { main } from './windows-runner.js'

main().then(code => { process.exitCode = code }, error => {
  process.stderr.write(`windows-acl-run: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 127
})
