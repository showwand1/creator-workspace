'use client'
import { useEffect, useState, type ReactElement } from 'react'
import { ResponsiveContainer } from 'recharts'

export const tooltipStyle = {
  background: 'var(--panel)',
  border: '1px solid var(--line)',
  borderRadius: 10,
  color: 'var(--text)',
  fontSize: 12,
}

// Shows a shimmering placeholder instantly, then swaps in the chart.
export default function ChartBox({ height, children }: { height: number; children: ReactElement }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return (
    <div style={{ height }}>
      {mounted ? (
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      ) : (
        <div className="skeleton" style={{ height: '100%' }} />
      )}
    </div>
  )
}
