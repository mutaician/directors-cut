import { buildShow, buildUpdate, clean, makeTitle, turnsOf, recapScenes } from './story.js'
import { STYLES, DEFAULT_STYLE, VOICES_BY_GENDER, PARADEE_VOICES, CUSTOM_MAX } from './styles.js'
import { AVATARS, DEFAULT_CAST, pickAvatar } from './cast.js'
import { draw, W, H } from './render.js'
import * as voice from './voice.js'

const $ = (s) => document.querySelector(s)
const canvas = $('#screen')
const ctx = canvas.getContext('2d')
canvas.width = W
canvas.height = H

const api = async (path) => {
  const res = await fetch(`/api/nt?path=${encodeURIComponent(path)}`)
  if (!res.ok) throw new Error(`NewTv.Dev answered ${res.status}`)
  return res.json()
}
const post = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer = await res.json()
  if (!res.ok) throw new Error(answer.error ?? res.status)
  return answer
}

let show = null
let runId = ''
let title = ''
let index = 0
let turn = 0 // whose line in the scene
let sceneStart = 0
let playing = false
let pausedAt = 0
let held = false // paused part-way through a scene
let token = 0 // cancels the voice of a scene we have left
let speech = 'off' // off | waiting | speaking | done
let spokenAt = 0
let loading = 0 // ignores answers for a show we have left
let writing = false
let written = false // the show on screen has AI commentary
let take = 0 // goes up when a new version is asked for
let base = 0 // the take of the whole episode, which single redos belong to
let wantsPlay = false // Play was pressed before the script arrived
let hasOpenAI = false
let stage = 'on' // 'empty' set, anchors 'entering', or 'on' air
let enteredAt = 0
let entrance = 4.3 // seconds; the studio says exactly
let studioLoading = false
let walkedOn = false // the opening sweep is skipped after a walk-on
let recap = false // the one-minute cut is on screen; show.full holds the rest

const say = (text) => { $('#status').textContent = text }

// ---------- the studio ----------

let studio = null // the 3D set, once loaded; until then the drawn hosts stand in

// Loaded in the background: the show works without it (no WebGL, slow line).
async function openStudio() {
  studioLoading = true
  try {
    const { createStudio, ENTRANCE } = await import('./studio.js')
    entrance = ENTRANCE
    const cast = { a: castFor('a'), b: castFor('b') }
    studio = await createStudio(cast, (text) => text && !playing && say(text))
    Object.assign(seated, cast)
    reseat() // the script may have recast while the studio was loading
    say(title || 'Studio ready.')
    if (voice.audioContext()) hookLips()
  } catch (err) {
    console.error('studio:', err)
    say(`${title} · 3D studio unavailable (${err.message.slice(0, 80)})`)
    stage = 'on'
  }
  studioLoading = false
  if (wantsPlay && !writing) { wantsPlay = false; go(0, true) } // Play was waiting on the set
}

// Lip-sync needs the audio context, which only exists after a click.
function hookLips() {
  studio?.listen(voice.audioContext()).then(voice.setTaps, (err) => console.error('lip-sync:', err))
}

// Every way of starting sound goes through here, so mouths always move with it.
function unlockSound() {
  voice.unlock()
  hookLips()
}

// ---------- settings ----------

const saved = (key, fallback) => localStorage.getItem(key) ?? fallback
const settings = () => ({ style: $('#style').value, custom: $('#custom').value.trim(), duo: $('#booth').value === 'duo' })
const pickerEngine = () => ($('#voice').value === 'paradee' || !hasOpenAI ? 'paradee' : 'openai')

const own = {} // the viewer's own avatar files, by seat: { url, gender }
// Who the style wants in a seat: as the writer cast it, or as the style comes dressed.
const roleOf = (who) => show?.cast?.[who] ?? STYLES[$('#style').value]?.seats?.[who]
// Left on "Auto", a seat goes to whoever fits that role.
const autoCast = (who) => pickAvatar(who, roleOf(who), who === 'b' ? chosen('a') : '')
const chosen = (who) => {
  const id = saved(`cast-${who}`, 'auto')
  if (id === 'own' && own[who]) return 'own'
  return AVATARS[id] ? id : autoCast(who)
}
const castFor = (who) => (chosen(who) === 'own' ? own[who] : chosen(who))
const genderOf = (who) => (chosen(who) === 'own' ? own[who].gender : AVATARS[chosen(who)].gender)
const voiceKey = (who) => `voice-${pickerEngine()}-${genderOf(who)}-${who}`

