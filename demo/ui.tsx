import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

const paths = {
  bell: 'M9 5a3 3 0 0 1 6 0q4 1 4 9l2 3v1H3v-1l2-3q0-8 4-9M9 20q3 4 6 0',
  menu: 'M3 6h18M3 12h18M3 18h18',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3M12 17v.2',
  undo: 'M9 4 3 10l6 6M3 10h12a5 5 0 0 1 0 10h-3',
  redo: 'm15 4 6 6-6 6m6-6H9a5 5 0 0 0 0 10h3',
  clock: 'M3 11a9 9 0 1 1 2 7M1 9l2 3 3-3m6-2v6l3 2',
  share: 'M8 9H4v13h16V9h-4M12 15V2m-4 4 4-4 4 4',
  chart: 'M2 10h5v10H2zM10 7h5v13h-5zM18 3h4v17h-4z',
  person: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 6 0 3 3 0 1 1-6 0M5 19q7-10 14 0',
  palette: 'M12 2a10 10 0 0 0 0 20q4 0 2-4t3-4q6 0 5-5-2-7-10-7ZM6 11h1m1-4h1m4-1h1m3 3h1M7 15h1',
  moon: 'M10 2A10 10 0 1 0 22 15 10 10 0 0 1 10 2Z',
  plan: 'M8 5H5v17h14V5h-3M9 3h6v4H9zM8 11h1m2 0h5m-8 4h1m2 0h5m-8 4h1m2 0h5',
  trash: 'M3 6h18M9 6V3h6v3M6 7l1 15h10l1-15m-8 3v8m4-8v8',
  back: 'm15 4-8 8 8 8',
  next: 'm9 4 8 8-8 8',
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function Row({ icon, title, href }: { icon: keyof typeof paths; title: string; href: Href }) {
  const router = useRouter();
  return <button type="button" className="row" onClick={() => router.push(href)}>
    <Icon name={icon} /><span>{title}</span><Icon name="next" />
  </button>;
}

export function timeInput(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
}

// Load a fresh copy each time a settings route is mounted.
export function useSample<T>(read: (db: SQLiteDatabase) => Promise<T>) {
  const db = useSQLiteContext();
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    read(db).then(result => { if (active) setValue(result); })
      .catch(() => { if (active) setError('Could not load sample data. Please try again.'); });
    return () => { active = false; };
  }, [db, read]);
  return { db, value, setValue, error, setError };
}
