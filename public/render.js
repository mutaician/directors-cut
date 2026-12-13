// Draws one moment of the show on a 1280x720 canvas. Everything is generated
// from the session's data: no image files.

export const W = 1280
export const H = 720

const TONE = {
  open: ['#1b1033', '#ffb347'],
  ask: ['#0d2440', '#6ec6ff'],
  fail: ['#2b0a10', '#ff4d5e'],
  win: ['#06261b', '#3ddc97'],
  build: ['#12161f', '#b69cff'],
  finale: ['#22160a', '#ffd166'],
}
const SERIF = 'Georgia, "Times New Roman", serif'
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MONO = 'ui-monospace, "JetBrains Mono", Menlo, monospace'

const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3

function wrap(ctx, text, max, maxLines) {
  const lines = []
  let line = ''
  for (const word of String(text).split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width <= max) { line = next; continue }
    if (line) lines.push(line)
    line = word
    while (ctx.measureText(line).width > max) line = `${line.slice(0, -2)}…`
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) return [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1].replace(/.{2}$/, '')}…`]
  return lines
}

// A long line of speech gets smaller type rather than being cut off.
function captionLines(ctx, text, max, size) {
  for (const px of [size, size - 2, size - 4]) {
    ctx.font = `${px}px ${SANS}`
    const lines = wrap(ctx, text, max, 3)
    if (lines.length <= 2) return lines
  }
  return wrap(ctx, text, max, 2)
}

function backdrop(ctx, scene, t) {
  const [base, glow] = TONE[scene.kind]
  ctx.fillStyle = base
  ctx.fillRect(0, 0, W, H)
  const x = W / 2 + Math.sin(t / 2.4) * 340
  const g = ctx.createRadialGradient(x, -80, 40, x, -80, 900)
  g.addColorStop(0, `${glow}55`)
  g.addColorStop(1, `${glow}00`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  // Drifting dust in the studio lights.
  ctx.fillStyle = '#ffffff22'
  for (let i = 0; i < 60; i++) {
    const px = (i * 211 + t * (8 + (i % 5) * 4)) % W
    const py = (i * 127 + Math.sin(t + i) * 12) % H
    ctx.fillRect(px, py, 2, 2)
  }
}

function confetti(ctx, t) {
  const colors = ['#3ddc97', '#ffd166', '#6ec6ff', '#ff7aa2']
  for (let i = 0; i < 140; i++) {
    const speed = 140 + (i % 7) * 45
    const y = -30 - (i % 11) * 30 + t * speed
    if (y > H) continue
    const x = (i * 97) % W + Math.sin(t * 3 + i) * 24
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(t * 4 + i)
    ctx.fillStyle = colors[i % colors.length]
    ctx.fillRect(-5, -3, 10, 6)
    ctx.restore()
  }
}

// The commentators: the director in a beret, and a sidekick with headphones.
function face(ctx, { x, y, scale, who }, scene, t, mouth) {
  const talking = mouth > 0.04
  const bob = Math.sin(t * 2.2 + (who === 'b' ? 1.7 : 0)) * 5 - (talking ? 4 : 0)
  const accent = TONE[scene.kind][1]
  ctx.save()
  ctx.translate(x, y + bob)
  ctx.scale(scale, scale)
  ctx.fillStyle = who === 'b' ? '#bfe3ff' : '#f4ead5'
  ctx.beginPath()
  ctx.roundRect(-58, -48, 116, 102, who === 'b' ? 50 : 34)
  ctx.fill()
  ctx.fillStyle = accent
  if (who === 'b') {
    ctx.lineWidth = 9
    ctx.strokeStyle = '#2b2638'
    ctx.beginPath()
    ctx.arc(0, -6, 66, Math.PI * 1.08, Math.PI * 1.92)
    ctx.stroke()
    for (const dx of [-64, 64]) {
      ctx.beginPath()
      ctx.roundRect(dx - 11, -20, 22, 38, 9)
      ctx.fill()
    }
  } else {
    ctx.beginPath()
    ctx.ellipse(6, -52, 56, 18, -0.14, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(10, -78, 6, 12)
  }
  ctx.fillStyle = '#17121f'
  const blink = (t + (who === 'b' ? 1.1 : 0)) % 3.7 < 0.12 ? 2 : 11
  const worried = scene.kind === 'fail'
  for (const dx of [-24, 24]) {
    ctx.beginPath()
    ctx.ellipse(dx, -10, 8, blink, 0, 0, Math.PI * 2)
    ctx.fill()
    if (worried) {
      ctx.save()
      ctx.translate(dx, -30)
      ctx.rotate(dx < 0 ? -0.35 : 0.35)
      ctx.fillRect(-13, -2, 26, 4)
      ctx.restore()
    }
  }
  const open = talking ? 4 + mouth * 20 : 3
  ctx.beginPath()
  if (worried && !talking) {
    ctx.arc(0, 32, 14, Math.PI * 1.15, Math.PI * 1.85)
    ctx.lineWidth = 4
    ctx.strokeStyle = '#17121f'
    ctx.stroke()
  } else {
    ctx.ellipse(0, 24, 15, open / 1.4, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function codePanel(ctx, code, t, y, height, width, big = false) {
  ctx.fillStyle = '#05060ad9'
  ctx.beginPath()
  ctx.roundRect(72, y, width, height, 16)
  ctx.fill()
  ;['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.arc(100 + i * 24, y + 24, 7, 0, Math.PI * 2)
    ctx.fill()
  })
  const colors = { cmd: '#e8e8f0', err: '#ff7b86', ok: '#72efb0', add: '#9ff0b8' }
  const size = big ? 27 : 21
  const gap = Math.round(size * 1.48)
  ctx.font = `${size}px ${MONO}`
  let budget = Math.floor(t * 90) // characters typed so far
  code.forEach((line, i) => {
    const ly = y + 70 + i * gap
    if (budget <= 0 || ly > y + height - 14) return
    const text = `${line.cls === 'add' ? '+ ' : ''}${line.text.replace(/\t/g, '  ')}`
    ctx.fillStyle = colors[line.cls]
    ctx.fillText(text.slice(0, budget), 100, ly, width - 50)
    budget -= text.length
  })
}

function meter(ctx, tension) {
  const x = W - 62
  ctx.fillStyle = '#ffffff1c'
  ctx.fillRect(x, 140, 16, 300)
  ctx.fillStyle = tension > 0.6 ? '#ff4d5e' : tension > 0.3 ? '#ffd166' : '#3ddc97'
  ctx.fillRect(x, 440 - 300 * tension, 16, 300 * tension)
  ctx.save()
  ctx.translate(x - 10, 440)
  ctx.rotate(-Math.PI / 2)
  ctx.font = `700 15px ${SANS}`
  ctx.fillStyle = '#ffffff99'
  ctx.fillText('DRAMA', 0, 0)
  ctx.restore()
}

// `now` is who is speaking and saying what, at this instant.
// A quoted viewer or agent, as an on-screen card.
function card(ctx, { label, text }, y, width, accent) {
  ctx.font = `28px ${SANS}`
  const lines = wrap(ctx, `“${text}”`, width - 80, 5)
  const height = 76 + lines.length * 40
  ctx.fillStyle = '#0b0910e6'
  ctx.beginPath()
  ctx.roundRect(72, y, width, height, 16)
  ctx.fill()
  ctx.fillStyle = accent
  ctx.fillRect(72, y, 8, height)
  ctx.font = `800 18px ${SANS}`
  ctx.fillText(label, 108, y + 40)
  ctx.fillStyle = '#fff'
  ctx.font = `28px ${SANS}`
  lines.forEach((line, i) => ctx.fillText(line, 108, y + 84 + i * 40))
}

// The agent joins as a remote guest.
function guest(ctx, x, y, t, mouth) {
  ctx.save()
  ctx.fillStyle = '#07151a'
  ctx.strokeStyle = '#3ddc97'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.roundRect(x, y, 300, 220, 14)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#3ddc97'
  ctx.font = `800 16px ${SANS}`
  ctx.fillText('● THE AGENT · LIVE LINK', x + 18, y + 30)
  ctx.font = `600 12px ${SANS}`
  ctx.textAlign = 'center'
  ctx.fillText('voiced by AI from the recording', x + 150, y + 212)
  ctx.textAlign = 'left'
  for (const dx of [105, 195]) ctx.fillRect(x + dx - 16, y + 76, 32, t % 2.9 < 0.12 ? 4 : 28)
  for (let i = 0; i < 9; i++) {
    const h = 6 + mouth * 62 * Math.abs(Math.sin(t * 11 + i * 1.3))
    ctx.fillRect(x + 82 + i * 16, y + 164 - h / 2, 9, h)
  }
  ctx.restore()
}

function ticker(ctx, items, clock) {
  if (!items?.length) return
  ctx.save()
  ctx.fillStyle = '#ffd166'
  ctx.fillRect(0, H - 108, W, 30)
  ctx.beginPath()
  ctx.rect(0, H - 108, W, 30)
  ctx.clip()
  ctx.fillStyle = '#17121f'
  ctx.font = `700 17px ${SANS}`
  ctx.textAlign = 'left' // the studio overlay leaves it right-aligned
  const text = `${items.join('   ◆   ')}   ◆   `
  const width = ctx.measureText(text).width
  for (let x = -((clock * 90) % width); x < W; x += width) ctx.fillText(text, x, H - 87)
  ctx.restore()
}

// What the studio's video wall shows during a scene (1024 x 576).
export function drawWall(ctx, show, index, t, now) {
  const scene = show.scenes[index]
  const accent = TONE[scene.kind][1]
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const g = ctx.createLinearGradient(0, 0, 1024, 576)
  g.addColorStop(0, TONE[scene.kind][0])
  g.addColorStop(1, '#0b0910')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 1024, 576)
  if (now.who === 'agent') {
    ctx.scale(2.3, 2.3)
    guest(ctx, 72, 18, t, now.mouth)
  } else {
    ctx.fillStyle = '#fff'
    ctx.font = `700 ${scene.code || scene.card ? 46 : 68}px ${SERIF}`
    let y = scene.code || scene.card ? 70 : scene.stats ? 130 : 220
    for (const line of wrap(ctx, scene.headline, 940, scene.code || scene.card ? 2 : 4)) {
      ctx.fillText(line, 44, y)
      y += ctx.font.includes('46px') ? 56 : 82
    }
    if (scene.code) {
      ctx.translate(-44, 0)
      codePanel(ctx, scene.code, Math.max(0, t - 0.4), y - 20, 560 - y + 20, 978, true)
    } else if (scene.card) {
      ctx.translate(-30, 0)
      card(ctx, scene.card, y - 10, 960, accent)
    } else if (scene.stats) {
      const boxes = [['steps', scene.stats.steps], ['files', scene.stats.files], ['failures', scene.stats.failures], ['comebacks', scene.stats.comebacks]]
      boxes.forEach(([label, value], i) => {
        const p = ease((t - 0.3 - i * 0.15) / 0.9)
        ctx.fillStyle = accent
        ctx.font = `700 96px ${SERIF}`
        ctx.fillText(String(Math.round(value * p)), 44 + i * 245, 400)
        ctx.fillStyle = '#ffffffaa'
        ctx.font = `30px ${SANS}`
        ctx.fillText(label, 44 + i * 245, 448)
      })
    }
  }
  ctx.restore()
}

const NAMES = { a: 'ANCHOR', b: 'ANALYST', agent: 'THE AGENT' }

// Banner, station bug, ticker and lower third, shared by both kinds of picture.
function chrome(ctx, show, scene, now) {
  const accent = TONE[scene.kind][1]
  ctx.textAlign = 'left'
  ctx.font = `800 22px ${SANS}`
  ctx.fillStyle = accent
  ctx.fillRect(40, 36, ctx.measureText(scene.kicker).width + 28, 40)
  ctx.fillStyle = '#17121f'
  ctx.fillText(scene.kicker, 54, 64)
  ctx.textAlign = 'right'
  ctx.font = `800 19px ${SANS}`
  const bug = `${show.live ? '● LIVE  ' : ''}DIRECTOR'S CUT${scene.when ? `  ·  ${scene.when}` : ''}`
  const wide = ctx.measureText(bug).width
  ctx.fillStyle = '#000000b3'
  ctx.fillRect(W - 54 - wide, 36, wide + 28, 40)
  ctx.fillStyle = '#ffffffdd'
  ctx.fillText(bug, W - 40, 63)
  ticker(ctx, show.ticker, now.clock)
  if (now.note) {
    ctx.fillStyle = '#ffffffc0'
    ctx.font = `700 18px ${SANS}`
    ctx.fillText(now.note, W - 40, H - 122)
  }
  ctx.textAlign = 'left'
  const color = now.who === 'b' ? '#8fd0ff' : now.who === 'agent' ? '#3ddc97' : accent
  ctx.fillStyle = '#000000d0'
  ctx.fillRect(0, H - 78, W, 78)
  ctx.fillStyle = color
  ctx.fillRect(0, H - 78, W, 3)
  ctx.font = `800 14px ${SANS}`
  ctx.fillText(now.names?.[now.who] || (NAMES[now.who] ?? ''), 48, H - 56)
  ctx.fillStyle = now.who === 'a' ? '#fff' : color
  captionLines(ctx, now.caption, W - 100, 23).forEach((line, i) => ctx.fillText(line, 48, H - 32 + i * 26))
}

