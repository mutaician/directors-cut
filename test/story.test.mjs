import { episodeRequest, readEpisode } from '../lib/episode.mjs'
import { AVATARS, pickAvatar } from '../public/cast.js'
import { existsSync } from 'node:fs'
import { STYLES, VOICES_BY_GENDER } from '../public/styles.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildShow, buildUpdate, recapScenes, findFights, makeTitle, clean } from '../public/story.js'

const cmd = (command, ok, output = '', t = 0) => ({ type: 'command', text: `Run ${command}`, input: { command }, ok, output, t })

test('a failure and the retry that fixes it become one fight', () => {
  const steps = [cmd('npm test', false, 'Error: nope'), cmd('cat a.js', true), cmd('npm test', false, 'failed'), cmd('npm test', true, 'ok')]
  assert.deepEqual(findFights(steps), [{ fail: 0, win: 3, attempts: 2 }])
})

test('an empty search is not drama', () => {
  assert.deepEqual(findFights([cmd('grep foo src', false, '')]), [])
})

test('a raw prompt is replaced by a readable title', () => {
  assert.equal(makeTitle({ goal: 'I have accepted iy', project: 'magical-library', steps: [] }), 'Magical Library')
  const readme = { files: [{ path: 'README.md', diff: '+ # Calm Corner\n+ text' }] }
  assert.equal(makeTitle({ goal: 'Coding session', project: 'x', steps: [readme] }), 'Calm Corner')
})

test('pasted tags, image markers and links are cleaned out', () => {
  assert.equal(clean('Next: <pasted_content id="1">fix [Image #2] at https://a.b/c'), 'fix at a link')
})

test('a show opens, tells the fight in order and wraps', () => {
  const show = buildShow({
    id: 'r1', goal: 'Build a todo app', agent: { name: 'Claude Code' }, answer: 'It works. Done.',
    steps: [{ type: 'milestone', text: 'Next: add a delete button please', t: 1 }, cmd('npm test', false, 'Error: x', 2), cmd('npm test', true, 'pass', 3)],
  })
  assert.deepEqual(show.scenes.map((s) => s.kind), ['open', 'ask', 'fail', 'win', 'finale'])
  assert.equal(show.stats.comebacks, 1)
})

test('an empty session still makes a show', () => {
  assert.equal(buildShow({ steps: [] }).scenes.length, 2)
})

test('a live update covers only what is new, then where things stand', () => {
  const old = [cmd('npm test', false, 'Error: x', 1), cmd('npm test', true, 'pass', 2)]
  const run = { live: true, steps: [...old, { type: 'milestone', text: 'Next: now add dark mode please', t: 3 }, cmd('npm run build', true, 'built', 4)] }
  const scenes = buildUpdate(run, 2)
  assert.deepEqual(scenes.map((s) => s.kind), ['ask', 'finale'])
  assert.equal(scenes.at(-1).kicker, 'JUST NOW')
  assert.equal(scenes.at(-1).stats, undefined)
  assert.deepEqual(buildUpdate(run, 4), [])
})

test('the cold open leads, the signoff ends, and viewers are only raised if they wrote', () => {
  const plan = { title: 't', ticker: [], segments: ['numbers', 'signoff', 'coldopen', 'desk'].map((segment) => ({ segment })) }
  const episode = readEpisode({ output: [{ content: [{ type: 'output_text', text: JSON.stringify(plan) }] }] })
  assert.deepEqual(episode.segments.map((s) => s.segment), ['coldopen', 'numbers', 'desk', 'signoff'])

  const asked = (facts) => Array.from({ length: 12 }, (_, angle) => episodeRequest('m', 'v', { run: {}, title: 't', facts, duo: true, angle }).instructions).join()
  assert.ok(!asked([]).includes('viewers steer'))
  assert.ok(asked([{ id: 'F1', type: 'comment', what: 'nice' }]).includes('viewers steer'))
})

test('a recap keeps the hook, the biggest moments and the ending, in whole lines', () => {
  const line = (say) => ({ who: 'a', say })
  const scene = (kind, name) => ({ kind, say: name, turns: [line(`${name} one two three`), line('more words '.repeat(30))] })
  const episode = ['open', 'ask', 'fail', 'build', 'win', 'finale'].map((kind) => scene(kind, kind))
  const recap = recapScenes(episode)
  assert.deepEqual(recap.map((s) => s.kind), ['open', 'fail', 'win', 'finale'])
  assert.ok(recap.every((s) => s.turns.length === 1 && s.turns[0] === episode.find((e) => e.kind === s.kind).turns[0]))
  assert.equal(recapScenes([{ kind: 'open', say: 'First. ' + 'word '.repeat(200) + '.' }])[0].say, 'First.')
})

test('anchors are seated by gender and outfit, never the same one twice', () => {
  assert.equal(pickAvatar('a', { gender: 'm', outfit: 'fire' }), 'jonah')
  assert.equal(pickAvatar('b', { gender: 'f', outfit: 'police' }), 'nia') // no policewoman: a suit instead
  assert.equal(pickAvatar('b', { gender: 'm', outfit: 'business' }, 'sam'), 'omar')
  assert.equal(pickAvatar('b', undefined), 'sam')
  for (const a of Object.values(AVATARS)) assert.ok(existsSync(new URL(`../public/${a.url}`, import.meta.url)), a.url)
})

test('every built-in style has voices and a seatable pair', () => {
  for (const [id, s] of Object.entries(STYLES)) {
    for (const engine of ['openai', 'paradee']) {
      for (const g of ['f', 'm']) for (const v of s[engine][g]) assert.ok(VOICES_BY_GENDER[engine][g].includes(v), `${id}: ${v}`)
    }
    const a = pickAvatar('a', s.seats?.a)
    assert.notEqual(pickAvatar('b', s.seats?.b, a), a, id)
    if (s.seats) assert.equal(AVATARS[a].outfit, s.seats.a.outfit, id)
  }
})
