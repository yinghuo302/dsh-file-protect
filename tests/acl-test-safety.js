import { spawnSync } from 'node:child_process'
import { win32 } from 'node:path'

export function sameLocalPhysicalPath(left, right) {
  if (![left, right].every(path => typeof path === 'string' && /^[a-z]:[\\/]/i.test(path))) return false
  const normalized = path => { const value = win32.resolve(path); return value[0].toUpperCase() + value.slice(1) }
  return normalized(left) === normalized(right)
}

// Keep an owned ACL fixture whenever setup, execution, or cleanup may be incomplete.
export function createFixtureSafety(fixture, spawn = spawnSync) {
  let retainedCause
  const retain = (message, cause) => {
    const error = new Error(`${message}; fixture retained at ${fixture}`, { cause })
    retainedCause ??= error
    return error
  }
  const cleanupProblem = stderr => {
    if (typeof stderr !== 'string') return new Error('Runner cleanup diagnostics are unavailable')
    if (/windows-acl-run: cleanup:/.test(stderr)) return new Error(`Runner cleanup reported a failure: ${stderr}`)
    return undefined
  }
  const requireCleanRunner = stderr => {
    const problem = cleanupProblem(stderr)
    if (problem) throw retain('Runner cleanup could not be verified', problem)
  }
  return {
    get safeToRemove() { return retainedCause === undefined },
    get retainedCause() { return retainedCause },
    retain,
    requireCleanRunner,
    async confine(sandbox, argv, policy) {
      try {
        const confined = await sandbox.confine(argv, policy)
        if (!Array.isArray(confined?.argv) || !confined.argv.length) throw new Error('invalid confined command')
        return confined
      } catch (error) {
        throw retain('Sandbox initialization failed; effects may be incomplete', error)
      }
    },
    execute(argv, options) {
      let result
      try { result = spawn(argv[0], argv.slice(1), options) }
      catch (error) { throw retain('Runner could not be started', error) }
      if (!result || typeof result !== 'object') throw retain('Runner result is unavailable')
      const problems = []
      if (result.error) problems.push(result.error)
      if (result.signal) problems.push(new Error(`signal ${result.signal}`))
      if (!Number.isInteger(result.status)) problems.push(new Error('Runner exit status is unavailable'))
      const cleanup = cleanupProblem(result.stderr)
      if (cleanup) problems.push(cleanup)
      if (problems.length) throw retain('Runner execution or cleanup could not be verified', problems.length === 1 ? problems[0] : new AggregateError(problems, 'runner failures'))
      return result
    },
  }
}
