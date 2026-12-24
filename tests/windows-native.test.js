import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { selectWritableRoots, wrapSandbox } from '../sandbox.js'

const enabled = process.platform === 'win32' && process.env.DSH_WINDOWS_ACL_E2E === '1'

// This opt-in test changes ACLs inside its own disposable fixture only.
test('Windows native ACL runner grants only the configured extra roots', { skip: !enabled, timeout: 180_000 }, async () => {
  assert.ok(process.env.DSH_APP_DIR, 'DSH_APP_DIR must point to the DSH installation containing node_modules')
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace')
  const extra = join(fixture, 'extra')
  const outside = join(fixture, 'outside')
  const tempBase = join(fixture, 'temp-base')
  const oldTmp = process.env.TMP, oldTemp = process.env.TEMP
  let safeToRemove = true, provider
  const cleanupDiagnostics = []
  try {
    if (!/^[a-z]:\\/i.test(fixture) || realpathSync.native(fixture).toLowerCase() !== win32.resolve(fixture).toLowerCase()) {
      throw new Error('Test fixture is redirected; use a local physical directory')
    }
    for (const path of [workspace, extra, outside, tempBase]) mkdirSync(path)
    // The provider reads os.tmpdir(), so constrain its private temp allocation
    // to this disposable tree before confine() is called.
    process.env.TMP = tempBase
    process.env.TEMP = tempBase
    const modulePath = join(process.env.DSH_APP_DIR, 'node_modules/@deepseek-ai/dsh-sandbox-local/lib/index.js')
    const { LocalSandboxProvider } = await import(pathToFileURL(modulePath).href)
    provider = Object.create(LocalSandboxProvider.prototype)
    provider.internals = { chain: ['windows-acl'] }
    provider.workspaceGrants = new Map()
    provider.tempCapabilities = new Map()
    provider.ctx = { logger: { warn: message => cleanupDiagnostics.push(String(message)) } }
    const policy = { mode: 'workspace-write', workspaceRoot: realpathSync.native(workspace) }
    const roots = [realpathSync.native(extra)]
    const shell = wrapSandbox(provider, () => roots, () => {}, () => true)
    const disabled = wrapSandbox(provider, () => roots, () => {}, () => false)
    const write = async (root, mode = 'workspace-write', sandbox = shell) => {
      const filename = join(root, `native-${mode}.txt`)
      const script = 'console.log("PAYLOAD_STARTED");try{require("node:fs").writeFileSync(process.argv[1],"ok")}catch(e){console.error("PAYLOAD_ERROR:"+e.code);process.exitCode=42}'
      const argv = [process.execPath, '-e', script, filename]
      const confined = await sandbox.confine(argv, { ...policy, mode })
      const result = spawnSync(confined.argv[0], confined.argv.slice(1), { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
      if (result.error || result.signal) {
        safeToRemove = false
        throw new Error(`Runner failed or was interrupted; fixture retained at ${fixture}`, { cause: result.error })
      }
      assert.match(result.stdout, /PAYLOAD_STARTED/, `payload did not run: ${result.stderr}`)
      assert.doesNotMatch(result.stderr, /windows-acl-run: cleanup:/)
      return { filename, status: result.status, stderr: result.stderr }
    }
    const disabledExtra = await write(extra, 'workspace-write', disabled)
    assert.equal(disabledExtra.status, 42, disabledExtra.stderr)
    assert.match(disabledExtra.stderr, /PAYLOAD_ERROR:(?:EACCES|EPERM)/)
    assert.equal(existsSync(disabledExtra.filename), false)
    const allowedWorkspace = await write(workspace)
    assert.equal(allowedWorkspace.status, 0, allowedWorkspace.stderr)
    const allowedExtra = await write(extra)
    assert.equal(allowedExtra.status, 0, allowedExtra.stderr)
    const junction = join(fixture, 'workspace-junction')
    symlinkSync(workspace, junction, 'junction')
    const junctionFile = join(extra, 'junction-write.txt')
    const junctionCommand = [process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1],"ok",{flag:"wx"})', junctionFile]
    const junctionShell = wrapSandbox(provider, current => selectWritableRoots([], [{ workspace: policy.workspaceRoot, roots }], current.workspaceRoot), () => {}, () => true)
    const junctionConfined = await junctionShell.confine(junctionCommand, { ...policy, workspaceRoot: junction })
    const junctionResult = spawnSync(junctionConfined.argv[0], junctionConfined.argv.slice(1), { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
    if (junctionResult.error || junctionResult.signal) {
      safeToRemove = false
      throw new Error(`Junction runner failed or was interrupted; fixture retained at ${fixture}`, { cause: junctionResult.error })
    }
    assert.equal(junctionResult.status, 0, junctionResult.stderr)
    assert.ok(existsSync(junctionFile))
    const deniedOutside = await write(outside)
    assert.equal(deniedOutside.status, 42, deniedOutside.stderr)
    assert.match(deniedOutside.stderr, /PAYLOAD_ERROR:(?:EACCES|EPERM)/)
    assert.equal(existsSync(deniedOutside.filename), false)
    const deniedReadOnly = await write(extra, 'read-only')
    assert.equal(deniedReadOnly.status, 42, deniedReadOnly.stderr)
    assert.match(deniedReadOnly.stderr, /PAYLOAD_ERROR:(?:EACCES|EPERM)/)
    assert.equal(existsSync(deniedReadOnly.filename), false)
    const sessionCommand = async (sessionId, script, ...args) => {
      const command = [process.execPath, '-e', script, ...args]
      const confined = await shell.confine(command, { ...policy, sessionId })
      const result = spawnSync(confined.argv[0], confined.argv.slice(1), { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
      if (result.error || result.signal) {
        safeToRemove = false
        throw new Error(`Runner failed or was interrupted; fixture retained at ${fixture}`, { cause: result.error })
      }
      assert.equal(result.status, 0, result.stderr)
      assert.doesNotMatch(result.stderr, /windows-acl-run: cleanup:/)
      return JSON.parse(result.stdout.trim())
    }
    const createTemp = 'const fs=require("node:fs"),p=require("node:path");fs.writeFileSync(p.join(process.env.TEMP,"session-marker"),"shared",{flag:"wx"});console.log(JSON.stringify({tmp:process.env.TEMP}))'
    const readTemp = 'const fs=require("node:fs"),p=require("node:path");console.log(JSON.stringify({tmp:process.env.TEMP,value:fs.readFileSync(p.join(process.env.TEMP,"session-marker"),"utf8")}))'
    const inspectTemp = 'const fs=require("node:fs"),p=require("node:path");let denied=false;try{fs.writeFileSync(p.join(process.argv[1],"other-session-marker"),"no",{flag:"wx"})}catch(e){denied=e.code==="EACCES"||e.code==="EPERM"}console.log(JSON.stringify({tmp:process.env.TEMP,denied}))'
    const first = await sessionCommand('session-one', createTemp)
    const again = await sessionCommand('session-one', readTemp)
    const other = await sessionCommand('session-two', inspectTemp, first.tmp)
    assert.equal(again.tmp, first.tmp); assert.equal(again.value, 'shared')
    assert.notEqual(other.tmp.toLowerCase(), first.tmp.toLowerCase()); assert.equal(other.denied, true)
    assert.equal(existsSync(join(first.tmp, 'other-session-marker')), false)
  } finally {
    if (oldTmp === undefined) delete process.env.TMP; else process.env.TMP = oldTmp
    if (oldTemp === undefined) delete process.env.TEMP; else process.env.TEMP = oldTemp
    if (!safeToRemove) throw new Error(`Runner may still be active; fixture retained at ${fixture}; inspect or discard the test machine`)
    if (provider?.tempCapabilities) {
      const ownedTemps = [...provider.tempCapabilities.values()].map(capability => capability.dir)
      provider.revokeAclGrants()
      if (cleanupDiagnostics.length || ownedTemps.some(path => existsSync(path))) throw new Error(`Provider temp cleanup failed; fixture retained at ${fixture}: ${cleanupDiagnostics.join('; ')}`)
    }
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-') || realpathSync.native(fixture).toLowerCase() !== win32.resolve(fixture).toLowerCase()) throw new Error('refusing to remove unexpected or redirected fixture')
    try { rmSync(fixture, { recursive: true, force: true }) }
    catch (error) { throw new Error(`Windows ACL test fixture could not be removed: ${fixture}`, { cause: error }) }
  }
})