function fillVoices() {
  const engine = pickerEngine()
  for (const who of ['a', 'b']) {
    const ids = VOICES_BY_GENDER[engine][genderOf(who)]
    const select = $(`#voice-${who}`)
    select.replaceChildren(new Option('Match the style', ''), ...ids.map((v) => new Option(PARADEE_VOICES[v] ?? v[0].toUpperCase() + v.slice(1), v)))
    select.value = saved(voiceKey(who), '')
    if (select.selectedIndex < 0) select.value = ''
    const cast = $(`#cast-${who}`)
    if (own[who] && !cast.querySelector('[value="own"]')) cast.add(new Option('Your own', 'own'), cast.querySelector('[value="pick"]'))
    cast.value = chosen(who) === 'own' ? 'own' : AVATARS[saved(`cast-${who}`, 'auto')] ? chosen(who) : 'auto'
    cast.options[0].textContent = `Auto (${AVATARS[autoCast(who)].label})`
  }
  $('#cohost').hidden = $('#booth').value !== 'duo'
  $('#cast-b-label').hidden = $('#booth').value !== 'duo'
}

// OpenAI can only speak written lines; anything else falls to Paradee.
const engineFor = (line) => {
  const chosen = $('#voice').value
  if (chosen === 'off' || chosen === 'paradee') return chosen
  return line.sig ? 'openai' : 'paradee'
}

// The writer's choice of voice for this seat, if it suits whoever sits there.
function castVoice(who, engine) {
  const voiceId = engine === 'openai' ? show.cast?.[who]?.voice : undefined
  return voiceId && VOICES_BY_GENDER.openai[genderOf(who)].includes(voiceId) ? voiceId : ''
}

// Everything the voice needs for one turn of one scene.
function lineFor(scene, said, engine) {
  const { style, custom } = settings()
  const picked = said.who === 'agent' ? '' : (engine === pickerEngine() && $(`#voice-${said.who}`).value) || castVoice(said.who, engine)
  return {
    say: said.say, sig: said.sig, delivery: said.delivery, kind: scene.kind,
    style: style === 'none' ? DEFAULT_STYLE : style,
    custom: style === 'custom' ? custom : '',
    voice: voice.voiceFor(engine, said.who, picked, style, custom, said.who === 'agent' ? 'm' : genderOf(said.who)),
  }
}

function prepareScene(scene, only) {
  return turnsOf(scene).map((said) => {
    const engine = engineFor(said)
    if (engine === 'off' || (only && engine !== only)) return null
    const job = voice.prepare(engine, lineFor(scene, said, engine))
    job.catch(() => {})
    return job
  })
}

// ---------- playing ----------

function hush() {
  voice.stop()
  speech = 'off'
}

async function speak(i, mine) {
  const scene = show.scenes[i]
  const turns = turnsOf(scene)
  if ($('#voice').value === 'off') return
  const current = () => mine === token
  speech = 'waiting'
  try {
    const make = async (k) => {
      let engine = engineFor(turns[k])
      return voice.prepare(engine, lineFor(scene, turns[k], engine)).catch((err) => {
        if (engine !== 'openai') throw err
        engine = 'paradee' // OpenAI is unavailable or today's limit is used up
        return voice.prepare(engine, lineFor(scene, turns[k], engine))
      })
    }
    for (let k = 0; k < turns.length; k++) {
      const blob = await make(k)
      if (!current()) return
      turn = k
      speech = 'speaking'
      say(title)
      // The reply is made while this line is said, so it can come straight back.
      if (turns[k + 1]) make(k + 1).catch(() => {})
      else if (show.scenes[i + 1]) prepareScene(show.scenes[i + 1])
      const cut = !!turns[k + 1]?.cut
      await voice.play(blob, current, cut ? 0.3 : 0, turns[k].who)
      if (!current()) return
      speech = 'waiting'
      if (!cut) await new Promise((r) => setTimeout(r, 140))
      if (!current()) return
    }
  } catch (err) {
    if (!current()) return
    say(`No voice (${err.message}). Captions carry on.`)
  }
  speech = 'done'
  spokenAt = performance.now()
}

function go(i, andPlay = playing) {
  if (!show) return
  if (wantsPlay && !writing) { wantsPlay = false; andPlay = true }
  held = false
  if (andPlay) voice.resume()
  if (stage !== 'on') {
    // From the empty set, Play brings the anchors on first; jumping about skips that.
    if (andPlay && i === 0 && $('#studio').checked) {
      if (studioLoading && !studio) { wantsPlay = true; return controls() }
      return enter()
    }
    if (andPlay || i !== 0) stage = 'on'
  }
  index = Math.max(0, Math.min(show.scenes.length - 1, i))
  turn = 0
  sceneStart = performance.now()
  pausedAt = andPlay ? 0 : sceneStart + 4000 // a paused scene shows fully drawn
  playing = andPlay
  token++
  hush()
  if (playing) speak(index, token)
  controls()
}

