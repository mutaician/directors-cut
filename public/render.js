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

function codePanel(ctx, code, t, y, height, width) {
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
  ctx.font = `21px ${MONO}`
  let budget = Math.floor(t * 90) // characters typed so far
  code.forEach((line, i) => {
    const ly = y + 70 + i * 31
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
export function draw(ctx, show, index, t, now) {
  const scene = show.scenes[index]
  const accent = TONE[scene.kind][1]
  ctx.save()
  ctx.textBaseline = 'alphabetic'
  backdrop(ctx, scene, t)
  if (scene.kind === 'fail' && t < 0.6) ctx.translate(Math.sin(t * 90) * 14 * (0.6 - t), 0)

  const slide = (1 - ease(t / 0.55)) * 60
  ctx.globalAlpha = ease(t / 0.4)
  ctx.fillStyle = accent
  ctx.font = `800 24px ${SANS}`
  ctx.fillText(scene.kicker, 72, 92 - slide / 3)
  if (scene.when) {
    ctx.fillStyle = '#ffffff88'
    ctx.textAlign = 'right'
    ctx.font = `20px ${SANS}`
    ctx.fillText(scene.when, W - 100, 92)
    ctx.textAlign = 'left'
  }

  const big = scene.kind === 'open'
  const size = big ? 80 : scene.code ? 40 : 52
  ctx.fillStyle = '#fff'
  ctx.font = `700 ${size}px ${SERIF}`
  const lines = wrap(ctx, scene.headline, 1040, scene.code ? 2 : big ? 3 : 4)
  let y = big ? 230 : 160
  for (const line of lines) {
    ctx.fillText(line, 72 + slide, y)
    y += size * 1.18
  }
  if (scene.sub) {
    ctx.fillStyle = '#ffffffb0'
    ctx.font = `28px ${SANS}`
    y -= size * 0.45
    for (const line of wrap(ctx, scene.sub, 1000, 2)) {
      y += 34
      ctx.fillText(line, 72 + slide, y)
    }
    y += 46
  }
  ctx.globalAlpha = 1
  if (scene.code) codePanel(ctx, scene.code, Math.max(0, t - 0.5), y - 10, 620 - y + 10, now.duo ? 900 : 960)

  if (scene.stats) {
    const boxes = [['steps', scene.stats.steps], ['files', scene.stats.files], ['failures', scene.stats.failures], ['comebacks', scene.stats.comebacks]]
    boxes.forEach(([label, value], i) => {
      const x = 72 + i * 250
      const p = ease((t - 0.4 - i * 0.15) / 0.9)
      ctx.globalAlpha = p
      ctx.fillStyle = accent
      ctx.font = `700 76px ${SERIF}`
      ctx.fillText(String(Math.round(value * p)), x, 520)
      ctx.fillStyle = '#ffffff99'
      ctx.font = `22px ${SANS}`
      ctx.fillText(label, x, 556)
    })
    ctx.globalAlpha = 1
  }

  meter(ctx, scene.tension)
  const speaking = (who) => (now.who === who ? now.mouth : 0)
  if (now.duo) {
    face(ctx, { x: W - 232, y: H - 130, scale: 0.78, who: 'b' }, scene, t, speaking('b'))
    face(ctx, { x: W - 112, y: H - 130, scale: 0.78, who: 'a' }, scene, t, speaking('a'))
  } else face(ctx, { x: W - 130, y: H - 140, scale: 1, who: 'a' }, scene, t, now.mouth)
  if (scene.kind === 'win') confetti(ctx, t)

  if (now.note) {
    ctx.fillStyle = '#ffffffb0'
    ctx.font = `700 18px ${SANS}`
    ctx.textAlign = 'right'
    ctx.fillText(now.note, W - 40, H - 92)
    ctx.textAlign = 'left'
  }

  // Lower third: what is being said, in the colour of whoever is saying it.
  const color = now.who === 'b' ? '#8fd0ff' : accent
  ctx.fillStyle = '#000000b3'
  ctx.fillRect(0, H - 76, W, 76)
  ctx.fillStyle = color
  ctx.fillRect(0, H - 76, W, 3)
  ctx.fillStyle = now.who === 'b' ? color : '#fff'
  ctx.font = `24px ${SANS}`
  const caption = wrap(ctx, now.caption, W - 140, 2)
  caption.forEach((line, i) => ctx.fillText(line, 48, H - (caption.length === 1 ? 30 : 45) + i * 30))
  ctx.restore()
}
