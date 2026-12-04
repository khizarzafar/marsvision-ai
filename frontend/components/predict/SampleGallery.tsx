"use client";

import { useApi } from "@/hooks/useApi";
import type { Sample } from "@/lib/types";
import { EmptyState, ErrorState, Loader } from "../StateViews";
import styles from "./predict.module.css";

/** Expert-labelled test photos to try without uploading anything (keyed list of buttons). */
export default function SampleGallery({ selected, onSelect, disabled = false }: {
  selected: string | null;
  onSelect: (sample: Sample) => void;
  disabled?: boolean;
}) {
  const { data, error, loading, reload } = useApi<Sample[]>("/public/samples");

  if (loading) return <Loader compact label="Loading the sample photos…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data?.length) return <EmptyState title="No sample photos yet" text="Upload your own photo instead." />;

  return (
    <div className={styles.gallery} role="group" aria-label="Sample photos">
      {data.map((s) => (
        <button key={s.id} type="button" className={styles.sample} aria-pressed={selected === s.id}
          disabled={disabled} onClick={() => onSelect(s)} title={s.description}>
          {/* eslint-disable-next-line @next/next/no-img-element -- small thumbnail served by our API */}
          <img src={`/api/public/samples/${s.id}/image?size=160`} alt="" loading="lazy" />
          <span>{s.title}</span>
        </button>
      ))}
    </div>
  );
}