// The walk-on. The show itself starts when both are in their seats.
function enter() {
  stage = 'entering'
  walkedOn = false
  enteredAt = performance.now()
  index = 0
  turn = 0
  playing = true
  token++
  hush()
  prepareScene(show.scenes[0]) // so the first line is ready when they arrive
  controls()
}

const atEnd = () => show && index === show.scenes.length - 1

function controls() {
  $('#play').textContent = wantsPlay ? 'Starting…' : playing ? 'Pause' : held ? 'Resume' : atEnd() ? 'Watch again' : 'Play'
  for (const [i, dot] of [...$('#dots').children].entries()) {
    dot.classList.toggle('on', i === index)
    dot.classList.toggle('seen', i < index)
  }
}

// How long a line takes to read, when nothing says it aloud.
const readTime = (text) => Math.max(2.5, text.split(' ').length * 0.34 + 0.8)

// Which turn is showing at `t` seconds into an unvoiced scene.
function turnAt(turns, t) {
  let end = 0
  const k = turns.findIndex((said) => (end += readTime(said.say)) > t)
  return k < 0 ? turns.length - 1 : k
}

// With a voice the scene lasts as long as its lines; without one, by reading time.
function sceneOver(t, now) {
  if (speech === 'off') return t > Math.max(5.5, turnsOf(show.scenes[index]).reduce((n, said) => n + readTime(said.say), 0))
  if (speech === 'done') return t > 3.5 && now - spokenAt > 600
  return t > 150 // a voice that never arrives must not freeze the show
}

function frame(now) {
  if (show && stage !== 'on' && $('#studio').checked) {
    const since = stage === 'entering' ? (now - enteredAt) / 1000 : now / 1000
    draw(ctx, show, index, 0, { stage, since, duo: $('#booth').value === 'duo', note: wantsPlay ? '● GETTING READY…' : '', studio, recap })
    if (stage === 'entering' && since >= entrance) { stage = 'on'; walkedOn = true; go(0, true) }
  } else if (show) {
    const t = Math.max(0, ((playing ? now : pausedAt) - sceneStart) / 1000)
    const scene = show.scenes[index]
    const turns = turnsOf(scene)
    if (speech === 'off') turn = playing || held ? turnAt(turns, t) : 0
    const said = turns[Math.min(turn, turns.length - 1)]
    const note = wantsPlay ? '● WRITING THE SCRIPT' : playing && speech === 'waiting' && t > 0.8 ? '● WARMING UP THE VOICE' : ''
    draw(ctx, show, index, t, { mouth: voice.level(), turn, who: said.who, shot: said.shot ?? 'wide', caption: said.say, duo: $('#booth').value === 'duo', walkedOn, names: { a: roleOf('a')?.title, b: roleOf('b')?.title }, note, clock: now / 1000, studio: $('#studio').checked ? studio : null })
    if (playing && sceneOver(t, now)) {
      if (!atEnd()) go(index + 1)
      else {
        playing = false
        pausedAt = now
        hush()
        controls()
        ended()
      }
    }
  }
  requestAnimationFrame(frame)
}

// ---------- loading a session ----------

function dots() {
  $('#dots').replaceChildren(...show.scenes.map((scene, i) => {
    const b = document.createElement('button')
    b.className = scene.kind
    b.title = scene.kicker
    b.setAttribute('aria-label', `Scene ${i + 1}: ${scene.kicker}`)
    b.onclick = () => go(i)
    return b
  }))
  controls()
}

const heading = () => `${show.title} · ${show.agent} · ${show.stats.steps} steps`

// Paradee is free, so its lines are made ahead. Nothing paid is made until it
// is asked for.
function warm() {
  show.scenes.forEach((scene) => prepareScene(scene, 'paradee'))
}

// ---------- AI commentary: only when a button is pressed ----------

const aiAvailable = () => hasOpenAI && $('#style').value !== 'none'
const scriptKey = () => {
  const { style, custom, duo } = settings()
  return `script:v2:${JSON.stringify([runId, style, style === 'custom' ? custom : '', duo])}`
}

// Written shows are kept in this browser, so coming back to one costs nothing.
function keepScript() {
  if (!written) return
  const value = JSON.stringify({ scenes: (show.full ?? show.scenes).filter((s) => !s.call), cast: show.cast, title: show.title, ticker: show.ticker, upto: show.upto, take, base })
  try {
    localStorage.setItem(scriptKey(), value)
  } catch {
    Object.keys(localStorage).filter((k) => k.startsWith('script:')).forEach((k) => localStorage.removeItem(k))
  }
}

