import { Bone, BufferAttribute, BufferGeometry, Color, Float32BufferAttribute, Group, MathUtils, MeshStandardMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three'
import { BONES, CLOTH, JOINT, type Body } from './body.solid'

export type Kit = Record<(typeof CLOTH)[number], string>
export type Footballer = ReturnType<typeof makeFootballer>
type Act = 'kick' | 'slide' | 'dive' | 'cheer' | 'fall' | null

/** A player with bones. Everything he does is worked out from his speed and from what he is in the middle of. */
export function makeFootballer(body: Body, kit: Kit) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(body.position, 3))
  geometry.setAttribute('normal', new BufferAttribute(body.normal, 3))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(body.bone, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(body.weight, 4))
  geometry.setIndex(new BufferAttribute(body.index, 1))
  const dyes = CLOTH.map((name) => new Color(kit[name]))
  const color = new Float32Array(body.cloth.length * 3)
  body.cloth.forEach((cloth, i) => dyes[cloth].toArray(color, i * 3))
  geometry.setAttribute('color', new BufferAttribute(color, 3))

  const bones = Object.fromEntries(BONES.map((name) => [name, new Bone()])) as Record<(typeof BONES)[number], Bone>
  const at = (name: keyof typeof JOINT, side = 1) => new Vector3(JOINT[name][0] * side, JOINT[name][1], JOINT[name][2])
  const join = (bone: Bone, here: Vector3, parent?: Bone, there?: Vector3) => { bone.position.copy(here); if (parent && there) { bone.position.sub(there); parent.add(bone) } }
  join(bones.hips, at('hips'))
  join(bones.spine, at('spine'), bones.hips, at('hips'))
  join(bones.head, at('head'), bones.spine, at('spine'))
  for (const [L, side] of [['L', -1], ['R', 1]] as const) {
    join(bones[`arm${L}`], at('shoulder', side), bones.spine, at('spine'))
    join(bones[`fore${L}`], at('elbow', side), bones[`arm${L}`], at('shoulder', side))
    join(bones[`thigh${L}`], at('hip', side), bones.hips, at('hips'))
    join(bones[`shin${L}`], at('knee', side), bones[`thigh${L}`], at('hip', side))
    join(bones[`foot${L}`], at('ankle', side), bones[`shin${L}`], at('knee', side))
  }
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.72 }))
  mesh.add(bones.hips)
  mesh.bind(new Skeleton(BONES.map((name) => bones[name])))
  mesh.frustumCulled = false
  mesh.castShadow = true
  const group = new Group()
  group.add(mesh)

  const state = { stride: Math.random() * 6, lean: 0, act: null as Act, since: 0, side: 1, turn: 0 }
  const home = bones.hips.position.y
  const set = (bone: Bone, x: number, y = 0, z = 0, k = 1) => { bone.rotation.x += (x - bone.rotation.x) * k; bone.rotation.y += (y - bone.rotation.y) * k; bone.rotation.z += (z - bone.rotation.z) * k }

  return {
    group, mesh, state,
    act(what: Act, side = 1) { state.act = what; state.since = 0; state.side = side },
    /** `speed` in metres a second, `heading` as the turn around y that he should face. */
    step(dt: number, speed: number, heading: number, time: number) {
      const s = state
      s.since += dt
      if (s.act === 'kick' && s.since > 0.5) s.act = null
      let turn = (heading - s.turn) % (Math.PI * 2)
      if (turn > Math.PI) turn -= Math.PI * 2
      if (turn < -Math.PI) turn += Math.PI * 2
      s.turn += turn * Math.min(1, dt * 11)
      s.lean += (MathUtils.clamp(turn, -0.5, 0.5) * Math.min(1, speed / 6) * 0.5 - s.lean) * Math.min(1, dt * 8)
      s.stride += dt * (2.6 + speed * 1.55)
      group.rotation.y = s.turn
      const run = Math.min(1, speed / 6.5)
      const k = Math.min(1, dt * 22)
      const wave = Math.sin(s.stride)
      const idle = 1 - Math.min(1, speed)
      let drop = Math.abs(Math.cos(s.stride)) * 0.055 * run - 0.03 - idle * 0.02
      let [tiltX, tiltZ, bodyY] = [-0.1 * run - run * run * 0.12, s.lean, 0]
      for (const [L, side] of [['L', -1], ['R', 1]] as const) {
        const w = wave * side
        const c = Math.cos(s.stride) * side
        set(bones[`thigh${L}`], (w * 0.86 + 0.24) * run + idle * 0.16, 0, side * 0.05 * idle, k)
        set(bones[`shin${L}`], -(0.32 + Math.max(0, -c) * 1.35) * run - idle * 0.3, 0, 0, k)
        set(bones[`foot${L}`], (w < 0 ? -0.35 : 0.18) * run + idle * 0.14, 0, 0, k)
        set(bones[`arm${L}`], -w * 0.8 * run + Math.sin(time * 1.6 + side) * 0.03, 0, side * (0.14 + idle * 0.05), k)
        set(bones[`fore${L}`], 1.35 * run + 0.35, 0, 0, k)
      }
      const t = s.since
      if (s.act === 'kick') {
        const swing = t < 0.13 ? -t / 0.13 : Math.min(1, (t - 0.13) / 0.11)
        const fade = t > 0.32 ? 1 - (t - 0.32) / 0.18 : 1
        set(bones.thighR, MathUtils.lerp(0.2, swing < 0 ? -0.85 : 1.35, Math.abs(swing)) * fade, 0, 0, 0.75)
        set(bones.shinR, (swing < 0 ? 1.5 * swing : -0.12) * fade - 0.1, 0, 0, 0.75)
        set(bones.footR, -0.5 * fade, 0, 0, 0.6)
        set(bones.armL, 0.9 * fade, 0, -0.7 * fade, 0.5)
        set(bones.armR, -0.9 * fade, 0, 0.5 * fade, 0.5)
        tiltX = swing > 0 ? 0.12 : -0.05
        bodyY = swing * 0.3 * fade
      } else if (s.act === 'slide' || s.act === 'fall') {
        const f = Math.min(1, t / 0.18) * (t > 0.85 ? Math.max(0, 1 - (t - 0.85) / 0.35) : 1)
        drop -= f * 0.68
        tiltX = s.act === 'slide' ? f * 0.95 : -f * 1.25
        if (s.act === 'slide') { set(bones.thighR, 1.0 * f, 0, 0, 0.5); set(bones.shinR, -0.08, 0, 0, 0.5); set(bones.thighL, 0.75 * f, 0, -0.3 * f, 0.5); set(bones.shinL, -1.7 * f, 0, 0, 0.5) }
        set(bones.armL, -0.9 * f, 0, -0.8 * f, 0.4); set(bones.armR, (s.act === 'slide' ? -0.9 : 1.6) * f, 0, 0.7 * f, 0.4)
      } else if (s.act === 'dive') {
        const f = Math.min(1, t / 0.32)
        tiltZ = -s.side * f * 1.4
        drop += Math.sin(Math.min(1, t / 0.62) * Math.PI) * 0.45 - f * 0.55 * Math.min(1, Math.max(0, t - 0.2) / 0.4)
        for (const L of ['L', 'R'] as const) { set(bones[`arm${L}`], 2.9 * f, 0, (L === 'L' ? 0.12 : -0.12) * f, 0.55); set(bones[`fore${L}`], 0.15, 0, 0, 0.5) }
        set(bones.thighL, 0.5 * f, 0, -0.18, 0.4); set(bones.shinL, -1.0 * f, 0, 0, 0.4); set(bones.thighR, 0.1, 0, 0.2, 0.4); set(bones.shinR, -0.4 * f, 0, 0, 0.4)
      } else if (s.act === 'cheer') {
        for (const [L, side] of [['L', -1], ['R', 1]] as const) { set(bones[`arm${L}`], 0.15, 0, side * 2.35, 0.2); set(bones[`fore${L}`], 0.25, 0, 0, 0.2) }
        tiltX = 0.16
      }
      set(bones.hips, tiltX, bodyY, tiltZ, k)
      set(bones.spine, -tiltX * 0.25 - 0.05 * run, -wave * 0.16 * run, 0, k)
      set(bones.head, -tiltX * 0.55 + 0.05, wave * 0.08 * run, -tiltZ * 0.4, k)
      bones.hips.position.y += (home + drop - bones.hips.position.y) * k
    },
    dispose() { geometry.dispose(); mesh.material.dispose(); mesh.skeleton.dispose() },
  }
}
