// Adapted from dsh-plugin-multi-root-workspace, Copyright (c) 2026 Cherry Chen, MIT.
import { closeSync, existsSync, mkdtempSync, realpathSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseWindowsProfile, workspaceScopeSid } from './windows-profile.js'

function containsPath(parent, child) {
  const suffix = win32.relative(parent, child)
  return suffix === '' || (suffix !== '..' && !suffix.startsWith(`..${win32.sep}`) && !win32.isAbsolute(suffix))
}

export async function runProfile(profile, command, api, ops) {
  const roots = [...new Set([profile.workspace, ...profile.roots])]
  ops.verify(roots, profile.temp)
  if (profile.writeSid !== undefined && (profile.writeSid !== api.workspaceWriteSid(profile.workspace) || profile.tempWriteSid !== api.tempWriteSid(profile.temp))) throw new Error('upstream capability SIDs do not match their paths')
  const physicalTemp = ops.realpathTemp(profile.temp)
  for (const root of roots) {
    api.assertTempRootOutsideWorkspace(root, physicalTemp)
    if (containsPath(physicalTemp, root)) throw new Error('private temp directory must be disjoint from writable roots')
  }
  const seamManaged = profile.writeSid !== undefined
  const writeSid = workspaceScopeSid(roots)
  let sandbox, grant, temp, initialized = false
  try {
    if (seamManaged) {
      temp = profile.temp
      grant = api.AclWriteGrant.create(writeSid)
      for (const root of roots) grant.add(root, true)
    } else {
      temp = ops.makeTemp(profile.temp)
    }
    sandbox = new api.AclSandbox({
      writableDirs: roots,
      tempDir: temp,
      writeSid,
      tempWriteSid: seamManaged ? profile.tempWriteSid : api.tempWriteSid(temp),
      mode: 'workspace-write',
      ...(seamManaged ? { manageDacls: false } : {}),
    })
    await sandbox.init()
    initialized = true
    ops.verify(roots, profile.temp)
    ops.setTemp(temp)
    const child = sandbox.spawn({ command: command[0], args: command.slice(1), stdio: 'inherit', ...(ops.control ? { controlFileDescriptor: 7 } : {}) })
    let closeError
    if (ops.control) try { ops.closeControl() } catch (error) { closeError = error }
    let result
    try { result = await child.wait() } catch (error) {
      if (closeError) throw new AggregateError([closeError, error], 'control close and child wait failed')
      throw error
    }
    if (closeError) throw closeError
    return result.exitCode
  } finally {
    // Upstream keeps workspace ACEs standing and reports cleanup errors without masking the child result.
    try { if (initialized) sandbox.dispose() } catch (error) { ops.reportCleanup(error) }
    try { grant?.dispose() } catch (error) { ops.reportCleanup(error) }
    try { if (!seamManaged && temp !== undefined) ops.removeTemp(temp) } catch (error) { ops.reportCleanup(error) }
  }
}

export async function main() {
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
    realpathTemp: path => realpathSync.native(path),
    makeTemp: root => mkdtempSync(join(root, 'dsh-multi-root-')),
    removeTemp: temp => rmSync(temp, { recursive: true, force: true }),
    setTemp(temp) { process.env.TMP = temp; process.env.TEMP = temp },
    control: process.env.DSH_SUBPROCESS_CONTROL === 'pipe',
    closeControl: () => closeSync(7),
    reportCleanup: error => process.stderr.write(`windows-acl-run: cleanup: ${error instanceof Error ? error.message : String(error)}\n`),
  })
}