function recall() {
  take = base = 0
  written = false
  if (!aiAvailable()) return
  const kept = JSON.parse(localStorage.getItem(scriptKey()) ?? 'null')
  if (!kept) return
  show.scenes = kept.scenes
  show.cast = kept.cast
  show.title = kept.title
  show.stats.steps = show.upto = kept.upto
  take = kept.take
  base = kept.base ?? 0
  show.ticker = kept.ticker
  written = true
}

function aiButtons() {
  $('#write').hidden = $('#redo').hidden = !aiAvailable() || recap
  $('#call').hidden = !aiAvailable()
  if (!aiAvailable()) $('#phone').hidden = true
  $('#recap').textContent = recap ? '▶ Full episode' : '⚡ 60-second recap'
  $('#live').hidden = recap || !show?.run.live
  $('#write').textContent = writing ? 'Writing…' : written ? '✨ Rewrite all' : '✨ Write commentary'
  $('#write').classList.toggle('primary', !written)
  $('#write').disabled = $('#redo').disabled = writing || !show
}

// Puts a show on screen: a kept script if there is one, else the free quick one.
function present(run) {
  show = buildShow(run)
  show.upto = run.steps?.length ?? 0
  show.scenes.forEach((scene, i) => { scene.batch = { after: 0, upto: show.upto, i } })
  show.run = run
  stage = 'on'
  recall()
  if (recap) cutDown()
  title = heading()
  say(title)
  dots()
  aiButtons()
  go(0, false)
  stage = $('#studio').checked ? 'empty' : 'on'
  warm()
  reseat()
}

// Puts the right people in the seats for this show, one change at a time.
const seated = {}
let seating = Promise.resolve()
function reseat() {
  fillVoices()
  seating = seating.then(async () => {
    if (!studio) return
    for (const who of ['a', 'b']) {
      const want = castFor(who)
      if (seated[who] === want) continue
      await studio.sit(who, want)
      seated[who] = want
    }
  }).catch((err) => say(`That avatar didn't load: ${err.message.slice(0, 100)}`))
  return seating
}

// Swaps an episode the server wrote into the show on screen.
function adopt(answer, version) {
  stopLive()
  take = base = version
  written = true
  show.full = undefined
  show.scenes = answer.scenes
  show.title = answer.title
  show.cast = answer.cast
  show.ticker = answer.ticker
  show.stats.steps = show.upto = answer.upto
  keepScript()
  if (recap) cutDown()
  title = heading()
  say(title)
  dots()
  aiButtons()
}

// If someone has already had this episode written, show it: it costs nothing.
async function lookForScript(version = 0) {
  if (!aiAvailable() || written) return
  const { style, custom, duo } = settings()
  if (style === 'custom' && !custom) return
  const mine = loading
  const answer = await post('/api/script', { id: runId, style, custom, duo, take: version, cachedOnly: true }).catch(() => null)
  if (mine !== loading || written || writing || !answer?.scenes?.length || settings().style !== style) return
  if (playing || held) return // never swap a show out from under the viewer
  adopt(answer, version)
  go(0, false)
  stage = $('#studio').checked ? 'empty' : 'on'
  warm()
  reseat()
}

function cutDown() {
  show.full ??= show.scenes
  show.scenes = recapScenes(show.full)
}

$('#recap').onclick = () => {
  if (!show || writing) return
  stopClip()
  stopLive()
  hush()
  token++
  recap = !recap
  if (recap) cutDown()
  else if (show.full) { show.scenes = show.full; show.full = undefined }
  playing = false
  dots()
  aiButtons()
  go(0, false)
  stage = $('#studio').checked ? 'empty' : 'on'
  warm()
}

// A link that opens this session in this style, for whoever it's sent to.
$('#share').onclick = async () => {
  if (!show) return
  const { style, custom, duo } = settings()
  const q = new URLSearchParams({ run: runId, style, booth: duo ? 'duo' : 'solo' })
  if (style === 'custom') q.set('custom', custom)
  if (written && base) q.set('take', base)
  if (recap) q.set('recap', '1')
  const link = `${location.origin}/?${q}`
  const done = await navigator.clipboard.writeText(link).then(() => true, () => false)
  recNote(done ? `Link to ${recap ? 'this 60-second recap' : 'this show'} copied.` : link)
}

