import { Line, OrbitControls, Stars } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { MapFile, RepoMap } from '../api'

const AMBER = '#F5B44A'
const CYAN = '#67E8F9'
const STAR = '#C9D4E8'
const FAINT = '#3A4A6E'
// Soft hues to tell folders apart on the idle map. None is close to the
// cyan and amber that mean "matched" and "opened" while the agent works.
const FOLDER_HUES = ['#A5B4FC', '#F9A8D4', '#86EFAC', '#C4B5FD', '#FDA4AF', '#93C5FD', '#D9F99D', '#E9D5FF']

type Vec = [number, number, number]
type Label = { id: string; text: string; at: Vec; tone: 'folder' | 'cyan' | 'amber' | 'plain'; count?: number; hue?: string }

type Props = {
  map: RepoMap
  hits?: Set<string>
  opened?: Set<string>
  focus?: string | null
  active?: boolean
  reducedMotion: boolean
  label: string
  onPick?: (path: string) => void
}

let glowTexture: THREE.Texture | null = null
/** A soft round glow, drawn once and shared by every star. */
function glow(): THREE.Texture {
  if (glowTexture) return glowTexture
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.25, 'rgba(255,255,255,0.35)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  glowTexture = new THREE.CanvasTexture(canvas)
  return glowTexture
}

/** Join the files of each folder with the shortest set of lines (a minimum
 *  spanning tree), which is what makes a folder read as a constellation. */
function constellations(map: RepoMap): { points: Vec[]; folder: string }[] {
  const segments: { points: Vec[]; folder: string }[] = []
  const groups = new Map<string, MapFile[]>()
  for (const f of map.files) groups.set(f.folder, [...(groups.get(f.folder) ?? []), f])
  for (const files of groups.values()) {
    const inTree = [files[0]]
    const rest = files.slice(1)
    while (rest.length) {
      let best = { d: Infinity, a: files[0], i: 0 }
      for (const a of inTree)
        rest.forEach((b, i) => {
          const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2
          if (d < best.d) best = { d, a, i }
        })
      const [b] = rest.splice(best.i, 1)
      segments.push({ points: [[best.a.x, best.a.y, best.a.z], [b.x, b.y, b.z]], folder: b.folder })
      inTree.push(b)
    }
  }
  return segments
}

