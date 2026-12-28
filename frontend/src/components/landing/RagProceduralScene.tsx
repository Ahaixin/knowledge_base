import { useMemo, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Float, Line, Sparkles } from '@react-three/drei'
import * as THREE from 'three'

/** 知识核：缓慢自转的二十面体 + 内层线框。 */
function KnowledgeCore() {
  const outer = useRef<THREE.Mesh>(null)
  const inner = useRef<THREE.Mesh>(null)
  useFrame((_, delta) => {
    if (outer.current) {
      outer.current.rotation.y += delta * 0.25
      outer.current.rotation.x += delta * 0.08
    }
    if (inner.current) inner.current.rotation.y -= delta * 0.4
  })
  return (
    <group>
      <mesh ref={outer}>
        <icosahedronGeometry args={[1.05, 1]} />
        <meshStandardMaterial color="#2f5d50" roughness={0.35} metalness={0.15} flatShading />
      </mesh>
      <mesh ref={inner}>
        <icosahedronGeometry args={[1.32, 0]} />
        <meshBasicMaterial color="#c08a3e" wireframe transparent opacity={0.35} />
      </mesh>
    </group>
  )
}

type NodePos = [number, number, number]

/** 悬浮的文档节点：围绕知识核排布的圆角卡片。 */
function DocNode({ position, color, delay }: { position: NodePos; color: string; delay: number }) {
  const mesh = useRef<THREE.Mesh>(null)
  useFrame(state => {
    if (!mesh.current) return
    const t = state.clock.elapsedTime + delay
    mesh.current.position.y = position[1] + Math.sin(t * 0.8) * 0.12
    mesh.current.rotation.z = Math.sin(t * 0.5) * 0.12
  })
  return (
    <mesh ref={mesh} position={position} rotation={[0.1, -0.35, 0]}>
      <boxGeometry args={[0.55, 0.72, 0.06]} />
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.05} />
    </mesh>
  )
}

const NODES: Array<{ pos: NodePos; color: string; delay: number }> = [
  { pos: [-2.1, 0.9, 0.4], color: '#faf9f6', delay: 0 },
  { pos: [2.05, 1.15, -0.3], color: '#f3ead9', delay: 0.9 },
  { pos: [-1.75, -1.05, -0.55], color: '#e8f0ec', delay: 1.7 },
  { pos: [1.8, -0.85, 0.6], color: '#faf9f6', delay: 2.4 },
  { pos: [0.25, 1.75, -0.8], color: '#eef2f0', delay: 3.1 },
]

function Edges() {
  const lines = useMemo(
    () => NODES.map(n => ({ points: [n.pos, [0, 0, 0]] as Array<NodePos | [number, number, number]> })),
    [],
  )
  return (
    <>
      {lines.map((line, i) => (
        <Line
          key={i}
          points={line.points}
          color="#8aa39a"
          lineWidth={1}
          transparent
          opacity={0.45}
          dashed
          dashSize={0.12}
          gapSize={0.08}
        />
      ))}
    </>
  )
}

function Rig() {
  const group = useRef<THREE.Group>(null)
  useFrame((state, delta) => {
    if (!group.current) return
    const targetY = state.pointer.x * 0.25
    const targetX = -state.pointer.y * 0.12
    group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, targetY, 2.5, delta)
    group.current.rotation.x = THREE.MathUtils.damp(group.current.rotation.x, targetX, 2.5, delta)
  })
  return (
    <group ref={group}>
      <KnowledgeCore />
      {NODES.map((n, i) => (
        <DocNode key={i} position={n.pos} color={n.color} delay={n.delay} />
      ))}
      <Edges />
    </group>
  )
}

export function RagScene() {
  return (
    <Canvas dpr={[1, 1.75]} camera={{ position: [0, 0.3, 6.2], fov: 42 }} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.9} />
      <directionalLight position={[4, 6, 5]} intensity={1.6} color="#ffffff" />
      <pointLight position={[-4, -2, -3]} intensity={1.2} color="#c08a3e" />
      <Float speed={1.2} rotationIntensity={0.15} floatIntensity={0.35}>
        <Rig />
      </Float>
      <Sparkles count={36} scale={[7, 4.5, 4]} size={1.6} speed={0.25} opacity={0.35} color="#2f5d50" />
    </Canvas>
  )
}

export default RagScene
