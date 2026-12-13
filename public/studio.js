// The 3D studio: two anchors at a desk on a curved set, filmed by a camera that
// moves and cuts between angles. It renders to its own canvas, which the show
// draws like any other picture, so clips record it too.
// Libraries: three.js, TalkingHead and HeadAudio (MIT). Avatars: see avatars.md.
import * as THREE from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'
import { TalkingHead } from 'talkinghead'
import { HeadAudio } from 'https://cdn.jsdelivr.net/npm/@met4citizen/headaudio@1.1.0/dist/headaudio.min.mjs'
import { AVATARS } from './cast.js'

const LIPS = 'https://cdn.jsdelivr.net/npm/@met4citizen/headaudio@1.1.0/dist/'
const W = 1280
const H = 720
const SEAT = 0.88 // how far each anchor sits from the middle
const CAST = {
  a: { x: -SEAT, side: -1 },
  b: { x: SEAT, side: 1 },
}
const ease = (x) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 3
const mix = (a, b, k) => a + (b - a) * k
// Gently away and gently to a stop, for walking.
const glide = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

function box(w, h, d, color, extra = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.35, ...extra }))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

// Words painted on a flat plane: the side screens.
function sign(width, height, w, h, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d'))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false }))
}

const words = (lines) => (pen) => {
  pen.textAlign = 'center'
  for (const [text, size, color, x, y] of lines) {
    pen.font = `800 ${size}px Georgia, serif`
    pen.fillStyle = color
    pen.fillText(text, x, y)
  }
}