// The broadcast as seen through the studio cameras.
function broadcast(ctx, studio, show, index, t, now) {
  const scene = show.scenes[index]
  drawWall(studio.wall, show, index, t, now)
  const speaker = now.who === 'b' && now.duo ? 'b' : 'a'
  if (now.shot === 'screen' && scene.code && now.who !== 'agent') {
    // The code takes the screen, the speaker stays in a corner window.
    backdrop(ctx, scene, t)
    ctx.fillStyle = '#fff'
    ctx.font = `700 30px ${SERIF}`
    ctx.fillText(wrap(ctx, scene.headline, 1100, 1)[0], 60, 126)
    codePanel(ctx, scene.code, Math.max(0, t - 0.4), 150, 440, 1160, true)
    const view = studio.render(speaker, { duo: now.duo, clock: t, angle: 0, speaker: now.who })
    ctx.drawImage(view, 280, 40, 720, 640, 992, 380, 230, 205)
    ctx.strokeStyle = TONE[scene.kind][1]
    ctx.lineWidth = 3
    ctx.strokeRect(992, 380, 230, 205)
  } else {
    let shot = now.who === 'agent' || now.shot === 'wide' || now.shot === 'screen' ? 'wide' : speaker
    // The programme opens with a sweep across the studio.
    if (index === 0 && t < 6 && !now.walkedOn) shot = 'open'
    // A different angle each time the camera cuts.
    const angle = index * 3 + (now.turn ?? 0)
    ctx.drawImage(studio.render(shot, { duo: now.duo, clock: t, angle, speaker: now.who }), 0, 0, W, H)
    if (shot === 'a' || shot === 'b') {
      ctx.fillStyle = '#000000a6'
      ctx.fillRect(40, H - 172, 560, 44)
      ctx.fillStyle = '#fff'
      ctx.font = `700 22px ${SERIF}`
      ctx.fillText(wrap(ctx, scene.headline, 530, 1)[0], 56, H - 143)
    }
  }
  if (scene.kind === 'win') confetti(ctx, t)
  chrome(ctx, show, scene, now)
}