export default function StarMap({ map, hits = new Set(), opened: openedByAgent = new Set(), focus = null, active = false, reducedMotion, label, onPick }: Props) {
  // A file you clicked is open too, so it lights up and gets its name like the agent's.
  const opened = focus ? new Set([...openedByAgent, focus]) : openedByAgent
  const [hovered, setHovered] = useState<MapFile | null>(null)
  const [pointerInside, setPointerInside] = useState(false)
  const reach = useMemo(() => Math.max(8, ...map.folders.map((f) => Math.hypot(f.x, f.y, f.z) + f.radius)), [map])
  const byPath = useMemo(() => new Map(map.files.map((f) => [f.path, f])), [map])
  const lines = useMemo(() => constellations(map), [map])
  const labelRefs = useRef(new Map<string, HTMLSpanElement>())

  const hue = useMemo(() => new Map(map.folders.map((f, i) => [f.name, FOLDER_HUES[i % FOLDER_HUES.length]])), [map])
  const labels: Label[] = map.folders.map((f) => ({
    id: `folder:${f.name}`,
    text: f.name === '(root)' ? 'top level' : `${f.name}/`,
    at: [f.x, f.y + f.radius + 0.8, f.z],
    tone: 'folder',
    count: f.files,
    hue: active ? undefined : hue.get(f.name),
  }))
  for (const path of new Set([...opened, ...hits])) {
    const f = byPath.get(path)
    if (f) labels.push({ id: `file:${path}`, text: path.split('/').pop()!, at: [f.x + f.size + 0.2, f.y, f.z], tone: opened.has(path) ? 'amber' : 'cyan' })
  }
  const north: Vec = [0, reach * 0.55, 0]
  if (active) labels.push({ id: 'question', text: 'your question', at: [north[0] + 0.55, north[1] + 0.35, north[2]], tone: 'amber' })
  if (hovered && !hits.has(hovered.path) && !opened.has(hovered.path))
    labels.push({ id: 'hover', text: `${hovered.path} · ${hovered.lines} lines`, at: [hovered.x + hovered.size + 0.2, hovered.y, hovered.z], tone: 'plain' })

  return (
    <div className="map" role="img" aria-label={label} onPointerEnter={() => setPointerInside(true)} onPointerLeave={() => setPointerInside(false)}>
      <Canvas camera={{ position: [0, reach * 0.35, reach * 2.1], fov: 50 }} dpr={[1, 2]}>
        <Stars radius={reach * 6} depth={reach * 2} count={1500} factor={3} saturation={0} fade speed={reducedMotion ? 0 : 0.5} />
        {lines.map(({ points, folder }, i) => (
          <Line key={i} points={points} color={active ? FAINT : hue.get(folder) ?? FAINT} lineWidth={1} transparent opacity={active ? 0.35 : 0.3} />
        ))}
        {map.files.map((file) => {
          const isOpen = opened.has(file.path)
          const isHit = hits.has(file.path) && !isOpen
          const color = isOpen ? AMBER : isHit ? CYAN : active ? '#7F8BA6' : hue.get(file.folder) ?? STAR
          const isHover = hovered?.path === file.path
          const size = file.size * 0.7 * (isHover ? 1.5 : 1)
          return (
            <group key={file.path} position={[file.x, file.y, file.z]}>
              {/* An invisible target, larger than the star, so small stars are easy to click. */}
              <mesh
                onClick={(e) => { e.stopPropagation(); onPick?.(file.path) }}
                onPointerOver={(e) => { e.stopPropagation(); setHovered(file); document.body.style.cursor = 'pointer' }}
                onPointerOut={() => { setHovered(null); document.body.style.cursor = '' }}
              >
                <sphereGeometry args={[Math.max(file.size * 1.8, 0.4), 8, 8]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
              <mesh raycast={() => null}>
                <sphereGeometry args={[size, 16, 16]} />
                <meshBasicMaterial color={color} transparent opacity={isOpen || isHit ? 1 : active ? 0.5 : 0.9} />
              </mesh>
              <sprite scale={size * (isOpen ? 9 : isHit ? 7 : 4.5)} raycast={() => null}>
                <spriteMaterial map={glow()} color={color} transparent opacity={isOpen || isHit ? 0.9 : active ? 0.15 : 0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
              </sprite>
            </group>
          )
        })}
        {active && <QuestionNode at={north} reducedMotion={reducedMotion} />}
        {active && [...hits].filter((p) => !opened.has(p) && byPath.has(p)).map((p) => {
          const f = byPath.get(p)!
          return <Line key={`h-${p}`} points={[north, [f.x, f.y, f.z]]} color={CYAN} lineWidth={1} dashed dashSize={0.3} gapSize={0.3} transparent opacity={0.55} />
        })}
        {active && [...opened].filter((p) => byPath.has(p)).map((p) => {
          const f = byPath.get(p)!
          return <Line key={`o-${p}`} points={[north, [f.x, f.y, f.z]]} color={AMBER} lineWidth={2} />
        })}
        <Rig map={map} focus={focus} reach={reach} reducedMotion={reducedMotion} />
        <Projector labels={labels} refs={labelRefs} />
        <OrbitControls makeDefault enablePan={false} minDistance={2} maxDistance={reach * 4} autoRotate={!reducedMotion && !focus && !pointerInside} autoRotateSpeed={0.35} enableDamping={!reducedMotion} />
      </Canvas>
      <div className="labels" aria-hidden="true">
        {labels.map((l) => (
          <span
            key={l.id}
            className={`map-label map-label--${l.tone}`}
            ref={(el) => {
              if (el) labelRefs.current.set(l.id, el)
              else labelRefs.current.delete(l.id)
            }}
          >
            {l.hue && <i className="map-dot" style={{ background: l.hue }} />}
            {l.text}
            {l.count !== undefined && <span className="map-count">{l.count}</span>}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Moves each HTML label to where its 3D point appears on screen. */
function Projector({ labels, refs }: { labels: Label[]; refs: RefObject<Map<string, HTMLSpanElement>> }) {
  const { camera, size } = useThree()
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const placed: { x: number; y: number; w: number; h: number }[] = []
    const spots = labels.map((l) => {
      v.set(...l.at).project(camera)
      return { l, x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height, behind: v.z > 1 }
    })
    // Folder tags first, top to bottom, each nudged down past any it would cover.
    const isFolder = (s: (typeof spots)[number]) => (s.l.tone === 'folder' ? 0 : 1)
    spots.sort((a, b) => isFolder(a) - isFolder(b) || a.y - b.y)
    for (const { l, x, y, behind } of spots) {
      const el = refs.current.get(l.id)
      if (!el) continue
      const w = el.offsetWidth
      const h = el.offsetHeight
      // Keep every label inside the map, so none is cut off at an edge.
      const left = Math.min(Math.max(l.tone === 'folder' ? x - w / 2 : x, 4), size.width - w - 4)
      let top = Math.max(y - h / 2, 4)
      if (l.tone === 'folder') {
        for (let tries = 0; tries < 8; tries++) {
          const hit = placed.find((p) => left < p.x + p.w + 4 && left + w + 4 > p.x && top < p.y + p.h + 4 && top + h + 4 > p.y)
          if (!hit) break
          top = hit.y + hit.h + 4
        }
      }
      top = Math.min(top, size.height - h - 4)
      if (l.tone === 'folder') placed.push({ x: left, y: top, w, h })
      el.style.transform = `translate(${left}px, ${top}px)`
      el.style.opacity = behind ? '0' : '1'
    }
  })
  return null
}

function QuestionNode({ at, reducedMotion }: { at: Vec; reducedMotion: boolean }) {
  const ref = useRef<THREE.Mesh>(null)
  useFrame((_, delta) => {
    if (ref.current && !reducedMotion) ref.current.rotation.y += delta * 0.8
  })
  return (
    <mesh ref={ref} position={at}>
      <octahedronGeometry args={[0.35]} />
      <meshBasicMaterial color={AMBER} />
    </mesh>
  )
}

/** Flies the camera to the focused file, or back out to the whole repo. */
function Rig({ map, focus, reach, reducedMotion }: { map: RepoMap; focus: string | null; reach: number; reducedMotion: boolean }) {
  const { camera } = useThree()
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const flying = useRef(false)
  const goal = useRef({ target: new THREE.Vector3(), position: new THREE.Vector3() })
  const last = useRef<string | null>(null)

  useFrame(() => {
    if (!controls) return
    if (focus !== last.current) {
      last.current = focus
      const file = focus ? map.files.find((f) => f.path === focus) : undefined
      const target = file ? new THREE.Vector3(file.x, file.y, file.z) : new THREE.Vector3()
      // Approach from the side the camera is already on, so the turn is short.
      const away = camera.position.clone().sub(controls.target).normalize()
      // Close enough to read the folder, far enough to see its neighbours.
      const folder = file && map.folders.find((f) => f.name === file.folder)
      const distance = folder ? Math.max(11, folder.radius * 6) : reach * 2.1
      goal.current = { target, position: target.clone().add(away.multiplyScalar(distance)) }
      flying.current = true
      if (reducedMotion) {
        controls.target.copy(goal.current.target)
        camera.position.copy(goal.current.position)
        flying.current = false
      }
    }
    if (!flying.current) return
    controls.target.lerp(goal.current.target, 0.08)
    camera.position.lerp(goal.current.position, 0.08)
    if (camera.position.distanceTo(goal.current.position) < 0.05) flying.current = false
  })
  return null
}