function buildSet(scene) {
  scene.background = new THREE.Color('#090714')
  scene.fog = new THREE.Fog('#090714', 5, 11)

  // A glossy floor that mirrors the set.
  const mirror = new Reflector(new THREE.PlaneGeometry(16, 12), { textureWidth: 1024, textureHeight: 576, color: 0x777788 })
  mirror.rotation.x = -Math.PI / 2
  const gloss = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), new THREE.MeshStandardMaterial({ color: '#100c1c', transparent: true, opacity: 0.74, roughness: 0.3 }))
  gloss.rotation.x = -Math.PI / 2
  gloss.position.y = 0.002
  gloss.receiveShadow = true
  scene.add(mirror, gloss)
  for (const [radius, color] of [[1.7, '#6a4bff'], [2.2, '#ffb347']]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 8, 120), new THREE.MeshBasicMaterial({ color }))
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, 0.01, 0.2)
    scene.add(ring)
  }

  // A curved back wall of panels, with light between them.
  for (let i = -5; i <= 5; i++) {
    const angle = i * 0.25
    const panel = box(0.68, 3.4, 0.06, i % 2 ? '#1a1430' : '#231a40')
    panel.position.set(Math.sin(angle) * 3.1, 1.7, 1.0 - Math.cos(angle) * 3.1)
    panel.rotation.y = -angle
    const strip = box(0.03, 2.7, 0.03, '#000', { emissive: i % 2 ? '#ffb347' : '#6a4bff', emissiveIntensity: 1.6 })
    strip.position.set(Math.sin(angle + 0.125) * 3.02, 1.55, 1.0 - Math.cos(angle + 0.125) * 3.02)
    scene.add(panel, strip)
  }
  // Angled screens either side.
  for (const side of [-1, 1]) {
    const screen = sign(1.05, 0.62, 640, 380, (pen) => {
      const g = pen.createLinearGradient(0, 0, 640, 380)
      g.addColorStop(0, side < 0 ? '#3b1d6e' : '#0d3a52')
      g.addColorStop(1, '#0b0910')
      pen.fillStyle = g
      pen.fillRect(0, 0, 640, 380)
      words(side < 0 ? [['AGENTS', 108, '#f4ead5', 320, 170], ['ON AIR', 108, '#ffb347', 320, 290]] : [['NewTv', 120, '#f4ead5', 320, 180], ['SESSIONS', 82, '#8fd0ff', 320, 285]])(pen)
    })
    screen.position.set(side * 2.05, 1.75, -0.75)
    screen.rotation.y = -side * 0.55
    scene.add(screen)
  }

  // A curved desk: a band in front of the anchors, never where they stand.
  const [inner, outer, half, middle] = [3.45, 3.78, 0.41, -3.0]
  const band = new THREE.Shape()
  band.absarc(0, 0, outer, -Math.PI / 2 - half, -Math.PI / 2 + half, false)
  band.absarc(0, 0, inner, -Math.PI / 2 + half, -Math.PI / 2 - half, true)
  const top = new THREE.Mesh(new THREE.ExtrudeGeometry(band, { depth: 0.055, bevelEnabled: false, curveSegments: 64 }), new THREE.MeshStandardMaterial({ color: '#8574c4', metalness: 0.6, roughness: 0.2 }))
  top.rotation.x = -Math.PI / 2
  top.position.set(0, 0.945, middle)
  const front = new THREE.Mesh(new THREE.CylinderGeometry(outer - 0.05, outer - 0.15, 0.95, 96, 1, true, -half + 0.01, half * 2 - 0.02), new THREE.MeshStandardMaterial({ color: '#453573', metalness: 0.3, roughness: 0.35, side: THREE.DoubleSide }))
  front.position.set(0, 0.475, middle)
  const glow = new THREE.Mesh(new THREE.TorusGeometry(outer, 0.01, 8, 96, half * 2), new THREE.MeshBasicMaterial({ color: '#ffb347' }))
  glow.rotation.set(Math.PI / 2, 0, Math.PI / 2 - half)
  glow.position.set(0, 0.975, middle)
  for (const mesh of [top, front]) mesh.castShadow = mesh.receiveShadow = true
  scene.add(top, front, glow)

  // The station's name, bent to sit on the desk front.
  const plate = sign(1, 1, 1024, 148, (pen) => {
    pen.fillStyle = '#140f26'
    pen.fillRect(0, 0, 1024, 148)
    pen.strokeStyle = '#ffb347'
    pen.lineWidth = 6
    pen.strokeRect(3, 3, 1018, 142)
    words([['DIRECTOR’S CUT', 92, '#f4ead5', 512, 107]])(pen)
  })
  const [wide, tall, middleY] = [1.15, 0.166, 0.828]
  const faceAt = (y) => outer - 0.15 + (0.1 * y) / 0.95 + 0.006 // just proud of the front
  plate.geometry = new THREE.CylinderGeometry(faceAt(middleY + tall / 2), faceAt(middleY - tall / 2), tall, 48, 1, true, -wide / faceAt(middleY) / 2, wide / faceAt(middleY))
  plate.position.set(0, middleY, middle)
  scene.add(plate)

  scene.add(new THREE.HemisphereLight('#cfd6ff', '#2a1a30', 1.2))
  const key = new THREE.SpotLight('#fff1e0', 26, 12, 0.6, 0.6)
  key.position.set(1.4, 3.6, 2.8)
  key.target.position.set(0, 1, 0)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.bias = -0.0005
  const fill = new THREE.DirectionalLight('#ffe6d0', 1.5)
  fill.position.set(-0.8, 1.9, 3)
  const rim = new THREE.DirectionalLight('#8a6bff', 2.2)
  rim.position.set(-2.2, 2.4, -1.2)
  scene.add(key, key.target, fill, rim)

  // Dust in the lights: it shifts against the set as the camera moves.
  const points = new Float32Array(700 * 3)
  for (let i = 0; i < 700; i++) points.set([(Math.sin(i * 12.99) * 43758.5 % 1) * 3.2, Math.abs(Math.sin(i * 78.23) * 23421.6 % 1) * 3, (Math.sin(i * 39.42) * 12414.1 % 1) * 1.9], i * 3)
  const dust = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3))
  const motes = new THREE.Points(dust, new THREE.PointsMaterial({ color: '#ffd9a0', size: 0.011, transparent: true, opacity: 0.55 }))
  scene.add(motes)
  return { motes }
}

// The walk-on: each anchor comes in from their own side, the second a beat later.
const WALK = 3.2
const STAGGER = 0.4
export const ENTRANCE = WALK + STAGGER + 0.7

// Puts `head` part of the way to its seat, legs and arms swinging. Returns a
// function that undoes the swing once the frame is drawn.
function walkOn(head, side, p) {
  const [fromX, fromZ, toX] = [side * 2.5, -0.35, side * SEAT]
  head.armature.position.x = mix(fromX, toX, p)
  head.armature.position.z = mix(fromZ, 0, p)
  if (p >= 1) return () => {}
  head.armature.rotation.y = Math.atan2(toX - fromX, -fromZ)
  const phase = (Math.hypot(toX - fromX, fromZ) * p / 0.55) * Math.PI
  const strength = Math.min(1, Math.min(p, 1 - p) * 9) // eases in and out of the stride
  const swing = Math.sin(phase) * strength
  const lift = Math.cos(phase) * strength
  const turns = { LeftUpLeg: -0.45 * swing, RightUpLeg: 0.45 * swing, LeftLeg: 0.7 * Math.max(0, lift), RightLeg: 0.7 * Math.max(0, -lift), LeftArm: 0.25 * swing, RightArm: -0.25 * swing }
  const undo = []
  for (const [name, angle] of Object.entries(turns)) {
    const bone = head.armature.getObjectByName(name)
    if (!bone) continue
    const before = bone.quaternion.clone()
    bone.rotateX(angle)
    undo.push(() => bone.quaternion.copy(before))
  }
  const height = head.armature.position.y
  head.armature.position.y += Math.abs(Math.sin(phase)) * 0.02 * strength
  undo.push(() => { head.armature.position.y = height })
  return () => undo.forEach((f) => f())
}

