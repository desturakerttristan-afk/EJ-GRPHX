import { peso } from '@/lib/format';

export type Series = { name: string; color: string; values: number[] };

export function TrendChart({ labels, series, height = 160 }: { labels: string[]; series: Series[]; height?: number }) {
  const width = 720;
  const chartHeight = Math.max(180, height + 36);
  const plot = { left: 84, right: width - 16, top: 16, bottom: chartHeight - 34 };
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (index: number) => labels.length < 2
    ? (plot.left + plot.right) / 2
    : plot.left + (index / (labels.length - 1)) * (plot.right - plot.left);
  const y = (value: number) => plot.bottom - (Math.max(0, value) / max) * (plot.bottom - plot.top);
  const compactPeso = (value: number) => value >= 1_000_000
    ? `₱${(value / 1_000_000).toFixed(1)}m`
    : value >= 1_000
      ? `₱${Math.round(value / 1_000)}k`
      : `₱${Math.round(value)}`;

  return (
    <div className="trend-chart">
      <div className="trend-legend muted">
        {series.map((s) => (
          <span key={s.name}><span className="trend-legend-line" style={{ backgroundColor: s.color }} />{s.name}</span>
        ))}
      </div>
      <svg
        className="trend-chart-svg"
        viewBox={`0 0 ${width} ${chartHeight}`}
        role="img"
        aria-label={`Collections, approved expenses, and job-order sales for ${labels.length} ${labels.length === 1 ? 'period' : 'periods'}`}
      >
        <defs>
          {series.map((item, index) => (
            <linearGradient key={item.name} id={`trend-fill-${index}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={item.color} stopOpacity=".22" />
              <stop offset="100%" stopColor={item.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0, 1, 2, 3].map((step) => {
          const value = (max / 3) * (3 - step);
          const lineY = plot.top + (step / 3) * (plot.bottom - plot.top);
          return (
            <g key={step}>
              <line className="trend-gridline" x1={plot.left} x2={plot.right} y1={lineY} y2={lineY} />
              <text className="trend-axis-label" x={plot.left - 10} y={lineY + 4} textAnchor="end">{compactPeso(value)}</text>
            </g>
          );
        })}
        {series.map((item, seriesIndex) => {
          const points = item.values.map((value, index) => `${x(index)},${y(value)}`);
          const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point}`).join(' ');
          const area = `${path} L ${x(item.values.length - 1)},${plot.bottom} L ${x(0)},${plot.bottom} Z`;
          return (
            <g key={item.name}>
              {seriesIndex === 0 && <path className="trend-area" d={area} fill={`url(#trend-fill-${seriesIndex})`} />}
              <path
                className="trend-line"
                d={path}
                pathLength={1}
                stroke={item.color}
              />
              {item.values.map((value, index) => (
                <circle
                  key={`${item.name}-${labels[index]}`}
                  className="trend-point"
                  cx={x(index)}
                  cy={y(value)}
                  r="5"
                  fill={item.color}
                  style={{ animationDelay: `${Math.min(index * 110 + seriesIndex * 180, 1800)}ms` }}
                >
                  <title>{`${labels[index]} · ${item.name}: ${peso(value)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {labels.map((label, index) => (
          <text key={label} className="trend-axis-label" x={x(index)} y={chartHeight - 8} textAnchor="middle">{label}</text>
        ))}
      </svg>
    </div>
  );
}

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values.length) return null;
  const width = 96;
  const height = 34;
  const max = Math.max(1, ...values);
  const points = values.map((value, index) => {
    const pointX = values.length < 2 ? width / 2 : (index / (values.length - 1)) * width;
    const pointY = height - 3 - (Math.max(0, value) / max) * (height - 6);
    return `${pointX},${pointY}`;
  });

  return (
    <svg className="dashboard-sparkline" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline className="dashboard-sparkline-line" points={points.join(' ')} pathLength={1} style={{ stroke: color }} />
    </svg>
  );
}

export function DonutChart({ rows }: { rows: { label: string; value: number }[] }) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const colors = ['#67d6bb', '#a990ff', '#f4b942', '#73adff', '#ff879d', '#7bd3ff'];
  let offset = 0;
  const segments = rows.map((row, index) => {
    const length = total ? (row.value / total) * circumference : 0;
    const segment = { ...row, color: colors[index % colors.length], length, offset };
    offset += length;
    return segment;
  });

  return (
    <svg
      className="dashboard-donut"
      viewBox="0 0 100 100"
      role="img"
      aria-label={`Open job orders by status: ${rows.map((row) => `${row.label} ${row.value}`).join(', ') || 'none'}`}
    >
      <circle className="dashboard-donut-track" cx="50" cy="50" r={radius} />
      {segments.map((segment) => (
        <circle
          className="dashboard-donut-segment"
          key={segment.label}
          cx="50"
          cy="50"
          r={radius}
          stroke={segment.color}
          strokeDasharray={`${segment.length} ${circumference}`}
          strokeDashoffset={-segment.offset}
          style={{ animationDelay: `${segments.indexOf(segment) * 180}ms` }}
        />
      ))}
      <text className="dashboard-donut-total" x="50" y="48">{total}</text>
      <text className="dashboard-donut-caption" x="50" y="61">OPEN</text>
    </svg>
  );
}

export function HBars({ rows }: { rows: { label: string; value: number; note?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="hbar-list">
        {rows.map((r, index) => (
        <div className="hbar-row" key={r.label}>
          <div className="hbar-heading">
            <span>{r.label}</span><span className="muted">{r.note ?? ''}</span>
          </div>
          <div className="hbar-track">
            <div
              className="hbar-fill"
              style={{ '--bar-width': `${(r.value / max) * 100}%`, animationDelay: `${index * 140}ms` } as React.CSSProperties}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
