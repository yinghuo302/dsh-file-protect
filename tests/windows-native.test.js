import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { basename, dirname, join, resolve, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'
import { selectWritableRoots, wrapSandbox } from '../sandbox.js'
import { bashProbeArguments, bashProbeEnvironment } from './bash-probe.js'
import { createFixtureSafety, sameLocalPhysicalPath } from './acl-test-safety.js'

const enabled = process.platform === 'win32' && process.env.DSH_WINDOWS_ACL_E2E === '1'

// This opt-in test changes ACLs inside its own disposable fixture only.
test('Windows native ACL runner grants only the configured extra roots', { skip: !enabled, timeout: 420_000 }, async t => {
  assert.ok(process.env.DSH_APP_DIR, 'DSH_APP_DIR must point to the DSH installation containing node_modules')
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const workspace = join(fixture, 'workspace')
  const extra = join(fixture, 'extra')
  const outside = join(fixture, 'outside')
  const tempBase = join(fixture, 'temp-base')
  const oldTmp = process.env.TMP, oldTemp = process.env.TEMP
  let provider, operationFailure
  const safety = createFixtureSafety(fixture)
  const cleanupDiagnostics = []
  const cleanupFailure = (message, error) => {
    const causes = [...new Set([operationFailure, error].filter(value => value !== undefined))]
    return new Error(`${message}; fixture may remain at ${fixture}`, { cause: causes.length > 1 ? new AggregateError(causes, 'original and cleanup failures') : causes[0] })
  }
  try {
    try {
      if (!sameLocalPhysicalPath(realpathSync.native(fixture), fixture)) throw new Error('fixture is redirected or differs in spelling; use a local physical directory')
    } catch (error) { throw safety.retain('Test fixture could not be safely verified', error) }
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
    const confine = (sandbox, argv, currentPolicy) => safety.confine(sandbox, argv, currentPolicy)
    const write = async (root, mode = 'workspace-write', sandbox = shell) => {
      const filename = join(root, `native-${mode}.txt`)
      const script = 'console.log("PAYLOAD_STARTED");try{require("node:fs").writeFileSync(process.argv[1],"ok")}catch(e){console.error("PAYLOAD_ERROR:"+e.code);process.exitCode=42}'
      const argv = [process.execPath, '-e', script, filename]
      const confined = await confine(sandbox, argv, { ...policy, mode })
      const result = safety.execute(confined.argv, { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
      assert.match(result.stdout, /PAYLOAD_STARTED/, `payload did not run: ${result.stderr}`)
      return { filename, status: result.status, stderr: result.stderr }
    }
    const disabledExtra = await write(extra, 'workspace-write', disabled)
    assert.equal(disabledExtra.status, 42, disabledExtra.stderr)
    assert.match(disabledExtra.stderr, /PAYLOAD_ERROR:(?:EACCES|EPERM)/)
    assert.equal(existsSync(disabledExtra.filename), false)
    const bash = process.env.DSH_WINDOWS_BASH_PATH
    let bashError
    await t.test('configured Bash observes the Windows ACL boundaries', { skip: !bash }, async () => {
      try {
        assert.ok(win32.isAbsolute(bash) && /^bash(?:\.exe)?$/i.test(win32.basename(bash)) && statSync(bash).isFile(), 'DSH_WINDOWS_BASH_PATH must name the absolute bash.exe used by DSH')
        const env = bashProbeEnvironment(process.env)
        const bashWrite = async (directory, label, mode, sandbox, allowed) => {
          const filename = join(directory, `dsh-acl-bash-${label}.txt`)
          assert.equal(existsSync(filename), false, 'each Bash target must be new')
          const expectedCwd = realpathSync.native(directory).replaceAll('\\', '/')
          const argv = bashProbeArguments(bash, basename(filename), expectedCwd)
          const confined = await confine(sandbox, argv, { ...policy, mode })
          const result = safety.execute(confined.argv, { cwd: directory, encoding: 'utf8', timeout: 45_000, windowsHide: true, env })
          assert.match(result.stdout, /BASH_STARTED/, `Bash payload did not run: ${result.stderr}`)
          assert.match(result.stdout, /BASH_CWD_VERIFIED/, `Bash working directory was not verified: ${result.stderr}`)
          assert.equal(result.status, allowed ? 0 : 42, result.stderr)
          assert.match(result.stdout, allowed ? /BASH_WROTE/ : /BASH_DENIED/)
          if (!allowed) assert.ok(result.stderr.split(/\r?\n/).some(line => line.includes(basename(filename)) && /(?:Permission denied|Operation not permitted)/i.test(line)), 'target redirection was not identified as permission denial')
          assert.equal(existsSync(filename), allowed)
        }
        await bashWrite(extra, 'disabled', 'workspace-write', disabled, false)
        await bashWrite(workspace, 'workspace', 'workspace-write', shell, true)
        await bashWrite(extra, 'extra', 'workspace-write', shell, true)
        await bashWrite(outside, 'outside', 'workspace-write', shell, false)
        await bashWrite(extra, 'readonly', 'read-only', shell, false)
      } catch (error) {
        bashError = error
        throw error
      }
    })
    if (bashError) throw bashError
    const allowedWorkspace = await write(workspace)
    assert.equal(allowedWorkspace.status, 0, allowedWorkspace.stderr)
    const allowedExtra = await write(extra)
    assert.equal(allowedExtra.status, 0, allowedExtra.stderr)
    const junction = join(fixture, 'workspace-junction')
    symlinkSync(workspace, junction, 'junction')
    const junctionFile = join(extra, 'junction-write.txt')
    const junctionCommand = [process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1],"ok",{flag:"wx"})', junctionFile]
    const junctionShell = wrapSandbox(provider, current => selectWritableRoots([], [{ workspace: policy.workspaceRoot, roots }], current.workspaceRoot), () => {}, () => true)
    const junctionConfined = await confine(junctionShell, junctionCommand, { ...policy, workspaceRoot: junction })
    const junctionResult = safety.execute(junctionConfined.argv, { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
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
      const confined = await confine(shell, command, { ...policy, sessionId })
      const result = safety.execute(confined.argv, { cwd: workspace, encoding: 'utf8', timeout: 45_000, windowsHide: true, env: { ...process.env, DSH_SUBPROCESS_CONTROL: '' } })
      assert.equal(result.status, 0, result.stderr)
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
  } catch (error) {
    operationFailure = error
    if (provider && safety.safeToRemove) safety.retain('ACL test did not complete successfully', error)
    throw error
  } finally {
    if (oldTmp === undefined) delete process.env.TMP; else process.env.TMP = oldTmp
    if (oldTemp === undefined) delete process.env.TEMP; else process.env.TEMP = oldTemp
    if (!safety.safeToRemove) throw cleanupFailure('Sandbox effects or cleanup may be incomplete; inspect or discard the test machine', safety.retainedCause)
    if (provider?.tempCapabilities) {
      const ownedTemps = [...provider.tempCapabilities.values()].map(capability => capability.dir)
      try { provider.revokeAclGrants() } catch (error) { throw cleanupFailure('Provider cleanup failed', error) }
      if (cleanupDiagnostics.length || ownedTemps.some(path => existsSync(path))) throw cleanupFailure('Provider temp cleanup failed', new Error(cleanupDiagnostics.join('; ') || 'owned temp still exists'))
    }
    let physicalFixture
    try { physicalFixture = realpathSync.native(fixture) } catch (error) { throw cleanupFailure('Cannot verify cleanup fixture', error) }
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-') || !sameLocalPhysicalPath(physicalFixture, fixture)) throw cleanupFailure('Refusing to remove unexpected or redirected fixture')
    try { rmSync(fixture, { recursive: true, force: true }) }
    catch (error) { throw cleanupFailure('Windows ACL test fixture could not be removed', error) }
  }
})
