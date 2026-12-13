import { useRouter } from 'expo-router';
import { Image } from 'react-native';
import { formatDuration } from '@/features/tracker/tracker-calculations';
import type { TrackerPresentationProps } from '@/features/tracker/tracker-presentation-model';
import { Icon } from './ui';

const trays = {
  IN: require('../assets/images/tray-in.png'),
  OUT: require('../assets/images/tray-out.png'),
};

export function TrackerPresentation(props: TrackerPresentationProps) {
  const router = useRouter();
  const { treatment, retainer, status, actionsDisabled, latestPunch } = props;
  const inside = status === 'IN';
  const subject = retainer ? 'RETAINERS' : 'TRAYS';

  function edit() {
    if (!latestPunch) return;
    router.push({
      pathname: '/edit-times/event',
      params: { id: String(latestPunch.id),
        ...(retainer && { timeline: 'retainer', periodId: String(retainer.periodId) }) },
    });
  }

  return <div className="tracker">
    <div className="summary">
      <button className="glass" aria-label="Open notifications" disabled={actionsDisabled}
        onClick={() => router.push('/notifications')}><Icon name="bell" /></button>
      {treatment && <div>
        <small>TRAY</small>
        <strong>{treatment.currentTrayNumber} / {treatment.totalTrays}</strong>
        <b>Day {treatment.trayDay}</b>
        <span>{treatment.daysRemaining} {Math.abs(treatment.daysRemaining) === 1 ? 'day' : 'days'} left</span>
      </div>}
      {retainer && <div><small>RETAINER MODE</small><b>{retainer.durationLabel}</b>{retainer.duration}</div>}
      <button className="glass" disabled={actionsDisabled} onClick={() => router.push('/menu')}>
        <Icon name="menu" />Menu
      </button>
    </div>
    {props.error && <div role="alert">{props.error}
      {props.needsRetry && <button onClick={props.refreshTracker}>Retry</button>}
    </div>}
    <div className="history">
      <button className="glass" disabled={actionsDisabled || !props.canUndo}
        onClick={() => void props.undoTracker()}><Icon name="undo" />Undo</button>
      <button className="glass" disabled={actionsDisabled || !props.canEdit} onClick={edit}>Edit last</button>
      <button className="glass" disabled={actionsDisabled || !props.canRedo}
        onClick={() => void props.redoTracker()}><Icon name="redo" />Redo</button>
    </div>
    <button className={'tray-key ' + status} disabled={actionsDisabled}
      onClick={() => void props.toggleTracker()}>
      <span className="key-face">
        <Image source={trays[status]} resizeMode="contain" style={{ width: '94%', flex: 1, maxHeight: 195 }} />
        <strong>{subject} ARE {status}</strong>
        <b>{!inside && treatment ? formatDuration(treatment.currentOutSeconds) : ''}</b>
        <span>Tap when {inside ? 'removed' : 'inserted'}</span>
      </span>
    </button>
    {treatment && <div className="metrics">
      {(['IN', 'OUT'] as const).map(highlight => (
        <button key={highlight} disabled={actionsDisabled}
          onClick={() => router.push({ pathname: '/intervals', params: { highlight } })}>
          <small>{highlight} TODAY</small>
          <b>{formatDuration(highlight === 'IN' ? treatment.inTodaySeconds : treatment.outTodaySeconds)}</b>
        </button>
      ))}
    </div>}
    <div className="foot">
      {retainer ? <b>{retainer.reminder}</b> :
        <button className="glass" disabled={actionsDisabled} onClick={() => router.push('/change-tray')}>
          Change tray
        </button>}
      <button className="glass" onClick={() => router.push('/help')}><Icon name="help" />Help</button>
    </div>
  </div>;
}

export function TrackerUnavailable({ loading, error, retry }: {
  loading: boolean; error: string | null; retry: () => Promise<void>;
}) {
  return <div className="form-page">{loading ? 'Loading tracker…' :
    <><p>{error ?? 'Tracker unavailable'}</p><button onClick={retry}>Retry</button></>}</div>;
}
