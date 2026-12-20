import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart as EBarChart, LineChart as ELineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { EChartsOption } from 'echarts';

echarts.use([EBarChart, ELineChart, GridComponent, LegendComponent, TooltipComponent, SVGRenderer]);

/**
 * Bar and line charts on ECharts, with the props this app uses. They stand in for the AppKit UI
 * charts of the Databricks version and read the theme's --chart-* CSS variables.
 */

type Row = Record<string, string | number>;
type ClickInfo = { name: string; seriesIndex: number; value: unknown };

type CommonProps = {
  data: Row[];
  xKey: string;
  yKey: string | string[];
  height?: number;
  loading?: boolean;
  error?: string;
  showLegend?: boolean;
  valueFormatter?: (v: string | number) => string;
  onDataClick?: (d: ClickInfo) => void;
  ariaLabel?: string;
};

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function palette(): string[] {
  return [1, 2, 3, 4, 5, 6].map((i) => cssVar(`--chart-cat-${i}`, '#1e4d3a'));
}

function useChart(option: () => EChartsOption, onDataClick: CommonProps['onDataClick'], deps: unknown[]) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const click = useRef(onDataClick);
  click.current = onDataClick;

  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: 'svg' });
    chart.current = c;
    c.on('click', (p) => click.current?.({ name: String(p.name), seriesIndex: p.seriesIndex ?? 0, value: p.value }));
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.setOption(option(), { notMerge: true });
    // Callers pass the values their option depends on.
  }, deps);

  return el;
}

function Frame({ height, loading, error, ariaLabel, el }: { height: number; loading?: boolean; error?: string; ariaLabel?: string; el: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div className="relative" style={{ height }}>
      <div ref={el} role="img" aria-label={ariaLabel} className="size-full" />
      {loading && <div className="absolute inset-0 animate-pulse rounded-md bg-muted/60" />}
      {error && !loading && <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">{error}</div>}
    </div>
  );
}

function baseOption(p: CommonProps, keys: string[]): EChartsOption {
  const fmt = p.valueFormatter ?? ((v: string | number) => String(v));
  const axisLabel = cssVar('--chart-axis-label', '#5c4c3c');
  return {
    color: palette(),
    animationDuration: 300,
    textStyle: { fontFamily: 'DM Sans, Inter, system-ui, sans-serif' },
    legend: p.showLegend === false || keys.length < 2 ? undefined : { top: 0, textStyle: { color: axisLabel } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: cssVar('--chart-tooltip-bg', '#fffaf0'),
      valueFormatter: (v) => fmt(typeof v === 'number' || typeof v === 'string' ? v : String(v)),
    },
  };
}

export function BarChart(p: CommonProps & { orientation?: 'horizontal' | 'vertical'; selected?: string }) {
  const keys = Array.isArray(p.yKey) ? p.yKey : [p.yKey];
  const horizontal = p.orientation === 'horizontal';
  const height = p.height ?? 300;
  const el = useChart(
    () => {
      const fmt = p.valueFormatter ?? ((v: string | number) => String(v));
      const cats = p.data.map((r) => String(r[p.xKey]));
      const axisLabel = cssVar('--chart-axis-label', '#5c4c3c');
      const grid = cssVar('--chart-grid', '#e3d6b8');
      const catAxis = { type: 'category' as const, data: horizontal ? [...cats].reverse() : cats, axisLabel: { color: axisLabel }, axisTick: { show: false } };
      const valAxis = { type: 'value' as const, axisLabel: { color: axisLabel, formatter: (v: number) => fmt(v) }, splitLine: { lineStyle: { color: grid } } };
      const rows = horizontal ? [...p.data].reverse() : p.data;
      return {
        ...baseOption(p, keys),
        grid: { left: 8, right: 24, top: keys.length > 1 && p.showLegend !== false ? 32 : 8, bottom: 8, containLabel: true },
        xAxis: horizontal ? valAxis : catAxis,
        yAxis: horizontal ? catAxis : valAxis,
        series: keys.map((k) => ({
          type: 'bar' as const,
          name: k,
          barMaxWidth: 22,
          data: rows.map((r) => ({
            value: Number(r[k] ?? 0),
            itemStyle: p.selected && String(r[p.xKey]) !== p.selected ? { opacity: 0.45 } : undefined,
          })),
        })),
      };
    },
    p.onDataClick,
    [p.data, p.xKey, JSON.stringify(keys), horizontal, p.selected, p.valueFormatter, p.showLegend],
  );
  return <Frame height={height} loading={p.loading} error={p.error} ariaLabel={p.ariaLabel} el={el} />;
}

export function LineChart(p: CommonProps & { xType?: 'category' | 'value'; smooth?: boolean; showSymbol?: boolean }) {
  const keys = Array.isArray(p.yKey) ? p.yKey : [p.yKey];
  const height = p.height ?? 300;
  const el = useChart(
    () => {
      const fmt = p.valueFormatter ?? ((v: string | number) => String(v));
      const axisLabel = cssVar('--chart-axis-label', '#5c4c3c');
      const grid = cssVar('--chart-grid', '#e3d6b8');
      return {
        ...baseOption(p, keys),
        grid: { left: 8, right: 24, top: keys.length > 1 && p.showLegend !== false ? 32 : 8, bottom: 8, containLabel: true },
        xAxis: { type: 'category', data: p.data.map((r) => String(r[p.xKey])), axisLabel: { color: axisLabel }, boundaryGap: false },
        yAxis: { type: 'value', axisLabel: { color: axisLabel, formatter: (v: number) => fmt(v) }, splitLine: { lineStyle: { color: grid } } },
        series: keys.map((k) => ({
          type: 'line' as const,
          name: k,
          smooth: p.smooth ?? false,
          showSymbol: p.showSymbol ?? false,
          data: p.data.map((r) => Number(r[k] ?? 0)),
        })),
      };
    },
    p.onDataClick,
    [p.data, p.xKey, JSON.stringify(keys), p.smooth, p.showSymbol, p.valueFormatter, p.showLegend],
  );
  return <Frame height={height} loading={p.loading} error={p.error} ariaLabel={p.ariaLabel} el={el} />;
}