async function writeScript() {
  const { style, custom, duo } = settings()
  if (!show || writing || !aiAvailable()) return
  if (style === 'custom' && !custom) return say('Describe your style first.')
  const mine = loading
  writing = true
  aiButtons()
  say(`Planning the episode: ${style === 'custom' ? custom : STYLES[style].label}…`)
  try {
    const next = written ? take + 1 : 0
    const from = next
    const answer = await post('/api/script', { id: runId, style, custom, duo, take: next })
    if (mine !== loading || !answer.scenes.length) return
    adopt(answer, next)
    await reseat()
    if (mine !== loading) return
    const start = playing || wantsPlay
    wantsPlay = false
    go(0, start)
  } catch (err) {
    if (mine === loading) say(`No AI script (${err.message}).`)
  } finally {
    if (mine === loading) {
      writing = false
      aiButtons()
      if (wantsPlay) { wantsPlay = false; go(0, true) }
    }
  }
}

// A fresh take on the scene on screen, and nothing else.
async function redoScene() {
  const { style, custom, duo } = settings()
  if (!show || writing || !aiAvailable()) return
  const mine = loading
  const at = index
  const { batch, call } = show.scenes[at]
  if (call) return say('That was a caller. Ask again to hear another answer.')
  writing = true
  aiButtons()
  say('Writing a new take on this scene…')
  try {
    const { scene } = await post('/api/script', { id: runId, style, custom, duo, after: batch.after, upto: batch.upto, only: batch.i, take: ++take, base })
    if (mine !== loading) return
    show.scenes[at] = scene
    written = true
    say(title)
    dots()
    keepScript()
    if (index === at) go(at, playing)
  } catch (err) {
    if (mine === loading) say(`Couldn't redo that scene (${err.message}).`)
  } finally {
    if (mine === loading) { writing = false; aiButtons() }
  }
}

async function load(id) {
  if (!id) return
  hangUp()
  stopClip()
  stopLive()
  hush()
  token++
  const mine = ++loading
  runId = id
  playing = false
  writing = false
  wantsPlay = false
  show = null
  recap = linked.recap
  linked.recap = false
  ctx.fillStyle = '#0b0910'
  ctx.fillRect(0, 0, W, H)
  say('Cutting the footage…')
  try {
    const run = await api(`/runs/${id}/trajectory`)
    await ready
    if (mine !== loading) return
    $('#source').href = `https://newtv.dev/#/watch/${id}`
    $('#source').hidden = false
    $('#live').hidden = !run.live
    history.replaceState(null, '', `?run=${id}`)
    for (const li of document.querySelectorAll('#list button')) li.classList.toggle('on', li.dataset.id === id)
    present(run)
    lookForScript(linked.take)
    linked.take = 0
  } catch (err) {
    say(`Couldn't load that session: ${err.message}`)
  }
}

async function channels() {
  const [live, past] = await Promise.all([api('/live'), api('/runs')])
  const seen = new Map()
  for (const r of live.live ?? []) seen.set(r.id, { ...r, live: true })
  for (const r of past.runs ?? []) if (!seen.has(r.id)) seen.set(r.id, r)
  const runs = [...seen.values()]
    .filter((r) => r.stepCount >= 4)
    .sort((a, b) => !!b.live - !!a.live || b.stepCount - a.stepCount)
  $('#list').replaceChildren(...runs.map((r) => {
    const b = document.createElement('button')
    b.dataset.id = r.id
    const name = document.createElement('strong')
    name.textContent = makeTitle(r)
    const meta = document.createElement('span')
    meta.textContent = `${r.live ? '● LIVE · ' : ''}${clean(r.agent?.name ?? 'agent', 20)} · ${r.stepCount} steps`
    meta.classList.toggle('live', !!r.live)
    b.append(name, meta)
    b.onclick = () => load(r.id)
    return b
  }))
  return runs
}

// ---------- following a live session ----------

const LIVE_EVERY = 30_000
let liveTimer
let checking = false

function stopLive() {
  clearInterval(liveTimer)
  liveTimer = undefined
  $('#live').classList.remove('active')
  $('#live').textContent = '● Go live'
}

async function checkLive() {
  if (checking || !show) return
  checking = true
  const mine = loading
  try {
    const run = await api(`/runs/${runId}/trajectory`)
    const fresh = (run.steps?.length ?? 0) - show.upto
    if (mine !== loading || !liveTimer || (run.live && fresh < 3)) return
    let scenes = buildUpdate(run, show.upto)
    let upto = run.steps?.length ?? show.upto
    // A quiet stretch isn't worth paying for: let it build up into a moment.
    if (run.live && written && scenes.length < 2) return
    const { style, custom, duo } = settings()
    scenes.forEach((scene, i) => { scene.batch = { after: show.upto, upto, i } })
    if (scenes.length && written && aiAvailable()) {
      try {
        const answer = await post('/api/script', { id: runId, style, custom, duo, after: show.upto, upto, take })
        scenes = answer.scenes
        upto = answer.upto
      } catch (err) {
        say(`Live, without AI commentary (${err.message}).`)
      }
    }
    if (mine !== loading || !liveTimer) return
    const first = show.scenes.length
    show.scenes.push(...scenes)
    show.upto = upto
    show.stats.steps = upto
    title = heading()
    const waitingAtEnd = !playing && !held && index === first - 1
    dots()
    keepScript()
    if (scenes.length) {
      scenes.forEach((s) => prepareScene(s, 'paradee'))
      if (waitingAtEnd) go(first, true)
    }
    if (!run.live) { stopLive(); say(`${title} · the session has ended`) }
  } catch (err) {
    say(`Lost the live feed for a moment (${err.message}).`)
  } finally {
    checking = false
  }
}

