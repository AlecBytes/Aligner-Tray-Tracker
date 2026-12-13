import { useRouter } from 'expo-router';
import { STATISTICS_GRAPHS } from '@/features/statistics/statistics-graph-config';
import { Icon } from '../../../ui';

export default function Graphs() {
  const router = useRouter();
  return <div className="form-page">
    <div className="group">
      {STATISTICS_GRAPHS.map(graph =>
        <button className="row graph-link" key={graph.kind} onClick={() => router.push({
          pathname: '/statistics/graphs/[graph]', params: { graph: graph.kind },
        })}>
          <span><b>{graph.title}</b><small>{graph.description}</small></span>
          <Icon name="next" />
        </button>)}
    </div>
  </div>;
}
