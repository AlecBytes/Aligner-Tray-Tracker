import { useState } from 'react';
import { formatShareProgress } from '@/features/share-progress/share-progress-formatters';
import { createShareProgressSnapshot, SHARE_PROGRESS_LEVELS, type ShareProgressLevel } from '@/features/share-progress/share-progress-model';
import { getStatisticsSnapshot } from '@/features/statistics/statistics-repository';
import { useSample } from '../ui';

async function read(db: Parameters<typeof getStatisticsSnapshot>[0]) {
  return createShareProgressSnapshot(await getStatisticsSnapshot(db), Date.now());
}

export default function ShareProgress() {
  const { value, error } = useSample(read);
  const [level, setLevel] = useState<ShareProgressLevel>('summary');
  const [feedback, setFeedback] = useState('');
  const text = value && formatShareProgress(value, level);
  return <div className="form-page">
    <div className="segments">{SHARE_PROGRESS_LEVELS.map(option =>
      <button key={option} aria-pressed={option === level}
        onClick={() => { setLevel(option); setFeedback(''); }}>{option}</button>)}</div>
    <h2>Preview</h2>
    <div className="group"><p style={{ whiteSpace: 'pre-wrap' }}>{error || text || 'Loading…'}</p></div>
    <button className="primary" disabled={!text} onClick={async () => {
      try { await navigator.clipboard.writeText(text!); setFeedback('Copied'); }
      catch { setFeedback('Select the preview text to copy it manually.'); }
    }}>Copy progress</button>
    <small role="status">{feedback}</small>
  </div>;
}