function ended() {
  if (liveTimer) say('Live: waiting for the agent’s next move…')
  if (clip?.state === 'recording') setTimeout(() => clip?.state === 'recording' && clip.stop(), 700)
}

$('#live').onclick = () => {
  if (liveTimer) { stopLive(); return say(title) }
  unlockSound()
  liveTimer = setInterval(checkLive, LIVE_EVERY)
  $('#live').classList.add('active')
  $('#live').textContent = '● Live'
  if (!playing) go(show.scenes.length - 1, true)
  checkLive()
}

// ---------- saving a clip ----------

let clip
let preparingClip = false
let recTimer

// Words under the picture, never on it: anything on the canvas gets recorded.
function recNote(text, live = false) {
  $('#rec').textContent = text
  $('#rec').hidden = !text
  $('#rec').classList.toggle('live', live)
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

// Throws the recording away.
function stopClip() {
  preparingClip = false
  clearInterval(recTimer)
  if (clip?.state === 'recording') { clip.cancelled = true; clip.stop() }
  $('#clip').textContent = 'Save clip'
  recNote('')
}

// Ends the recording and downloads what there is.
function finishClip() {
  if (clip?.state === 'recording') clip.stop()
}

async function saveClip() {
  if (preparingClip) { stopClip(); return say('Clip cancelled.') }
  if (clip?.state === 'recording') return toggle() // pausing saves it
  if (!show || writing) return say('Wait for the script, then save the clip.')
  unlockSound()
  stopLive()
  go(0, false)
  preparingClip = true
  $('#clip').textContent = 'Cancel'
  const mine = loading
  // Make every line first, so the recording has no gaps.
  const jobs = show.scenes.flatMap((s) => prepareScene(s)).filter(Boolean)
  let made = 0
  const preparing = () => recNote(`Getting the voices ready (${made}/${jobs.length}). Recording starts right after.`)
  preparing()
  jobs.forEach((job) => job.then(() => { made++; if (preparingClip) preparing() }, () => {}))
  await Promise.allSettled(jobs)
  if (!preparingClip || mine !== loading) return
  preparingClip = false
  const type = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...voice.recording().getAudioTracks()])
  const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000 })
  const chunks = []
  const name = show.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + (recap ? '-recap' : '')
  recorder.ondataavailable = (e) => chunks.push(e.data)
  recorder.onstop = () => {
    if (recorder.cancelled) return
    clearInterval(recTimer)
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(chunks, { type }))
    a.download = `directors-cut-${name}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
    $('#clip').textContent = 'Save clip'
    recNote(`Saved ${a.download} to your Downloads folder.`)
  }
  clip = recorder
  recorder.start(1000)
  $('#clip').textContent = '⏹ Stop & save'
  const about = clock(show.scenes.flatMap(turnsOf).reduce((n, said) => n + readTime(said.say), 0))
  const began = performance.now()
  const tick = () => recNote(`● Recording ${clock((performance.now() - began) / 1000)} of about ${about}. Keep this tab in front. The video downloads when the show ends, or when you press Stop & save.`, true)
  tick()
  recTimer = setInterval(tick, 500)
  if (studio && $('#studio').checked) stage = 'empty'
  go(0, true)
}

// ---------- a viewer calls in ----------

let calling = false
let mic // the recorder, while the viewer is speaking

const tell = (text) => { $('#line').textContent = text }

// Puts the question to the anchors, or to the agent, and cuts to the answer.
async function callIn(what) {
  if (!show || writing || calling || !aiAvailable()) return false
  const mine = loading
  const { style, custom, duo } = settings()
  const to = $('#to').value
  calling = true
  unlockSound()
  tell('Putting you through…')
  try {
    const { scene, heard } = await post('/api/ask', { id: runId, style, custom, duo, to, ...what })
    if (mine !== loading) return false
    // Straight after what is on air now; from the empty set, they walk on to take it.
    const at = stage === 'on' && (playing || held) ? index + 1 : index
    scene.batch = show.scenes[index].batch
    show.scenes.splice(at, 0, scene)
    dots()
    go(at, true)
    tell(`You asked: “${heard}”`)
    return true
  } catch (err) {
    if (mine === loading) tell(`Couldn’t connect the call (${err.message}).`)
    return false
  } finally {
    calling = false
  }
}

function hangUp() {
  if (mic) { mic.cancelled = true; mic.stop() }
}

$('#to').onchange = () => {
  $('#question').placeholder = $('#to').value ? 'Ask the agent, e.g. what was the hardest part?' : 'Ask about this session, e.g. why did the tests fail?'
  $('#question').focus()
}
$('#call').onclick = () => {
  $('#phone').hidden = !$('#phone').hidden
  if (!$('#phone').hidden) $('#question').focus()
}

$('#phone').onsubmit = async (e) => {
  e.preventDefault()
  const question = $('#question').value.trim()
  if (question && (await callIn({ question }))) $('#question').value = ''
}

$('#mic').onclick = async () => {
  if (mic) return mic.stop()
  if (calling) return
  unlockSound()
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    return tell('No microphone to use. Type your question instead.')
  }
  // Hold the show, so the anchors aren't recorded with you.
  const resume = playing && stage === 'on'
  if (resume) hold()
  const recorder = new MediaRecorder(stream)
  const chunks = []
  const limit = setTimeout(() => recorder.state === 'recording' && recorder.stop(), 15_000)
  recorder.ondataavailable = (e) => chunks.push(e.data)
  recorder.onstop = async () => {
    clearTimeout(limit)
    stream.getTracks().forEach((t) => t.stop())
    mic = undefined
    $('#mic').textContent = '🎙 Speak'
    if (recorder.cancelled) return tell('')
    const mime = recorder.mimeType.split(';')[0]
    const audio = await new Promise((done) => {
      const reader = new FileReader()
      reader.onload = () => done(reader.result.split(',')[1])
      reader.readAsDataURL(new Blob(chunks, { type: mime }))
    })
    if (!(await callIn({ audio, mime })) && resume && held) toggle()
  }
  mic = recorder
  recorder.start()
  $('#mic').textContent = '⏹ Send'
  tell('Listening… press Send when you’re done (15 seconds at most).')
}

// ---------- controls ----------

// Freezes the show where it is.
function hold() {
  playing = false
  held = true
  pausedAt = performance.now()
  voice.pause()
  controls()
}

function toggle() {
  unlockSound()
  if (!show || writing) {
    // Still loading or writing: remember the press and start when it lands.
    wantsPlay = !wantsPlay
    return controls()
  }
  if (stage === 'entering') { stage = 'on'; return go(0, true) } // a second press skips the walk
  if (playing) {
    finishClip()
    hold()
  } else if (held) {
    // Carry on: move the scene's clocks past the time spent paused.
    const away = performance.now() - pausedAt
    sceneStart += away
    spokenAt += away
    held = false
    playing = true
    voice.resume()
    controls()
  } else go(atEnd() ? 0 : index, true)
}

$('#play').onclick = toggle

// A click plays or pauses; a drag looks around the studio.
let drag
canvas.onpointerdown = (e) => {
  drag = { x: e.clientX, y: e.clientY, moved: false }
  canvas.setPointerCapture(e.pointerId)
}
canvas.onpointermove = (e) => {
  if (!drag) return
  const dx = e.clientX - drag.x
  const dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 6) return
  drag = { x: e.clientX, y: e.clientY, moved: true }
  studio?.orbit(dx, dy)
}
canvas.onpointerup = () => {
  if (drag && !drag.moved) toggle()
  drag = null
}
canvas.ondblclick = () => studio?.recentre()
$('#prev').onclick = () => go(index - 1)
$('#next').onclick = () => go(index + 1)
$('#clip').onclick = saveClip
$('#full').onclick = () => canvas.requestFullscreen()
$('#studio').checked = saved('studio', 'on') === 'on'
$('#studio').onchange = () => {
  localStorage.setItem('studio', $('#studio').checked ? 'on' : 'off')
  if ($('#studio').checked && !studio) openStudio()
}

const restartVoice = () => { held = false; unlockSound(); token++; hush(); turn = 0; sceneStart = performance.now(); if (playing && stage === 'on') speak(index, token) }
$('#voice').onchange = () => { localStorage.setItem('engine', $('#voice').value); fillVoices(); restartVoice() }
for (const who of ['a', 'b']) {
  $(`#voice-${who}`).onchange = () => { localStorage.setItem(voiceKey(who), $(`#voice-${who}`).value); restartVoice() }
  $(`#cast-${who}`).add(new Option('Auto', 'auto'))
  for (const [id, a] of Object.entries(AVATARS)) $(`#cast-${who}`).add(new Option(a.outfit === 'business' ? a.label : `${a.label} (${a.outfit})`, id))
  $(`#cast-${who}`).add(new Option('Your own file…', 'pick'))
  $(`#cast-${who}`).onchange = () => {
    const id = $(`#cast-${who}`).value
    if (id !== 'pick') return seat(who, id)
    fillVoices() // show the current choice until a file is picked
    $('#file').dataset.who = who
    $('#file').value = ''
    $('#file').click()
  }
}

