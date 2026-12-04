"""Request/response models for predictions (the CRUD collection)."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

TITLE_MAX = 80
NOTES_MAX = 1000


class PredictForm(BaseModel):
    """Form fields sent with an uploaded photo (multipart/form-data)."""

    model_key: str | None = Field(default=None, max_length=80,
                                  description="Model to use; empty = the active model")
    title: str | None = Field(default=None, max_length=TITLE_MAX)


class SamplePredictRequest(BaseModel):
    """Predict on one of the gallery photos (JSON body)."""

    sample_id: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_-]+$")
    model_key: str | None = Field(default=None, max_length=80)


class Hazard(BaseModel):
    drivability: float = Field(ge=0, le=100)
    hazard_level: Literal["low", "moderate", "high"]
    sand_pct: float
    big_rock_pct: float


class Quality(BaseModel):
    in_distribution: bool
    warnings: list[str]
    z_scores: dict[str, float]
    stats: dict[str, float]


class GroundTruthScores(BaseModel):
    label_set: str
    pixel_accuracy: float | None
    miou: float | None
    labelled_pct: float
    per_class_iou: dict[str, float | None]


class ModelOutput(BaseModel):
    """What one model predicted for one photo."""

    model_key: str
    model_name: str
    model_version: str
    class_percentages: dict[str, float]          # share of the image per class, sums to 100
    confidence: float = Field(ge=0, le=1)        # mean of each pixel's highest probability
    low_confidence_pct: float                     # % of pixels with confidence < 0.6
    class_confidence: dict[str, float | None]
    hazard: Hazard
    near_field_hazard: Hazard                     # bottom third of the photo
    latency_ms: float
    ground_truth: GroundTruthScores | None = None
    images: dict[str, str] = {}                   # data URLs: mask, heatmap


class InputInfo(BaseModel):
    filename: str
    content_type: str
    bytes: int
    width: int
    height: int


class PredictionSummary(BaseModel):
    """One row of the history list."""

    id: str
    kind: Literal["single", "compare"]
    source: Literal["upload", "sample"]
    sample_id: str | None = None
    title: str
    notes: str = ""
    model_key: str
    model_name: str
    class_percentages: dict[str, float]
    confidence: float
    hazard: Hazard
    thumbnail: str | None = None
    created_at: datetime
    updated_at: datetime
    username: str | None = None


class PredictionDetail(PredictionSummary):
    """A full prediction (returned by POST /predict and GET /predictions/{id})."""

    input: InputInfo
    quality: Quality
    output: ModelOutput                           # the main model's result
    comparison: list[ModelOutput] = []            # filled for kind == "compare"
    images: dict[str, str] = {}                   # input (+ ground_truth) as data URLs


class PredictionList(BaseModel):
    items: list[PredictionSummary]
    total: int
    skip: int
    limit: int


class PredictionUpdate(BaseModel):
    """PUT /predictions/{id}: replace the editable fields (title and notes)."""

    title: str = Field(min_length=1, max_length=TITLE_MAX)
    notes: str = Field(default="", max_length=NOTES_MAX)

    @field_validator("title", "notes", mode="before")
    @classmethod
    def strip(cls, v):
        return v.strip() if isinstance(v, str) else v

    @field_validator("title")
    @classmethod
    def not_blank(cls, v: str) -> str:
        if not v:
            raise ValueError("Title can't be empty")
        return v