// Where the camera is for a shot, `s` seconds in, as an orbit around a point.
function frameShot(shot, angle, s, duo) {
  // The set before anyone is on it: a slow look around.
  if (shot === 'empty') return { at: [0, 1.15, 0], r: 3.9, yaw: 0.28 * Math.sin(s / 7), pitch: 0.12 }
  if (shot === 'entrance') {
    const k = ease(s / ENTRANCE)
    return { at: [0, mix(1.12, 1.01, k), 0], r: mix(4.5, 3.45, k), yaw: mix(0.2, 0.04, k), pitch: mix(0.12, 0.07, k) }
  }
  if (shot === 'open') {
    const k = ease(s / 6)
    return { at: [0, 1.25, 0], r: mix(5.2, 3.3, k), yaw: mix(-0.85, -0.06, k), pitch: mix(0.42, 0.07, k) }
  }
  if (shot === 'wide') {
    const k = ease(s / 9)
    const at = [duo ? 0 : -0.3, 1.01, 0]
    return [
      { at, r: 3.45 - 0.35 * k, yaw: 0.04, pitch: 0.07 },
      { at, r: 3.4, yaw: -0.55 + 0.35 * k, pitch: 0.1 },
      { at, r: 3.4, yaw: 0.55 - 0.35 * k, pitch: 0.1 },
      { at: [at[0], 1.17, 0], r: 3.0, yaw: 0.28 - 0.5 * k, pitch: -0.04 },
    ][angle % 4]
  }
  const { x, side } = CAST[shot]
  const k = ease(s / 8)
  const closeups = [
    { at: [x, 1.47, 0], r: 1.55 - 0.2 * k, yaw: -side * 0.12, pitch: 0.05 },
    { at: [x, 1.47, 0], r: 1.5, yaw: -side * (0.62 - 0.22 * k), pitch: 0.07 },
    // Tight on the face.
    { at: [x, 1.52, 0], r: 1.15 - 0.1 * k, yaw: -side * 0.3, pitch: 0.02 },
  ]
  return closeups[angle % (duo ? 3 : 2)]
}