async function seat(who, id, model) {
  const before = saved(`cast-${who}`, 'auto')
  if (model) own[who] = model
  localStorage.setItem(`cast-${who}`, id)
  fillVoices()
  restartVoice()
  if (!studio) return
  say('Changing seats…')
  await reseat()
  if (seated[who] === castFor(who)) return say(title)
  delete own[who]
  localStorage.setItem(`cast-${who}`, before)
  fillVoices()
}

// Your own avatar (a TalkingHead-ready .glb) stays in this browser: it is
// never uploaded.
$('#file').onchange = async () => {
  const file = $('#file').files[0]
  const who = $('#file').dataset.who
  if (!file) return
  const gender = $('#own-gender').value
  const cache = await caches.open('avatars')
  await cache.put(`/own-${who}`, new Response(file, { headers: { 'x-gender': gender } }))
  seat(who, 'own', { url: URL.createObjectURL(file), gender })
}

async function restoreOwn() {
  for (const who of ['a', 'b']) {
    const kept = await caches.open('avatars').then((c) => c.match(`/own-${who}`)).catch(() => null)
    if (kept) own[who] = { url: URL.createObjectURL(await kept.blob()), gender: kept.headers.get('x-gender') ?? 'f' }
  }
}

function showCustom() {
  $('#custom').hidden = $('#style').value !== 'custom'
}
// Changing a setting never spends: it shows a kept script or the free one.
function apply() {
  localStorage.setItem('style', $('#style').value)
  localStorage.setItem('custom', $('#custom').value)
  localStorage.setItem('booth', $('#booth').value)
  showCustom()
  fillVoices()
  if (!show) return
  stopClip()
  stopLive()
  present(show.run)
  if (aiAvailable() && !written) say('Press “Write commentary” to hear it in this style.')
}
$('#style').onchange = () => {
  apply()
  if ($('#style').value === 'custom') $('#custom').focus()
}
$('#custom').onchange = apply
$('#booth').onchange = apply
$('#write').onclick = writeScript
$('#redo').onclick = redoScene

