import { Suspense, lazy, useEffect, useState } from 'react'

const RagScene = lazy(() => import('./RagProceduralScene'))

/** 是否应降级为静态插画：减少动效偏好、小屏或低端设备。 */
function shouldDegrade(): boolean {
  if (typeof window === 'undefined') return true
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true
  if (window.innerWidth < 768) return true
  const nav = navigator as Navigator & { hardwareConcurrency?: number; deviceMemory?: number }
  if ((nav.hardwareConcurrency ?? 8) <= 2) return true
  if ((nav as Navigator & { deviceMemory?: number }).deviceMemory !== undefined && ((nav as Navigator & { deviceMemory?: number }).deviceMemory as number) < 2) return true
  // 无 WebGL 环境直接降级
  try {
    const canvas = document.createElement('canvas')
    if (!canvas.getContext('webgl') && !canvas.getContext('experimental-webgl')) return true
  } catch {
    return true
  }
  return false
}

function StaticIllustration() {
  return (
    <div className="flex h-full w-full items-center justify-center" aria-hidden="true">
      <svg viewBox="0 0 360 360" className="h-full max-h-[360px] w-full max-w-[360px]">
        <defs>
          <radialGradient id="core" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#4d7a6c" />
            <stop offset="100%" stopColor="#2f5d50" />
          </radialGradient>
        </defs>
        <g stroke="#8aa39a" strokeDasharray="4 4" strokeWidth="1" opacity="0.6">
          <line x1="180" y1="170" x2="70" y2="80" />
          <line x1="180" y1="170" x2="290" y2="72" />
          <line x1="180" y1="170" x2="62" y2="252" />
          <line x1="180" y1="170" x2="298" y2="246" />
          <line x1="180" y1="170" x2="190" y2="52" />
        </g>
        <polygon points="180,96 236,128 236,200 180,232 124,200 124,128" fill="url(#core)" />
        <polygon points="180,96 236,128 236,200 180,232 124,200 124,128" fill="none" stroke="#c08a3e" strokeWidth="1.5" opacity="0.7" />
        <g fill="#faf9f6" stroke="#e7e5df">
          <rect x="48" y="54" width="44" height="58" rx="5" />
          <rect x="270" y="44" width="44" height="58" rx="5" fill="#f3ead9" />
          <rect x="38" y="228" width="44" height="58" rx="5" fill="#e8f0ec" />
          <rect x="278" y="220" width="44" height="58" rx="5" />
          <rect x="168" y="24" width="44" height="58" rx="5" fill="#eef2f0" />
        </g>
        <g stroke="#c9c6bd" strokeWidth="2">
          <line x1="56" y1="70" x2="80" y2="70" />
          <line x1="56" y1="80" x2="74" y2="80" />
          <line x1="278" y1="60" x2="302" y2="60" />
          <line x1="278" y1="70" x2="296" y2="70" />
          <line x1="46" y1="244" x2="70" y2="244" />
          <line x1="286" y1="236" x2="310" y2="236" />
          <line x1="176" y1="40" x2="200" y2="40" />
        </g>
      </svg>
    </div>
  )
}

/** 首页 Hero 三维场景：懒加载 R3F，低端/移动端/减少动效时降级为静态 SVG。 */
export default function HeroScene() {
  const [mode, setMode] = useState<'probing' | '3d' | 'static'>('probing')

  useEffect(() => {
    setMode(shouldDegrade() ? 'static' : '3d')
  }, [])

  if (mode !== '3d') return <StaticIllustration />

  return (
    <div className="h-full w-full" role="img" aria-label="三维知识图谱示意：知识核与悬浮文档节点">
      <Suspense fallback={<StaticIllustration />}>
        <RagScene />
      </Suspense>
    </div>
  )
}
