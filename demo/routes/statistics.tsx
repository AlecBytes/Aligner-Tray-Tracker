import { createStatisticsReadModel, formatStatisticsDuration as duration } from '@/features/statistics/statistics-calculations';
import type { StatisticsSummary } from '@/features/statistics/statistics-model';
import { getStatisticsSnapshot } from '@/features/statistics/statistics-repository';
import { Goal, Metric } from '../metrics';
import { Row, useSample } from '../ui';

const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

async function read(db: Parameters<typeof getStatisticsSnapshot>[0]) {
  const snapshot = await getStatisticsSnapshot(db);
  if (!snapshot) throw new Error('No treatment history');
  return createStatisticsReadModel(snapshot);
}

function Summary({ data, days }: { data: StatisticsSummary; days?: number }) {
  return <div className="group">
    {days !== undefined && <Metric label="Days worn" value={String(days)} />}
    <Metric label="Average IN per tracked day" value={duration(data.averageInSeconds)} />
    <Metric label="Average OUT per tracked day" value={duration(data.averageOutSeconds)} />
    <Metric label="Days meeting prescribed goal" value={`${data.goalMetDays} / ${data.trackedDays}`} />
  </div>;
}

export default function Statistics() {
  const { value, error } = useSample(read);
  if (!value) return <p>{error || 'Loading statistics…'}</p>;
  return <div className="form-page stats">
    <div className="group"><Row href="/statistics/graphs" icon="chart" title="Graphs" /></div>
    <h2>Current Tray</h2>
    <Summary data={value.currentTray} days={value.currentTray.daysWorn} />
    <h2>Treatment Overall</h2>
    <Summary data={value.treatmentOverall} />
    {value.recentDays.map(day => <div key={day.dateStart}>
      <h2>{date.format(day.dateStart)}<Goal met={day.goalMet} /></h2>
      <div className="group">
        <Metric label="IN" value={duration(day.inSeconds)} />
        <Metric label="OUT" value={duration(day.outSeconds)} />
      </div>
    </div>)}
  </div>;
}
