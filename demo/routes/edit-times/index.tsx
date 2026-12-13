import { useRouter } from 'expo-router';
import { buildTreatmentDateHistory, type TreatmentHistoryDay } from '@/features/edit-times/edit-times-dates';
import { useTimelineRepository, useTimelineScope } from '@/features/edit-times/timeline-context';
import { Icon, useSample } from '../../ui';

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export default function History() {
  const { getTreatmentHistoryStart } = useTimelineRepository();
  const scope = useTimelineScope();
  const router = useRouter();
  const { value, error } = useSample(getTreatmentHistoryStart);
  if (value === null) return <p>{error || 'Loading history…'}</p>;
  const history = buildTreatmentDateHistory(value);

  function days(entries: TreatmentHistoryDay[], current = false) {
    return entries.map(({ dateKey, timestamp }, i) =>
      <button className="row" key={dateKey}
        onClick={() => router.push({ pathname: '/edit-times/day', params: { ...scope, date: dateKey } })}>
        {current && i === 0 ? 'Today — ' : ''}{dayLabel.format(timestamp)}
        <Icon name="next" />
      </button>);
  }

  return <div className="form-page history-list">
    <div className="group">{days(history.currentWeekDays, true)}</div>
    <small>Select a day to review and correct its IN/OUT events.</small>
    {history.previousWeeks.length > 0 && <>
      <h2>Previous Weeks</h2>
      <div className="group">
        {history.previousWeeks.map(week => <details key={week.weekNumber}>
          <summary className="row">
            Week {week.weekNumber} — {shortDate.format(week.startTimestamp)}–{shortDate.format(week.endTimestamp)}
            <Icon name="next" />
          </summary>
          {days(week.days)}
        </details>)}
      </div>
    </>}
  </div>;
}
