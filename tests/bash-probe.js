// Shared command contract for the opt-in Windows Bash ACL test.
export function bashProbeArguments(executable, target, expectedCwd, pathStyle = 'windows') {
  const script = 'builtin printf "BASH_STARTED\\n"; if [[ "$3" == windows ]]; then actual=$(builtin pwd -P -W) || { builtin printf "BASH_CWD_UNVERIFIED\\n"; exit 43; }; else actual=$(builtin pwd -P) || { builtin printf "BASH_CWD_UNVERIFIED\\n"; exit 43; }; fi; if [[ "$actual" != "$2" ]]; then builtin printf "BASH_CWD_MISMATCH\\n"; exit 43; fi; builtin printf "BASH_CWD_VERIFIED\\n"; if builtin printf ok > "$1"; then builtin printf "BASH_WROTE\\n"; else builtin printf "BASH_DENIED\\n"; exit 42; fi'
  return [executable, '--noprofile', '--norc', '-c', script, 'dsh-acl-test', target, expectedCwd, pathStyle]
}

export function bashProbeEnvironment(environment) {
  const result = { ...environment, DSH_SUBPROCESS_CONTROL: '', LC_ALL: 'C' }
  delete result.BASH_ENV; delete result.ENV; delete result.SHELLOPTS; delete result.BASHOPTS; delete result.CDPATH
  for (const key of Object.keys(result)) if (key.startsWith('BASH_FUNC_')) delete result[key]
  return result
}
