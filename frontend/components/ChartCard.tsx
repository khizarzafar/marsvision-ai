import NeuCard from "./NeuCard";
import { EmptyState, ErrorState, Loader } from "./StateViews";

interface Props {
  title: string;
  subtitle?: string;
  loading?: boolean;
  error?: string | null;
  empty?: boolean;
  onRetry?: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

/** A card for one chart that already handles the loading, error and empty cases. */
export default function ChartCard({ title, subtitle, loading, error, empty, onRetry, actions, children }: Props) {
  return (
    <NeuCard title={title} subtitle={subtitle} actions={actions} aria-busy={loading}>
      {loading ? <Loader compact label="Loading chart…" />
        : error ? <ErrorState message={error} onRetry={onRetry} />
        : empty ? <EmptyState title="No data yet" text="Run the evaluation from the admin page." />
        : children}
    </NeuCard>
  );
}
