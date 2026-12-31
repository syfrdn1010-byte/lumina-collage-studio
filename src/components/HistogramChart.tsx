import React from 'react';
import { HistogramData } from '../types/collage';

interface HistogramChartProps {
  data: HistogramData | null;
}

function buildAreaPath(values: number[], width: number, height: number): string {
  if (!values.length) return '';
  const stepX = width / Math.max(1, values.length - 1);
  let d = `M 0 ${height}`;
  for (let i = 0; i < values.length; i++) {
    const x = (i * stepX).toFixed(1);
    const y = (height - Math.min(1, values[i]) * (height - 4)).toFixed(1);
    d += ` L ${x} ${y}`;
  }
  d += ` L ${width} ${height} Z`;
  return d;
}

export const HistogramChart: React.FC<HistogramChartProps> = ({ data }) => {
  const w = 260;
  const h = 66;

  if (!data) {
    return (
      <div className="histogram-box" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Histogram RGB</span>
      </div>
    );
  }

  return (
    <div className="histogram-box" title="Histogram RGB & Luminance Langsung">
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {/* Subtle tonal quarter guides */}
        <line x1={w * 0.25} y1={0} x2={w * 0.25} y2={h} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
        <line x1={w * 0.5} y1={0} x2={w * 0.5} y2={h} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        <line x1={w * 0.75} y1={0} x2={w * 0.75} y2={h} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

        <path d={buildAreaPath(data.r, w, h)} fill="rgba(255, 69, 58, 0.36)" />
        <path d={buildAreaPath(data.g, w, h)} fill="rgba(50, 215, 75, 0.34)" />
        <path d={buildAreaPath(data.b, w, h)} fill="rgba(10, 132, 255, 0.38)" />
        <path
          d={buildAreaPath(data.l, w, h)}
          fill="rgba(245, 245, 247, 0.16)"
          stroke="rgba(245, 245, 247, 0.55)"
          strokeWidth="1"
        />
      </svg>
    </div>
  );
};