// Words on the studio's video wall before the show starts.
function titleCard(pen, title, recap) {
  pen.save()
  pen.fillStyle = '#17112b'
  pen.fillRect(0, 0, 1024, 576)
  pen.textAlign = 'center'
  pen.textBaseline = 'alphabetic'
  pen.fillStyle = '#ffb347'
  pen.font = `800 34px ${SANS}`
  pen.fillText(recap ? '60-SECOND RECAP' : 'TONIGHT ON DIRECTOR’S CUT', 512, 170)
  pen.fillStyle = '#f4ead5'
  pen.font = `700 76px ${SERIF}`
  wrap(pen, title, 900, 3).forEach((line, i) => pen.fillText(line, 512, 290 + i * 88))
  pen.restore()
}

// The set before the programme: empty, then the anchors walking on.
function lobby(ctx, show, now) {
  const studio = now.studio
  const entering = now.stage === 'entering'
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  if (studio) {
    titleCard(studio.wall, show.title, now.recap)
    ctx.drawImage(studio.render(entering ? 'entrance' : 'empty', { duo: now.duo, clock: now.since, angle: 0, speaker: null, walk: entering ? now.since : -1 }), 0, 0, W, H)
  } else {
    ctx.fillStyle = '#100c1f'
    ctx.fillRect(0, 0, W, H)
  }
  ctx.textAlign = 'center'
  if (!entering) {
    ctx.fillStyle = '#000000e0'
    ctx.fillRect(0, H - 190, W, 190)
    ctx.fillStyle = '#f4ead5'
    ctx.font = `700 46px ${SERIF}`
    ctx.fillText('Welcome to Director’s Cut', W / 2, H - 122)
    ctx.fillStyle = '#ffffffc8'
    ctx.font = `500 23px ${SANS}`
    ctx.fillText('Real agent sessions, told as a live show by two anchors.', W / 2, H - 80)
    ctx.fillStyle = '#ffb347'
    ctx.font = `800 22px ${SANS}`
    ctx.fillText(studio ? now.note || '▶  PRESS PLAY TO BEGIN' : 'SETTING UP THE STUDIO…', W / 2, H - 36)
  }
  ctx.restore()
}

