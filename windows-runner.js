// Adapted from dsh-plugin-multi-root-workspace, Copyright (c) 2026 Cherry Chen, MIT.
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, win32 } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseWindowsProfile } from './windows-profile.js'

export function randomWriteSid() {
  const bytes = randomBytes(16)
  return `S-1-4-${[0, 4, 8, 12].map(offset => (bytes.readUInt32LE(offset) & 0x3fffffff) + 1).join('-')}-2`
}

// The seam owns its private temp grant; standalone invocations own both temp and grant.
export async function runProfile(profile, command, api, ops) {
  const roots = [...new Set([profile.workspace, ...profile.roots])]
  const seamManaged = profile.writeSid !== undefined
  if (seamManaged && (profile.writeSid !== api.workspaceWriteSid(profile.workspace) || profile.tempWriteSid !== api.tempWriteSid(profile.temp))) throw new Error('upstream capability SIDs do not match their paths')
  for (const root of roots) api.assertTempRootOutsideWorkspace(root, profile.temp)
  ops.verify(roots, profile.temp)
  let ownedTemp, rootGrant, tempGrant, sandbox, initialized = false
  let result, failure
  const cleanupFailures = []
  try {
    const temp = seamManaged ? profile.temp : (ownedTemp = ops.makeTemp(profile.temp))
    const tempSid = seamManaged ? profile.tempWriteSid : api.tempWriteSid(temp)
    const writeSid = randomWriteSid()
    rootGrant = api.AclWriteGrant.create(writeSid)
    for (const root of roots) rootGrant.add(root, false)
    if (!seamManaged) {
      tempGrant = api.AclWriteGrant.create(tempSid)
      tempGrant.add(temp, false)
    }
    sandbox = new api.AclSandbox({ writableDirs: roots, tempDir: temp, writeSid, tempWriteSid: tempSid, mode: 'workspace-write', manageDacls: false })
    await sandbox.init()
    initialized = true
    ops.verify(roots, profile.temp)
    ops.setTemp(temp)
    const child = sandbox.spawn({ command: command[0], args: command.slice(1), stdio: 'inherit', ...(ops.control ? { controlFileDescriptor: 7 } : {}) })
    let closeFailure
    if (ops.control) try { ops.closeControl() } catch (error) { closeFailure = error }
    try { result = (await child.wait()).exitCode } catch (error) {
      if (closeFailure) throw new AggregateError([closeFailure, error], 'control close and child wait failed')
      throw error
    }
    if (closeFailure) throw closeFailure
  } catch (error) { failure = error }
  // Dispose every successfully-created resource even if another cleanup fails.
  for (const dispose of [
    () => { if (initialized) sandbox.dispose() },
    () => { if (tempGrant) tempGrant.dispose() },
    () => { if (rootGrant) rootGrant.dispose() },
    () => { if (ownedTemp !== undefined) ops.removeTemp(ownedTemp) },
  ]) try { dispose() } catch (error) { cleanupFailures.push(error) }
  if (cleanupFailures.length) throw new AggregateError([...(failure ? [failure] : []), ...cleanupFailures], 'cleanup failed')
  if (failure) throw failure
  return result
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Windows ACL runner requires Windows')
  const raw = process.argv.slice(2), separator = raw.indexOf('--')
  if (separator < 0 || !raw[separator + 1]) throw new Error('missing command after --')
  const profile = parseWindowsProfile(raw.slice(0, separator), true)
  if (!win32.isAbsolute(profile.upstreamRunner) || !existsSync(profile.upstreamRunner) || !statSync(profile.upstreamRunner).isFile()) throw new Error('invalid upstream runner')
  const entry = createRequire(profile.upstreamRunner).resolve('@deepseek-ai/dsh-sandbox-windows-acl')
  const api = await import(pathToFileURL(entry).href)
  process.on('SIGINT', () => {})
  return runProfile(profile, raw.slice(separator + 1), api, {
    verify(roots, temp) {
      for (const root of roots) {
        if (!/^[a-z]:[\\/]/i.test(root) || /[\x00-\x1f\x7f]/.test(root) || !statSync(root).isDirectory() || realpathSync.native(root).toLowerCase() !== win32.resolve(root).toLowerCase()) throw new Error(`invalid or redirected root: ${root}`)
      }
      if (!statSync(temp).isDirectory()) throw new Error('invalid temp directory')
    },
    makeTemp: root => mkdtempSync(join(root, 'dsh-multi-root-')),
    removeTemp: temp => rmSync(temp, { recursive: true, force: true }),
    setTemp(temp) { process.env.TMP = temp; process.env.TEMP = temp },
    control: process.env.DSH_SUBPROCESS_CONTROL === 'pipe',
    closeControl: () => closeSync(7),
  })
}

function describe(error) {
  const message = error instanceof Error ? error.message : String(error)
  return error instanceof AggregateError ? `${message}: ${error.errors.map(describe).join('; ')}` : message
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().then(code => { process.exitCode = code }, error => {
    process.stderr.write(`windows-acl-run: ${describe(error)}\n`)
    process.exitCode = 127
  })
}
