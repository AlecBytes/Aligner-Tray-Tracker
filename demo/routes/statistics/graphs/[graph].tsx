import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { formatStatisticsDuration as duration, formatStatisticsGoalDifference as difference,
  formatStatisticsTrayDuration as trayDuration } from '@/features/statistics/statistics-calculations';
import { getStatisticsGraphDefinition, parseStatisticsGraphKind } from '@/features/statistics/statistics-graph-config';
import type { StatisticsGraphRange } from '@/features/statistics/statistics-model';
import { useStatisticsGraph } from '@/features/statistics/use-statistics-graph';
import { Goal, Metric } from '../../../metrics';

const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const ranges = [['7-days', '7 Days'], ['30-days', '30 Days'], ['treatment', 'Treatment']] as const;

type Bar = { label: string; value: number; detail: string; color: string };

function Chart({ bars, trays }: { bars: Bar[]; trays: boolean }) {
  const [index, setIndex] = useState(bars.length - 1);
  const plot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (plot.current) plot.current.scrollLeft = plot.current.scrollWidth;
  }, []);

  if (!bars.length) return <p>No data for this range.</p>;
  const selected = bars[index] ?? bars[bars.length - 1];
  const max = Math.ceil(Math.max(0, ...bars.map(bar => bar.value)));
  const min = Math.floor(Math.min(0, ...bars.map(bar => bar.value)));
  const span = max - min || 1;
  const scale = (value: number) => 100 * (value - min) / span;
  const step = Math.max(1, Math.ceil(span / 4));
  const ticks = [];
  for (let tick = Math.ceil(min / step) * step; tick <= max; tick += step) ticks.push(tick);

  return <div className="group chart">
    <output>{selected.label} · {selected.detail}</output>
    <div className="chart-area">
      {ticks.map(tick => <div key={tick} className={tick === 0 ? 'tick zero' : 'tick'}
        style={{ bottom: scale(tick) + '%' }}><span>{tick}</span></div>)}
      <div className="bars" ref={plot}>
        {bars.map((bar, i) => <button key={i} aria-label={bar.label + ', ' + bar.detail}
          aria-pressed={i === index} onClick={() => setIndex(i)}
          style={{ minWidth: trays ? 70 : 45 }}>
          <i style={{ bottom: scale(Math.min(bar.value, 0)) + '%',
            height: Math.abs(bar.value) / span * 100 + '%', background: bar.color }} />
          <span>{bar.label}</span>
        </button>)}
      </div>
    </div>
    {!trays && <div className="legend"><Goal met /><Goal met={false} /></div>}
  </div>;
}

export default function Graph() {
  const kind = parseStatisticsGraphKind(useLocalSearchParams<{ graph: string }>().graph);
  const [range, setRange] = useState<StatisticsGraphRange>('7-days');
  const { graph, error, refresh } = useStatisticsGraph(range);
  if (!kind) return <p>Unknown graph.</p>;
  if (!graph) return <div className="form-page">{error || 'Loading graph…'}
    {error && <button className="glass" onClick={refresh}>Retry</button>}</div>;

  const trays = kind === 'tray-progress';
  const wear = kind === 'wear-time';
  const bars = trays ? graph.trayPeriods.map(point => ({
    label: point.label, value: point.durationSeconds / 86400,
    detail: trayDuration(point.durationSeconds), color: 'var(--accent)',
  })) : graph.dailyPoints.map(point => ({
    label: day.format(point.dateStart),
    value: (wear ? point.inSeconds : point.goalDifferenceSeconds) / 3600,
    detail: wear ? duration(point.inSeconds) : difference(point.goalDifferenceSeconds),
    color: point.goalMet ? 'var(--green)' : 'var(--orange)',
  }));

  return <div className="form-page stats">
    <Stack.Screen options={{ title: getStatisticsGraphDefinition(kind).title }} />
    <div className="segments">
      {ranges.map(([key, label]) => <button key={key} aria-pressed={range === key}
        onClick={() => setRange(key)}>{label}</button>)}
    </div>
    <h2>{trays ? 'Elapsed Days Per Tray Period' : wear ? 'Recorded Wear Hours' : 'Hours From Goal'}</h2>
    <Chart key={range} bars={bars} trays={trays} />
    {trays ? graph.trayPeriods.slice().reverse().map(point => <div key={point.id}>
      <h2>{point.label}{point.isActive && <span>Current</span>}</h2>
      <div className="group">
        <Metric label="Duration" value={trayDuration(point.durationSeconds)} />
        <Metric label="From" value={time.format(point.startedAt)} />
        <Metric label="Through" value={time.format(point.endedAt)} />
      </div>
    </div>) : graph.dailyPoints.slice().reverse().map(point => <div key={point.dateStart}>
      <h2>{date.format(point.dateStart)}{wear && <Goal met={point.goalMet} />}</h2>
      <div className="group">
        <Metric label="Wear time" value={duration(point.inSeconds)} />
        <Metric label="Prescribed goal" value={duration(point.goalSeconds)} />
        {!wear && <Metric label="Result" value={difference(point.goalDifferenceSeconds)} />}
      </div>
    </div>)}
  </div>;
}
