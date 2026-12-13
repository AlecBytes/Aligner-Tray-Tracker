import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { createTrackerReadModel } from '@/features/tracker/tracker-calculations';
import { getTrackerSnapshot } from '@/features/tracker/tracker-repository';
import { changeTray } from '@/features/tray-change/tray-change-repository';
import { getNextTrayNumber, getPreviousTrayNumber, validateTrayNumber } from '@/features/tray-change/change-tray-validation';
import { Icon, useSample } from '../ui';

async function read(db: Parameters<typeof getTrackerSnapshot>[0]) {
  const now = Date.now();
  const snapshot = await getTrackerSnapshot(db, now);
  if (!snapshot) throw new Error('No active treatment');
  return { ...createTrackerReadModel(snapshot, now), period: snapshot.trayPeriodId };
}

export default function ChangeTray() {
  const router = useRouter();
  const { db, value, error, setError } = useSample(read);
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  if (!value) return <p>{error || 'Loading…'}</p>;
  const { currentTrayNumber: current, totalTrays: total, currentStatus, period } = value;
  const previous = getPreviousTrayNumber(current);
  const next = getNextTrayNumber(current, total);

  function request(number: number | null) {
    if (number === null || busy) return;
    setError('');
    setPending(number);
    dialog.current?.showModal();
  }

  async function confirm() {
    if (pending === null || busy) return;
    setBusy(true);
    try {
      await changeTray(db, { currentTrayPeriodId: period, trayNumber: pending });
      dialog.current?.close();
      router.dismissTo('/tracker');
    } catch {
      dialog.current?.close();
      setError('Could not change trays. Return to the tracker and try again.');
      setBusy(false);
    }
  }

  return <div className="form-page change">
    <div>Current tray: <b>{current} / {total}</b></div>
    <div className="pair">
      <button className="glass" disabled={!previous || busy} onClick={() => request(previous)}>
        <Icon name="back" />Previous
      </button>
      <button className="glass" disabled={!next || busy} onClick={() => request(next)}>
        Next<Icon name="next" />
      </button>
    </div>
    <form onSubmit={event => {
      event.preventDefault();
      const result = validateTrayNumber(String(new FormData(event.currentTarget).get('tray')), total, current);
      if (result.success) request(result.data);
      else setError(result.error);
    }}>
      <label htmlFor="tray">Enter tray number</label>
      <div className="pair">
        <input id="tray" name="tray" inputMode="numeric" placeholder={`1–${total}`}
          onChange={() => setError('')} disabled={busy} />
        <button className="primary" disabled={busy}>Select</button>
      </div>
    </form>
    {error && <div role="alert">{error}</div>}
    <button className="glass" disabled={busy} onClick={() => router.dismissTo('/tracker')}>Back to tracker</button>
    <dialog ref={dialog} aria-labelledby="confirm" onCancel={e => { if (busy) e.preventDefault(); }}>
      <strong id="confirm">Start tray {pending}?</strong>
      <p>{currentStatus === 'IN' ? `Changing trays will mark tray ${current} OUT and start tray ${pending} OUT.`
        : 'The new tray will remain OUT until you mark it IN.'}</p>
      <button className="primary" disabled={busy} onClick={confirm}>{busy ? 'Changing…' : 'Confirm change'}</button>
      <button className="glass" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
    </dialog>
  </div>;
}
