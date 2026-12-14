import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const live = 'elemental-website-payload-1'
const old = 'elemental-website-payload-previous'
const image = 'ghcr.io/volence/elemental-website@sha256:' + 'a'.repeat(64)

function simulate(failure = '') {
  const dir = mkdtempSync(join(tmpdir(), 'release-check-'))
  try {
    // The release script can only see these stubs and the two text utilities.
    const stub = (name, script) => writeFileSync(join(dir, name), '#!/bin/sh\n' + script, { mode: 0o755 })
    stub('sed', 'exec /usr/bin/sed "$@"')
    stub('grep', 'exec /usr/bin/grep "$@"')
    stub('sleep', 'exit 0')
    stub('docker', `
echo "$*" >> events
case "$*" in
  "container inspect "*previous) exit 1 ;;
  "run "*":3000:3000 "*) [ "$FAIL" != launch ] || exit 1 ;;
  "pull "*) [ "$FAIL" != pull ] || exit 1 ;;
esac
exit 0
`)
    stub('curl', `
echo "$*" >> events
case "$*" in
  *3001/api/health/ready)
    if [ "$FAIL" = redirect ]; then echo 302; exit 0; fi
    [ "$FAIL" != probe ] || exit 1 ;;
  *3000/api/health/ready) [ "$FAIL" != live ] || exit 1 ;;
  *) exit 1 ;;
esac
echo 200
`)
    writeFileSync(join(dir, '.env'), 'PAYLOAD_SECRET=fixture\nPOSTGRES_PASSWORD=fixture=pass\n')
    const result = spawnSync('/bin/sh', ['scripts/release-container.sh'], {
      env: {
        PATH: dir, APP_DIR: dir, GHCR_USER: 'test', GHCR_PAT: 'test',
        IMAGE_REF: image, FAIL: failure,
      },
      encoding: 'utf8',
    })
    const events = readFileSync(join(dir, 'events'), 'utf8')
    assert.equal(result.status, failure ? 1 : 0, result.stderr + events)
    return events
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('a failed pull or candidate check leaves the live server running', () => {
  for (const failure of ['pull', 'probe', 'redirect']) {
    const events = simulate(failure)
    assert.doesNotMatch(events, /^(rename|stop|start) /m)
    if (failure === 'probe') assert.match(events, /3001\/api\/health\/ready/)
  }
})

for (const stage of ['launch', 'live']) {
  test('a failed ' + stage + ' restores the previous server', () => {
    const events = simulate(stage)
    assert.ok(events.includes('stop --time 25 ' + old))
    assert.ok(events.endsWith(`rm -f ${live}\nrename ${old} ${live}\nstart ${live}\n`))
  })
}

test('preflight is isolated and both launches use the same digest', () => {
  const events = simulate()
  const runs = events.split('\n').filter(line => line.startsWith('run '))
  assert.equal(runs.length, 2)
  assert.ok(runs.every(line => line.endsWith(image) && line.includes('PAYLOAD_DB_PUSH=false')))
  assert.match(runs[0], /DEPLOY_PROBE_ONLY=true .*DISCORD_BOT_TOKEN= /)
  assert.match(runs[1], /DEPLOY_PROBE_ONLY=false/)
  assert.ok(events.indexOf('3001/api/health/ready') < events.indexOf('stop --time'))
  assert.ok(events.includes('3000/api/health/ready'))
  assert.ok(events.endsWith('rm ' + old + '\n'))
})
