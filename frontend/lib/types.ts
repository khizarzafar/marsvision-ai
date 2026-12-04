// Shapes of the JSON the FastAPI backend returns (mirrors backend/app/schemas/*.py).

export type Role = "user" | "admin";

export interface User {
  id: string;
  email: string;
  username: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
  prediction_count?: number | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  user: User;
}

export type ClassName = "soil" | "bedrock" | "sand" | "big_rock";
export type HazardLevel = "low" | "moderate" | "high";

export interface Hazard {
  drivability: number;
  hazard_level: HazardLevel;
  sand_pct: number;
  big_rock_pct: number;
}

export interface GroundTruthScores {
  label_set: string;
  pixel_accuracy: number | null;
  miou: number | null;
  labelled_pct: number;
  per_class_iou: Record<ClassName, number | null>;
}

export interface ModelOutput {
  model_key: string;
  model_name: string;
  model_version: string;
  class_percentages: Record<ClassName, number>;
  confidence: number;
  low_confidence_pct: number;
  class_confidence: Record<ClassName, number | null>;
  hazard: Hazard;
  near_field_hazard: Hazard;
  latency_ms: number;
  ground_truth?: GroundTruthScores | null;
  images: { mask?: string; heatmap?: string };
}

export interface Quality {
  in_distribution: boolean;
  warnings: string[];
  z_scores: Record<string, number>;
  stats: Record<string, number>;
}

export interface PredictionSummary {
  id: string;
  kind: "single" | "compare";
  source: "upload" | "sample";
  sample_id: string | null;
  title: string;
  notes: string;
  model_key: string;
  model_name: string;
  class_percentages: Record<ClassName, number>;
  confidence: number;
  hazard: Hazard;
  thumbnail: string | null;
  created_at: string;
  updated_at: string;
  username?: string | null;
}

export interface PredictionDetail extends PredictionSummary {
  input: { filename: string; content_type: string; bytes: number; width: number; height: number };
  quality: Quality;
  output: ModelOutput;
  comparison: ModelOutput[];
  images: { input?: string; ground_truth?: string };
}

export interface Page<T> {
  items: T[];
  total: number;
  skip: number;
  limit: number;
}

export interface ModelInfo {
  key: string;
  display_name: string;
  architecture: string;
  loss: string;
  family: string;
  version: string;
  params_millions: number;
  val_miou: number | null;
  epoch: number | null;
  source: "dl_project" | "finetuned";
  is_final: boolean;
  parent: string | null;
  loaded_at: string;
}

export interface ModelList {
  active: string;
  preprocess_loaded: boolean;
  models: ModelInfo[];
}

export interface Sample {
  id: string;
  title: string;
  description: string;
  sol: number;
  tags: string[];
  has_ground_truth: boolean;
}

export interface PerClassMetrics {
  class: ClassName;
  label: string;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  iou: number | null;
  support: number;
  auc: number | null;
}

export interface RocCurve {
  fpr: number[];
  tpr: number[];
  auc: number | null;
}

export type MetricSplit = "test_min3" | "test_min2" | "test_min1" | "test_min3_uncleaned" | "train";

export interface MetricsDoc {
  id: string;
  model_key: string;
  model_name: string;
  model_version: string;
  dataset_version: string;
  split: MetricSplit;
  label_set: string;
  created_at: string;
  pixel_accuracy: number;
  miou: number;
  macro: { precision: number; recall: number; f1: number };
  weighted: { precision: number; recall: number; f1: number };
  per_class: PerClassMetrics[];
  confusion_matrix: number[][];
  n_pixels: number;
  n_images: number;
  roc: Record<ClassName, RocCurve>;
  eval_seconds: number;
  seconds_per_image: number;
  per_image_miou: (number | null)[];
  per_image_miou_median: number | null;
}

export interface LeaderboardRow {
  model_key: string;
  model_name: string;
  model_version: string;
  miou: number;
  pixel_accuracy: number;
  macro_f1: number;
  macro_precision: number;
  macro_recall: number;
  big_rock_iou: number | null;
  train_miou: number | null;
  seconds_per_image: number | null;
  n_images: number;
  evaluated_at: string;
}

export interface JobState {
  id?: string;
  kind?: string;
  status: "queued" | "running" | "done" | "failed";
  progress: number | null;
  message: string | null;
  error?: string | null;
  result?: unknown;
  events?: { t: number; progress: number; message: string }[];
  created_by?: string;
  created_at?: string;
  finished_at?: string | null;
  params?: Record<string, unknown>;
}

export interface LogEntry {
  id: string;
  ts: string;
  type: "request" | "event";
  level: "info" | "warning" | "error";
  method?: string;
  path?: string;
  status?: number;
  duration_ms?: number;
  event?: string;
  user_id?: string | null;
  username?: string | null;
  details?: Record<string, unknown>;
}

/** One row of GET /metrics/summary (headline numbers, no matrices or curves). */
export interface MetricsSummaryRow {
  model_key: string;
  model_name: string;
  model_version: string;
  split: MetricSplit;
  miou: number;
  pixel_accuracy: number;
  macro: { precision: number; recall: number; f1: number };
  n_images: number;
  seconds_per_image: number;
  created_at: string;
  per_class: { class: ClassName; iou: number | null; f1: number | null; auc: number | null }[];
}

export interface Leaderboard {
  split: string;
  rows: LeaderboardRow[];
}

/** GET /public/pipeline-summary: the newest summary of each stage (null = never run). */
export interface PipelineSummary {
  gather: (StageBase & {
    selected: number; files: number; download_failures: number; valid_records: number;
    rejected_records: number; valid_train: number; valid_test: number;
    rejected_examples: { stem: string; split: string; reason: string }[];
  }) | null;
  clean: (StageBase & {
    before: CleanRow; after: CleanRow; removed_total: number; removed_by_reason: Record<string, number>;
    sol_groups_imputed: number; iqr_bounds: Record<string, [number, number]>;
    zscore_over_3_counts: Record<string, number>; stat_means_after: Record<string, number>;
  }) | null;
  features: (StageBase & {
    transformations: string[]; train_images: number; test_images: number;
    scaler_mean: Record<string, number>; scaler_std: Record<string, number>; artifact: string;
  }) | null;
  evaluate: (StageBase & {
    test_images_cleaned: number; test_images_all: number; train_images: number;
    models: Record<string, { miou_test_min3: number; pixel_accuracy_test_min3: number; macro_f1_test_min3: number;
      miou_test_min3_uncleaned: number; miou_train: number | null; version: string }>;
  }) | null;
}
interface StageBase { stage: string; dataset_version: string; created_at: string }
interface CleanRow { rows: number; train: number; test: number; nulls: Record<string, number> }
