import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

const appDir = process.env.DSH_APP_DIR

test('optional host peers resolve through DSH for profile and linked packages', { skip: !appDir }, () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.peerDependenciesMeta['@deepseek-ai/dsh-sandbox-local'].optional, true)
  assert.equal(manifest.peerDependenciesMeta['@deepseek-ai/cordis'].optional, true)
  assert.equal(manifest.peerDependencies['@deepseek-ai/dsh-sandbox-local'], '0.2.0-rc.2')
  assert.equal(manifest.devDependencies['@deepseek-ai/dsh-sandbox-local'], '0.2.0-rc.2')
  assert.ok(!Object.hasOwn(manifest.dependencies, 'koffi'))
  const fixture = mkdtempSync(join(process.cwd(), '.writable-test-'))
  const profilesDir = join(fixture, 'profiles'), profileDir = join(profilesDir, 'test')
  const profilePackage = join(profileDir, 'node_modules', 'dsh-writable-directories-local')
  const linkedPackage = join(fixture, 'linked-package')
  try {
    for (const target of [profilePackage, linkedPackage]) {
      mkdirSync(target, { recursive: true })
      for (const name of ['package.json', 'sandbox-provider.js', 'sandbox.js', 'windows-profile.js']) {
        copyFileSync(new URL(`../${name}`, import.meta.url), join(target, name))
      }
    }
    const probe = join(fixture, 'probe.mjs')
    writeFileSync(probe, `
      import assert from 'node:assert/strict'
      import { join } from 'node:path'
      import { pathToFileURL } from 'node:url'
      const [appDir, profilesDir, profileDir, profilePackage, linkedPackage, mode] = process.argv.slice(2)
      const host = name => pathToFileURL(join(appDir, 'node_modules/@deepseek-ai', name, 'lib/index.js')).href
      const { Context } = await import(host('cordis'))
      const { PluginPackages } = await import(host('dsh-app-boot'))
      const { LocalSandboxProvider } = await import(host('dsh-sandbox-local'))
      const resolution = {
        profilesDir, profileDir, localPackageNames: ['dsh-writable-directories-local'],
        linkedRoots: [{ name: 'dsh-writable-directories-local', realPath: linkedPackage }],
        entries: [{ name: '@deepseek-ai/dsh-sandbox-local', packageDir: join(appDir, 'node_modules/@deepseek-ai/dsh-sandbox-local'), version: '0.2.0-rc.2', declarer: join(appDir, 'package.json'), scope: 'installation' }],
      }
      const root = new Context()
      try {
        await root.plugin(PluginPackages, { resolution })
        const target = join(mode === 'profile' ? profilePackage : linkedPackage, 'sandbox-provider.js')
        const { default: Provider } = await import(pathToFileURL(target).href)
        assert.equal(Object.getPrototypeOf(Provider), LocalSandboxProvider)
        console.log('HOST_PROVIDER_RESOLVED')
      } finally { await root.fiber.dispose() }
    `)
    for (const mode of ['profile', 'linked']) {
      const result = spawnSync(process.execPath, [probe, appDir, profilesDir, profileDir, profilePackage, linkedPackage, mode], { encoding: 'utf8', timeout: 30_000 })
      assert.equal(result.status, 0, `${mode}: ${result.stderr || result.error}`)
      assert.match(result.stdout, /HOST_PROVIDER_RESOLVED/)
    }
  } finally {
    if (dirname(fixture) !== resolve(process.cwd()) || !basename(fixture).startsWith('.writable-test-')) throw new Error('refusing to remove an unexpected test fixture')
    rmSync(fixture, { recursive: true, force: true })
  }
})
