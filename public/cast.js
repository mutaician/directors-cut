// Who can sit at the desk. `gender` decides which voices are offered.
// Licences for these models are in avatars.md.
// Rocketbox heads sit slightly differently from TalkingHead's, so chins are nudged level.
const rocketbox = (label, gender, outfit) => ({ label, gender, outfit, url: `avatars/${label.toLowerCase()}.glb`, baseline: { headRotateX: gender === 'm' ? 0.05 : 0 } })
export const AVATARS = {
  nia: rocketbox('Nia', 'f', 'business'),
  sam: rocketbox('Sam', 'm', 'business'),
  zuri: rocketbox('Zuri', 'f', 'business'),
  omar: rocketbox('Omar', 'm', 'business'),
  amara: rocketbox('Amara', 'f', 'medical'),
  kofi: rocketbox('Kofi', 'm', 'medical'),
  tess: rocketbox('Tess', 'f', 'fire'),
  jonah: rocketbox('Jonah', 'm', 'fire'),
  mateo: rocketbox('Mateo', 'm', 'police'),
  lena: rocketbox('Lena', 'f', 'pilot'),
  idris: rocketbox('Idris', 'm', 'pilot'),
}
// The clothes there are to choose from; business is the everyday one.
export const OUTFITS = ['business', 'medical', 'fire', 'police', 'pilot']
export const DEFAULT_CAST = { a: 'nia', b: 'sam' }

// Who to seat for what the writer asked: the right gender, in the outfit if
// there is one, else in a suit. `taken` is whoever already has the other chair.
export function pickAvatar(who, want, taken = '') {
  if (!want?.gender) return DEFAULT_CAST[who]
  const free = [...new Set([DEFAULT_CAST.a, DEFAULT_CAST.b, ...Object.keys(AVATARS)])].filter((id) => AVATARS[id].gender === want.gender && id !== taken)
  const dressed = (outfit) => free.find((id) => AVATARS[id].outfit === outfit)
  return dressed(want.outfit) ?? dressed('business') ?? DEFAULT_CAST[who]
}