export function draw(ctx, show, index, t, now) {
  if (now.stage && now.stage !== 'on') return lobby(ctx, show, now)
  if (now.studio) {
    ctx.save()
    ctx.textBaseline = 'alphabetic'
    broadcast(ctx, now.studio, show, index, t, now)
    ctx.restore()
    return
  }
  const scene = show.scenes[index]
  const accent = TONE[scene.kind][1]
  const full = now.shot === 'screen' && scene.code // the code takes the screen
  const close = (now.shot === 'a' || now.shot === 'b') && now.who !== 'agent'
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  backdrop(ctx, scene, t)
  if (scene.kind === 'fail' && t < 0.6) ctx.translate(Math.sin(t * 90) * 14 * (0.6 - t), 0)

  const slide = (1 - ease(t / 0.55)) * 60
  ctx.globalAlpha = ease(t / 0.4)
  // Banner
  ctx.font = `800 22px ${SANS}`
  ctx.fillStyle = accent
  ctx.fillRect(60, 48 - slide / 3, ctx.measureText(scene.kicker).width + 28, 38)
  ctx.fillStyle = '#17121f'
  ctx.fillText(scene.kicker, 74, 75 - slide / 3)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#ffffff99'
  ctx.font = `700 18px ${SANS}`
  ctx.fillText(`${show.live ? '● LIVE  ' : ''}DIRECTOR'S CUT${scene.when ? `  ·  ${scene.when}` : ''}`, W - 40, 72)
  ctx.textAlign = 'left'

  const hasPanel = scene.code || scene.card
  const size = full ? 30 : hasPanel ? 40 : close ? 48 : 68
  ctx.fillStyle = '#fff'
  ctx.font = `700 ${size}px ${SERIF}`
  const width = close && !hasPanel ? 720 : 1080
  let y = hasPanel ? 150 : close ? 220 : 210
  for (const line of wrap(ctx, scene.headline, width, hasPanel ? 2 : 4)) {
    ctx.fillText(line, 72 + slide, y)
    y += size * 1.18
  }
  if (scene.sub && !full) {
    ctx.fillStyle = '#ffffffa0'
    ctx.font = `24px ${MONO}`
    ctx.fillText(scene.sub, 72 + slide, y - size * 0.3)
    y += 34
  }
  ctx.globalAlpha = 1
  const typed = Math.max(0, t - 0.4)
  if (full) codePanel(ctx, scene.code, typed, 180, 410, 1136, true)
  else if (scene.code) codePanel(ctx, scene.code, typed, y - 10, 590 - y, close ? 720 : now.duo ? 880 : 960)
  else if (scene.card) card(ctx, scene.card, y, close ? 720 : 860, accent)

  if (scene.stats) {
    const boxes = [['steps', scene.stats.steps], ['files', scene.stats.files], ['failures', scene.stats.failures], ['comebacks', scene.stats.comebacks]]
    boxes.forEach(([label, value], i) => {
      const x = 72 + i * 220
      const p = ease((t - 0.3 - i * 0.15) / 0.9)
      ctx.globalAlpha = p
      ctx.fillStyle = accent
      ctx.font = `700 76px ${SERIF}`
      ctx.fillText(String(Math.round(value * p)), x, 500)
      ctx.fillStyle = '#ffffff99'
      ctx.font = `22px ${SANS}`
      ctx.fillText(label, x, 536)
    })
    ctx.globalAlpha = 1
  }

  meter(ctx, scene.tension)
  const speaking = (who) => (now.who === who ? now.mouth : 0)
  const at = (who, x, y2, scale) => face(ctx, { x, y: y2, scale, who }, scene, t, speaking(who))
  if (now.who === 'agent') guest(ctx, 900, full ? 360 : 260, t, now.mouth)
  if (full) {
    at(now.who === 'b' ? 'b' : 'a', W - 110, H - 170, 0.62)
  } else if (close) {
    at(now.who === 'b' ? 'b' : 'a', 1030, 420, 2.3)
  } else if (now.duo) {
    at('b', W - 232, H - 160, 0.78)
    at('a', W - 112, H - 160, 0.78)
  } else at('a', W - 130, H - 170, 1)
  if (scene.kind === 'win') confetti(ctx, t)
  ticker(ctx, show.ticker, now.clock)

  if (now.note) {
    ctx.fillStyle = '#ffffffb0'
    ctx.font = `700 18px ${SANS}`
    ctx.textAlign = 'right'
    ctx.fillText(now.note, W - 40, H - 120)
    ctx.textAlign = 'left'
  }

  // Lower third: what is being said, in the colour of whoever is saying it.
  const color = now.who === 'b' ? '#8fd0ff' : now.who === 'agent' ? '#3ddc97' : accent
  ctx.fillStyle = '#000000d0'
  ctx.fillRect(0, H - 78, W, 78)
  ctx.fillStyle = color
  ctx.fillRect(0, H - 78, W, 3)
  ctx.fillStyle = now.who === 'a' ? '#fff' : color
  const caption = captionLines(ctx, now.caption, W - 100, 25)
  caption.forEach((line, i) => ctx.fillText(line, 48, H - (caption.length === 1 ? 30 : 45) + i * 30))
  ctx.restore()
}
