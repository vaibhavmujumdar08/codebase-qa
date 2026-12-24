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

type Vec = [number, number, number]
type Label = { id: string; text: string; at: Vec; tone: 'folder' | 'cyan' | 'amber' | 'plain' }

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
function constellations(map: RepoMap): Vec[][] {
  const segments: Vec[][] = []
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
      segments.push([[best.a.x, best.a.y, best.a.z], [b.x, b.y, b.z]])
      inTree.push(b)
    }
  }
  return segments
}

export default function StarMap({ map, hits = new Set(), opened = new Set(), focus = null, active = false, reducedMotion, label, onPick }: Props) {
  const [hovered, setHovered] = useState<MapFile | null>(null)
  const reach = useMemo(() => Math.max(8, ...map.folders.map((f) => Math.hypot(f.x, f.y, f.z) + f.radius)), [map])
  const byPath = useMemo(() => new Map(map.files.map((f) => [f.path, f])), [map])
  const lines = useMemo(() => constellations(map), [map])
  const labelRefs = useRef(new Map<string, HTMLSpanElement>())

  const labels: Label[] = map.folders.map((f) => ({
    id: `folder:${f.name}`,
    text: f.name === '(root)' ? 'top level' : `${f.name}/`,
    at: [f.x, f.y + f.radius + 0.8, f.z],
    tone: 'folder',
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
    <div className="map" role="img" aria-label={label}>
      <Canvas camera={{ position: [0, reach * 0.35, reach * 2.1], fov: 50 }} dpr={[1, 2]}>
        <Stars radius={reach * 6} depth={reach * 2} count={1500} factor={3} saturation={0} fade speed={reducedMotion ? 0 : 0.5} />
        {lines.map((points, i) => (
          <Line key={i} points={points} color={FAINT} lineWidth={1} transparent opacity={active ? 0.35 : 0.6} />
        ))}
        {map.files.map((file) => {
          const isOpen = opened.has(file.path)
          const isHit = hits.has(file.path) && !isOpen
          const color = isOpen ? AMBER : isHit ? CYAN : active ? '#7F8BA6' : STAR
          const size = file.size * 0.7
          return (
            <group key={file.path} position={[file.x, file.y, file.z]}>
              <mesh
                onClick={(e) => { e.stopPropagation(); onPick?.(file.path) }}
                onPointerOver={(e) => { e.stopPropagation(); setHovered(file); document.body.style.cursor = 'pointer' }}
                onPointerOut={() => { setHovered(null); document.body.style.cursor = '' }}
              >
                <sphereGeometry args={[size, 16, 16]} />
                <meshBasicMaterial color={color} transparent opacity={isOpen || isHit ? 1 : active ? 0.5 : 0.9} />
              </mesh>
              <sprite scale={size * (isOpen ? 9 : isHit ? 7 : 4.5)}>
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
        <OrbitControls makeDefault enablePan={false} minDistance={2} maxDistance={reach * 4} autoRotate={!reducedMotion && !focus} autoRotateSpeed={0.35} enableDamping={!reducedMotion} />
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
            {l.text}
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
    for (const l of labels) {
      const el = refs.current.get(l.id)
      if (!el) continue
      v.set(...l.at).project(camera)
      const behind = v.z > 1
      const x = ((v.x + 1) / 2) * size.width
      const y = ((1 - v.y) / 2) * size.height
      const centre = l.tone === 'folder' ? 'translate(-50%, -50%)' : 'translate(0, -50%)'
      el.style.transform = `translate(${x}px, ${y}px) ${centre}`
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
