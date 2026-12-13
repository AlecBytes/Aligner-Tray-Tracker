import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import { addLocalDays, formatLocalTime, parseLocalDateKey } from '@/features/edit-times/edit-times-dates';
import { useTimelineRepository, useTimelineScope } from '@/features/edit-times/timeline-context';
import { Icon, useSample } from '../../ui';

const heading = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export default function DailyHistory() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const router = useRouter();
  const { getWearPunchesForDay } = useTimelineRepository();
  const scope = useTimelineScope();
  const start = parseLocalDateKey(date);
  const read = useCallback(async (db: SQLiteDatabase) => {
    if (start === null) throw new Error('Invalid date');
    return getWearPunchesForDay(db, start, addLocalDays(start, 1));
  }, [getWearPunchesForDay, start]);
  const { value, error } = useSample(read);

  if (start === null || !value) return <p>{error || 'Loading events…'}</p>;
  return <div className="form-page history-list">
    <h2>{heading.format(start)}</h2>
    <div className="group">
      {!value.length && <p>No IN/OUT events were recorded on this day.</p>}
      {value.map(punch => <button className="row" key={punch.id} onClick={() => router.push({
        pathname: '/edit-times/event', params: { ...scope, id: String(punch.id) },
      })}>
        <span>{formatLocalTime(punch.timestamp)}</span>
        <b>{punch.status}</b><Icon name="next" />
      </button>)}
    </div>
    <div className="group save">
      <button className="primary" onClick={() => router.push({ pathname: '/edit-times/add', params: { ...scope, date } })}>
        ＋ Add Missing Time
      </button>
    </div>
  </div>;
}
