export function Metric({ label, value }: { label: string; value: string }) {
  return <div className="row metric"><span>{label}</span><b>{value}</b></div>;
}

export function Goal({ met }: { met: boolean }) {
  return <span className={met ? 'met' : 'short'}>{met ? '✓ Goal met' : '○ Goal not met'}</span>;
}
