import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { DOC_TYPE_LABELS, ROLE_LABELS, STATUS_LABELS, VISIBILITY_LABELS } from '../../constants'
import type { TrendPoint } from '../../api/client'

const PALETTE = ['#2f5d50', '#c08a3e', '#6b8f84', '#9c6b3f', '#475569', '#a8b5b0']

function labelMap(map: Record<string, string>, key: string): string {
  return map[key] || key
}

const tooltipStyle = {
  borderRadius: 12,
  border: '1px solid #E7E5DF',
  background: '#FFFFFF',
  fontSize: 12,
  color: '#1F2421',
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#E7E5DF" vertical={false} />
        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6B7280' }} tickLine={false} axisLine={false} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#6B7280' }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} 次提问`, '数量']} />
        <Bar dataKey="count" name="提问数" fill="#2f5d50" radius={[6, 6, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}

function DonutChart({
  data,
  labels,
}: {
  data: Record<string, number>
  labels: Record<string, string>
}) {
  const rows = Object.entries(data)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => ({ name: labelMap(labels, k), value: v }))
  if (rows.length === 0) {
    return <div className="flex h-56 items-center justify-center text-sm text-muted">暂无数据</div>
  }
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={rows} dataKey="value" nameKey="name" innerRadius={54} outerRadius={86} paddingAngle={2}>
          {rows.map((row, i) => (
            <Cell key={row.name} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12, color: '#1F2421' }} />
      </PieChart>
    </ResponsiveContainer>
  )
}

export function DocTypeChart({ data }: { data: Record<string, number> }) {
  return <DonutChart data={data} labels={DOC_TYPE_LABELS as Record<string, string>} />
}

export function VisibilityChart({ data }: { data: Record<string, number> }) {
  return <DonutChart data={data} labels={VISIBILITY_LABELS as Record<string, string>} />
}

export function RoleChart({ data }: { data: Record<string, number> }) {
  return <DonutChart data={data} labels={ROLE_LABELS as Record<string, string>} />
}

export function StatusChart({ data }: { data: Record<string, number> }) {
  return <DonutChart data={data} labels={STATUS_LABELS} />
}
