// Who can sit at the desk. `gender` decides which voices are offered.
// Licences for these models are in avatars.md.
export const AVATARS = {
  nia: { label: 'Nia', gender: 'f', url: 'avatars/nia.glb', baseline: { headRotateX: -0.08 } },
  // His head sits tipped back in the idle pose, so lower his chin a little.
  sam: { label: 'Sam', gender: 'm', url: 'avatars/sam.glb', baseline: { headRotateX: -0.06 } },
  maya: { label: 'Maya', gender: 'f', url: 'avatars/brunette.glb' },
  theo: {
    label: 'Theo', gender: 'm', url: 'avatars/avatarsdk.glb',
    // Settings TalkingHead uses for this model.
    retarget: { Neck: { z: -0.01, rx: -0.15 }, Neck1: { z: -0.01, rx: -0.15 }, Neck2: { z: -0.01, rx: -0.15 }, LeftShoulder: { rz: -0.3 }, RightShoulder: { rz: 0.3 } },
    baseline: { headRotateX: -0.04, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05 },
  },
  ruth: { label: 'Ruth', gender: 'f', url: 'avatars/mpfb.glb' },
}
export const DEFAULT_CAST = { a: 'nia', b: 'sam' }