// `cast` names an avatar for each seat, or gives one: { url, gender }.
export async function createStudio(cast, onStatus = () => {}) {
  const canvas = document.createElement('canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(1)
  renderer.setSize(W, H, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const scene = new THREE.Scene()
  const { motes } = buildSet(scene)
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 30)
  camera.position.set(0, 1.5, 3.3)

  // The video wall shows whatever is drawn on this canvas.
  const wall = document.createElement('canvas')
  wall.width = 1024
  wall.height = 576
  const texture = new THREE.CanvasTexture(wall)
  texture.colorSpace = THREE.SRGBColorSpace
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.765), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }))
  screen.position.set(0, 1.62, -0.55)
  const frame = box(1.44, 0.845, 0.04, '#000', { emissive: '#3b2d66', emissiveIntensity: 0.9 })
  frame.position.set(0, 1.62, -0.585)
  scene.add(frame, screen)

  const heads = {}
  // Models come in all sizes. Bring each to a person's height from its own
  // skeleton, so any avatar file sits right at the desk.
  function fit(head, gender) {
    const bone = (name) => head.armature.getObjectByName(name)
    for (let i = 0; i < 10; i++) head.animate(16) // settle into the idle pose
    const height = (name) => {
      head.armature.updateMatrixWorld(true)
      return bone(name).getWorldPosition(new THREE.Vector3()).y
    }
    const [top, hips] = gender === 'm' ? [1.6, 0.54] : [1.54, 0.52] // head height, hips to head
    const torso = height('Head') - height('Hips')
    if (torso > 0.05) head.armature.scale.multiplyScalar(hips / torso)
    head.armature.position.y += top - height('Head')
  }
  // Puts an avatar in a seat, replacing whoever was there.
  async function sit(who, choice) {
    const model = typeof choice === 'string' ? AVATARS[choice] : choice
    const head = new TalkingHead(document.createElement('div'), { avatarOnly: true, avatarOnlyCamera: camera, lipsyncModules: [] })
    const { url, gender, retarget, baseline } = model
    await head.showAvatar({ url, body: gender === 'm' ? 'M' : 'F', avatarMood: 'neutral', ...(retarget && { retarget }), ...(baseline && { baseline }) })
    if (heads[who]) scene.remove(heads[who].armature)
    head.armature.position.set(CAST[who].x, 0, 0)
    fit(head, gender)
    head.armature.traverse((part) => { if (part.isMesh) part.castShadow = part.receiveShadow = true })
    scene.add(head.armature)
    heads[who] = head
  }
  for (const [i, who] of Object.keys(CAST).entries()) {
    onStatus(`Bringing in the anchors (${i + 1} of 2)…`)
    await sit(who, cast[who])
  }

  // Lip-sync follows the audio itself, so it works with either voice engine.
  let ears
  let listening
  function listen(audio) {
    return (listening ??= (async () => {
      await audio.audioWorklet.addModule(`${LIPS}headworklet.min.mjs`)
      const made = {}
      for (const who of Object.keys(heads)) {
        const ear = new HeadAudio(audio, { parameterData: { vadGateActiveDb: -40, vadGateInactiveDb: -60 } })
        await ear.loadModel(`${LIPS}model-en-mixed.bin`)
        // Looked up each time: the seat can change hands.
        ear.onvalue = (key, value) => Object.assign(heads[who].mtAvatar[key] ?? {}, { newvalue: value, needsUpdate: true })
        ear.onstarted = () => { heads[who].lookAtCamera(1800); if (Math.random() < 0.6) heads[who].speakWithHands() }
        made[who] = ear
      }
      return (ears = made)
    })())
  }

  // The viewer can drag to look around; the programme's camera moves are added to it.
  const look = { yaw: 0, pitch: 0 }
  let last = performance.now()
  let cut = ''
  let cutAt = 0
  const aim = new THREE.Vector3()

  // shot: 'open', 'wide', 'a', 'b', 'empty' or 'entrance'. `clock` is the scene's
  // own time, so a paused show holds its camera. `walk` is left out once the
  // anchors are seated: below zero the set is empty, else seconds into the walk-on.
  function render(shot, { duo, clock, angle, speaker, walk }) {
    const now = performance.now()
    const dt = Math.min(100, now - last)
    last = now
    const key = `${shot}:${angle}`
    if (key !== cut || clock < cutAt) { cut = key; cutAt = clock }
    heads.a.armature.visible = !(walk < 0)
    heads.b.armature.visible = duo && !(walk < 0)
    const settle = []
    for (const [who, head] of Object.entries(heads)) {
      // Whoever is listening turns towards whoever is talking.
      const { side } = CAST[who]
      const turned = -side * (duo && speaker && speaker !== who && speaker !== 'agent' ? 0.5 : 0.14)
      head.armature.rotation.y = mix(head.armature.rotation.y, turned, Math.min(1, dt / 260))
      head.animate(dt)
      ears?.[who].update(dt)
      const late = who === 'b' ? STAGGER : 0
      const p = walk >= 0 ? glide((walk - late) / WALK) : 1
      settle.push(walkOn(head, side, p))
    }
    const view = frameShot(shot, angle, clock - cutAt, duo)
    const yaw = Math.min(1.35, Math.max(-1.35, view.yaw + look.yaw))
    const pitch = Math.min(0.75, Math.max(-0.08, view.pitch + look.pitch))
    aim.set(...view.at)
    camera.position.set(aim.x + view.r * Math.sin(yaw) * Math.cos(pitch), aim.y + view.r * Math.sin(pitch), aim.z + view.r * Math.cos(yaw) * Math.cos(pitch))
    // Never through the back wall or the side screens.
    camera.position.x = Math.min(2.5, Math.max(-2.5, camera.position.x))
    camera.position.z = Math.max(0.65, camera.position.z)
    camera.lookAt(aim)
    motes.rotation.y = now / 40000
    motes.position.y = Math.sin(now / 3000) * 0.05
    texture.needsUpdate = true
    renderer.render(scene, camera)
    settle.forEach((undo) => undo())
    return canvas
  }

  const orbit = (dx, dy) => {
    look.yaw = Math.min(1.1, Math.max(-1.1, look.yaw - dx * 0.005))
    look.pitch = Math.min(0.6, Math.max(-0.1, look.pitch + dy * 0.004))
  }
  const recentre = () => { look.yaw = look.pitch = 0 }

  onStatus('')
  return { render, listen, orbit, recentre, sit, wall: wall.getContext('2d') }
}