for (const [id, s] of Object.entries(STYLES)) $('#style').add(new Option(s.label, id))
$('#style').add(new Option('Your own…', 'custom'))
$('#style').add(new Option('Quick (no AI)', 'none'))
$('#style').value = saved('style', DEFAULT_STYLE)
$('#custom').maxLength = CUSTOM_MAX
$('#custom').value = saved('custom', '')
$('#booth').value = saved('booth', 'duo')
$('#voice').value = saved('engine', 'auto')
if ($('#voice').selectedIndex < 0) $('#voice').value = 'auto'
// A shared link brings its own settings (not saved as the visitor's own).
const query = new URLSearchParams(location.search)
const linked = { take: Number(query.get('take')) || 0, recap: query.get('recap') === '1' }
if (query.get('style') && [...$('#style').options].some((o) => o.value === query.get('style'))) {
  $('#style').value = query.get('style')
  $('#custom').value = (query.get('custom') ?? '').slice(0, CUSTOM_MAX)
  if (['duo', 'solo'].includes(query.get('booth'))) $('#booth').value = query.get('booth')
}
showCustom()

addEventListener('keydown', (e) => {
  if (e.target.closest('input, select') || (e.target.closest('button') && e.key === ' ')) return
  if (e.key === ' ') { e.preventDefault(); toggle() }
  if (e.key === 'ArrowRight') go(index + 1)
  if (e.key === 'ArrowLeft') go(index - 1)
})

requestAnimationFrame(frame)
const ready = restoreOwn().then(() => fetch('/api/voices')).then((r) => r.json()).then((v) => {
  hasOpenAI = v.openai
  const option = $('#voice option[value="openai"]')
  option.disabled = !hasOpenAI
  if (!hasOpenAI) option.textContent = 'OpenAI (no key set)'
  $('#style').disabled = $('#booth').disabled = !hasOpenAI
  fillVoices()
}).catch(() => fillVoices())
const wanted = query.get('run')
channels()
  .then((runs) => load(wanted ?? runs[0]?.id))
  .then(() => $('#studio').checked && openStudio())
  .catch((err) => say(`Couldn't reach NewTv.Dev: ${err.message}`))
