// Adapted from dsh-plugin-multi-root-workspace, Copyright (c) 2026 Cherry Chen, MIT.
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { win32 } from 'node:path'
import { fileURLToPath } from 'node:url'

// Match upstream's stable capability identity for the entire root set.
export function workspaceScopeSid(roots) {
  const paths = [...new Set(roots.map(root => root.toLowerCase()))].sort()
  const hash = createHash('sha256').update('dsh-multi-root-workspace\0').update(JSON.stringify(paths)).digest()
  const words = [0, 4, 8, 12].map(offset => (hash.readUInt32LE(offset) % (2 ** 30 - 1)) + 1)
  return `S-1-4-${words.join('-')}-2`
}

export function parseWindowsProfile(args, additional = false) {
  const fields = new Map()
  const roots = []
  const allowed = new Set(['--workspace', '--temp', '--mode', '--write-sid', '--temp-write-sid', ...(additional ? ['--upstream-runner'] : [])])
  for (let i = 0; i < args.length; i += 2) {
    const [key, value] = [args[i], args[i + 1]]
    if (!value || value.startsWith('--')) throw new Error('invalid Windows ACL profile value')
    if (additional && key === '--additional-root') { roots.push(value); continue }
    if (!allowed.has(key) || fields.has(key)) throw new Error('unknown or duplicate Windows ACL profile flag')
    fields.set(key, value)
  }
  const workspace = fields.get('--workspace'), temp = fields.get('--temp'), mode = fields.get('--mode')
  const writeSid = fields.get('--write-sid'), tempWriteSid = fields.get('--temp-write-sid')
  if (!workspace || !temp || mode !== 'workspace-write' || (writeSid === undefined) !== (tempWriteSid === undefined)) throw new Error('invalid workspace-write profile')
  if (additional && (!fields.get('--upstream-runner') || !roots.length)) throw new Error('missing runner or roots')
  return { workspace, temp, mode, writeSid, tempWriteSid, upstreamRunner: fields.get('--upstream-runner'), roots }
}

export function grantWindowsDirectories(confined, original, roots, policy, platform = process.platform, options = {}) {
  if (platform !== 'win32' || !roots.length || !Array.isArray(confined?.argv)) return undefined
  const argv = confined.argv
  const boundary = argv.length - original.length - 1
  if (boundary < 2 || argv[boundary] !== '--' || original.some((part, i) => argv[boundary + 1 + i] !== part)) return undefined
  // Only the published rc.2 entry point, not an arbitrary node script.
  if (win32.resolve(argv[0]).toLowerCase() !== win32.resolve(process.execPath).toLowerCase() || !/[\\/]@deepseek-ai[\\/]dsh-sandbox-windows-acl[\\/]lib[\\/]runner\.js$/i.test(argv[1])) return undefined
  let profile
  try { profile = parseWindowsProfile(argv.slice(2, boundary)) } catch { return undefined }
  const local = path => /^[a-z]:[\\/]/i.test(path) && !/[\x00-\x1f\x7f]/.test(path)
  if (![profile.workspace, profile.temp, ...roots].every(local)) return undefined
  let physicalWorkspace
  try { physicalWorkspace = (options.realpath ?? realpathSync.native)(policy.workspaceRoot) } catch { return undefined }
  if (win32.resolve(profile.workspace).toLowerCase() !== win32.resolve(physicalWorkspace).toLowerCase()) return undefined
  return { ...confined, argv: [argv[0], fileURLToPath(new URL('./windows-entry.js', import.meta.url)), '--upstream-runner', argv[1], ...argv.slice(2, boundary), ...roots.flatMap(root => ['--additional-root', root]), ...argv.slice(boundary)] }
}
