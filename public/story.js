// The story engine: turns a recorded agent session into a short show.
// Pure functions, no DOM, so it runs in the browser and in tests.

const MAX_SCENES = 11

export function clean(text, max = 200) {
  const s = String(text ?? '')
    .replace(/<\/?[a-z_-]+[^>]*>/gi, ' ')
    .replace(/\[(Image #\d+|redacted)\]/gi, ' ')
    .replace(/^\s*(Next|Replied):\s*/i, '')
    .replace(/https?:\/\/\S+/g, 'a link')
    .replace(/[*_`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

const NOISE = /^(yes|no|ok|okay|sure|continue|go|go ahead|done|wait|thanks|i have (accepted|agreed)|i've (accepted|agreed)|coding session|continued:)\b/i
export const isNoise = (text) => clean(text).length < 12 || NOISE.test(clean(text))

const titleCase = (s) => s.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim()
const firstSentence = (s) => (s.match(/^.{12,}?[.!?](\s|$)/)?.[0] ?? s).trim()

// A readable name. Raw first prompts make poor titles, so prefer what the
// agent wrote in a README, then the project folder, then the first real ask.
export function makeTitle(run) {
  for (const step of run.steps ?? []) {
    for (const file of step.files ?? []) {
      if (!/(^|\/)README\.md$/i.test(file.path)) continue
      const heading = String(file.diff ?? '').match(/^\+\s*#\s+(.{3,60})$/m)?.[1]
      if (heading) return clean(heading, 48)
    }
  }
  const goal = clean(run.goal ?? run.task, 400)
  if (goal && !isNoise(goal) && goal.length <= 48) return goal
  if (run.project && !/^(tmp|home|projects?|src|app)$/i.test(run.project)) return titleCase(run.project).slice(0, 48)
  return clean(goal, 48) || 'An untitled session'
}

const isRequest = (s) => s.type === 'milestone' && /^Next:/i.test(s.text ?? '')
const commandOf = (s) => String(s.input?.command ?? '')
// Searching and looking around "fail" all the time without anything being wrong.
const PROBE = /^\s*(cd [^;&|]+(&&|;)\s*)?(ls|cat|grep|rg|which|test|find|head|stat)\b/
export const isFailure = (s) => s.ok === false && !(PROBE.test(commandOf(s)) && !/error|fail|exception/i.test(s.output ?? ''))
const keyOf = (s) => {
  const cmd = commandOf(s).replace(/^\s*cd [^;&|]+(&&|;)\s*/, '')
  return cmd ? cmd.split(/\s+/).slice(0, 2).join(' ') : String(s.text ?? '').toLowerCase()
}

export function errorLine(output) {
  const lines = String(output ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
  const hit = lines.find((l) => /error|fail|not found|denied|exception|cannot|refused|timeout/i.test(l))
  return (hit ?? lines.at(-1) ?? 'No output, just silence.').slice(0, 110)
}

// Failures, grouped with the retry that finally worked.
export function findFights(steps) {
  const fights = []
  const used = new Set()
  steps.forEach((step, i) => {
    if (used.has(i) || !isFailure(step)) return
    const key = keyOf(step)
    let attempts = 1
    let win = -1
    for (let j = i + 1; j < Math.min(steps.length, i + 25); j++) {
      if (keyOf(steps[j]) !== key) continue
      used.add(j)
      if (isFailure(steps[j])) attempts++
      else if (steps[j].ok !== false) { win = j; break }
    }
    fights.push({ fail: i, win, attempts })
  })
  return fights
}

const added = (file) => String(file.diff ?? '').split('\n').filter((l) => l.startsWith('+'))

export function findBuilds(steps) {
  const seen = new Set()
  return steps
    .flatMap((s, i) => (s.files ?? []).map((f) => ({ i, path: f.path, lines: added(f) })))
    .filter((b) => b.lines.length >= 5)
    .sort((a, b) => b.lines.length - a.lines.length)
    .filter((b) => !seen.has(b.path) && seen.add(b.path))
    .slice(0, 3)
}

// Spread picks across the whole session rather than bunching at the start.
function spread(list, n) {
  if (list.length <= n) return list
  return Array.from({ length: n }, (_, k) => list[Math.round((k * (list.length - 1)) / (n - 1 || 1))])
}

const pick = (list, seed) => list[seed % list.length]
export const minutes = (ms) => {
  const m = Math.round((ms ?? 0) / 60000)
  return m < 1 ? 'seconds in' : m < 60 ? `${m} min in` : `${Math.floor(m / 60)} h ${m % 60} min in`
}
const codeLines = (lines, cls, n = 9) => lines.slice(0, n).map((text) => ({ text: String(text).slice(0, 84), cls }))

export function buildShow(run) {
  const steps = run.steps ?? []
  const title = makeTitle(run)
  const agent = run.agent?.name || 'An agent'
  const requests = steps.map((s, i) => ({ s, i })).filter(({ s }) => isRequest(s) && !isNoise(s.text))
  const fights = findFights(steps)
  const builds = findBuilds(steps)
  const files = new Set(steps.flatMap((s) => (s.files ?? []).map((f) => f.path)))
  const failures = steps.filter(isFailure).length
  const comebacks = fights.filter((f) => f.win >= 0).length
  const stats = { steps: steps.length, files: files.size, failures, comebacks }

  const goal = [run.goal, ...requests.map((r) => r.s.text)].map((t) => clean(t, 400)).find((t) => t && !isNoise(t))
  const opening = {
    kind: 'open', at: -1, kicker: run.live ? 'LIVE NOW · PREVIOUSLY ON' : 'PREVIOUSLY ON', headline: title,
    sub: goal ? clean(firstSentence(goal), 130) : `${agent} at work`,
    say: `Previously, on ${title}. ${agent} has taken ${steps.length} steps${failures ? `, and hit trouble ${failures} ${failures === 1 ? 'time' : 'times'}` : ', without a single failure so far'}.`,
  }

  const middle = []
  // The comebacks that took the most tries make the best drama.
  const bestFights = [...fights].sort((a, b) => (b.win >= 0) - (a.win >= 0) || b.attempts - a.attempts).slice(0, 3)
  for (const [n, fight] of bestFights.entries()) {
    const s = steps[fight.fail]
    const what = clean(s.text, 90) || 'A step'
    middle.push({
      kind: 'fail', at: fight.fail, order: 0, kicker: 'TROUBLE', headline: what,
      code: [{ text: `$ ${commandOf(s).split('\n')[0].slice(0, 80)}`, cls: 'cmd' }, { text: errorLine(s.output), cls: 'err' }],
      say: pick([`Uh oh. ${what}, and it blew up.`, `Trouble. ${what} did not go to plan.`, `And it's a miss! ${what}.`], n),
    })
    if (fight.win >= 0) {
      const w = steps[fight.win]
      const tries = fight.attempts === 1 ? 'on the very next try' : `after ${fight.attempts} failed tries`
      middle.push({
        kind: 'win', at: fight.win, order: 1, kicker: 'THE COMEBACK', headline: clean(w.text, 90) || 'It works',
        sub: `Fixed ${tries}`,
        code: [{ text: `$ ${commandOf(w).split('\n')[0].slice(0, 80)}`, cls: 'cmd' }, ...codeLines(String(w.output ?? '').split('\n').filter((l) => l.trim()).slice(-4), 'ok', 4)],
        say: pick([`But look at that! Fixed ${tries}.`, `Back on their feet, ${tries}. Beautiful.`, `They got past it ${tries}. The crowd goes wild.`], n),
      })
    }
  }
  for (const b of builds) {
    middle.push({
      kind: 'build', at: b.i, kicker: 'ON THE WORKBENCH', headline: b.path, sub: `+${b.lines.length} lines`,
      code: codeLines(b.lines.map((l) => l.slice(1)), 'add', 11),
      say: `Big move. ${b.lines.length} new lines land in ${b.path.split('/').at(-1)}.`,
    })
  }
  for (const [n, { s, i }] of spread(requests, Math.max(0, Math.min(3, MAX_SCENES - 2 - middle.length))).entries()) {
    const ask = clean(s.text, 150)
    middle.push({
      kind: 'ask', at: i, kicker: 'THE HUMAN SPEAKS', headline: `“${ask}”`,
      say: `${pick(['Then the human steps in', 'A new request from the director chair', 'Plot twist from the human'], n)}: ${clean(ask, 110)}`,
    })
  }
  middle.sort((a, b) => a.at - b.at || (a.order ?? 0) - (b.order ?? 0))
  const scenes = middle.slice(0, MAX_SCENES - 2)

  const last = steps.at(-1)
  const answer = clean(run.answer, 400)
  // What it is doing is a better closing line than a paragraph of its chat.
  const lastAction = steps.findLast((s) => s.type === 'command' || s.type === 'edit') ?? last
  const ending = run.live || !answer ? clean(lastAction?.text, 90) : clean(firstSentence(answer), 110)
  const finale = {
    kind: 'finale', at: steps.length, kicker: run.live ? 'STILL ROLLING' : "THAT'S A WRAP", headline: ending || title, stats,
    say: run.live
      ? `And we are still rolling. Latest move: ${ending || 'thinking'}.`
      : `That's a wrap. ${stats.files} files touched, ${comebacks} ${comebacks === 1 ? 'comeback' : 'comebacks'}. ${clean(ending, 110)}`,
  }

  // Tension rises with each failure and drops with each comeback.
  let tension = 0.15
  const all = [opening, ...scenes, finale]
  for (const scene of all) {
    if (scene.kind === 'fail') tension = Math.min(1, tension + 0.35)
    if (scene.kind === 'win') tension = Math.max(0.1, tension - 0.4)
    scene.tension = tension
    scene.when = scene.at >= 0 && steps[scene.at] ? minutes(steps[scene.at].t) : ''
  }
  return { id: run.id, title, agent, live: !!run.live, stats, scenes: all }
}

export const turnsOf = (scene) => scene.turns ?? [{ who: 'a', say: scene.say }]

const wordsIn = (text) => String(text).split(/\s+/).filter(Boolean).length

// About a minute of the episode: the hook, the two moments with most at stake
// (in the order they aired) and the ending. It reuses lines that already exist,
// so a recap costs nothing new.
export function recapScenes(scenes, budget = 130) {
  const rank = { win: 3, fail: 2, build: 1 }
  const middle = scenes.slice(1, -1)
  const best = [...middle].sort((a, b) => (rank[b.kind] ?? 0) - (rank[a.kind] ?? 0) || (b.tension ?? 0) - (a.tension ?? 0)).slice(0, 2)
  const picked = scenes.length < 3 ? scenes : [scenes[0], ...middle.filter((s) => best.includes(s)), scenes.at(-1)]
  const share = Math.floor(budget / picked.length)
  return picked.map((scene) => {
    let spent = 0
    // Whole lines only, so their signatures still hold; always at least one.
    const fits = (text, i) => (spent += wordsIn(text)) <= share || i === 0
    if (!scene.turns) return { ...scene, say: (scene.say.match(/[^.!?]+[.!?]*\s*/g) ?? [scene.say]).filter(fits).join('').trim() }
    const turns = []
    for (const [i, turn] of scene.turns.entries()) {
      if (!fits(turn.say, i)) break
      turns.push(turn)
    }
    return { ...scene, turns, say: turns.map((t) => t.say).join(' ') }
  })
}

// What happened after step `after`, for a show that is following a live session:
// up to two fresh moments, then where things stand now.
export function buildUpdate(run, after) {
  const steps = (run.steps ?? []).slice(after)
  if (!steps.length) return []
  const scenes = buildShow({ ...run, answer: run.answer, steps }).scenes.slice(1)
  const now = scenes.pop()
  const rank = { win: 0, fail: 1, ask: 2, build: 3 }
  const moments = [...scenes].sort((a, b) => rank[a.kind] - rank[b.kind]).slice(0, 2).sort((a, b) => a.at - b.at)
  for (const scene of moments) scene.at += after
  now.at = after + steps.length
  now.kicker = run.live ? 'JUST NOW' : "THAT'S A WRAP"
  delete now.stats
  now.say = run.live ? `Latest from the floor: ${now.headline}.` : `And that is the end of the session. ${now.headline}.`
  return [...moments, now]
}

// Say file names the way a person would.
export const speakable = (text) => String(text).replace(/(\w)\.(?=[a-z]{1,4}\b)/gi, '$1 dot ').replace(/[_/\\]+/g, ' ').replace(/[“”"]/g, '')
