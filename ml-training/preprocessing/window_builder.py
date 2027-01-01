"""Sliding-window builder with recording SHA-256 deduplication and metadata preservation."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Set, Tuple

from .canonical_schema import CanonicalLandmark, CORE_LANDMARK_INDICES, extract_sequence_64d


@dataclass
class RecordingSample:
    recording_id: str
    dataset_id: str
    participant_id: str
    exercise_label: str
    frames: List[List[CanonicalLandmark]]
    phase_labels: Optional[List[str]] = None
    rep_boundaries: List[int] = field(default_factory=list)


@dataclass
class TrainingWindow:
    window_id: str
    dataset_id: str
    participant_id: str
    recording_id: str
    exercise_label: str
    phase_label: str
    rep_boundary: float
    features: List[List[float]]


def compute_recording_sha256(frames: Sequence[Sequence[CanonicalLandmark]]) -> str:
    h = hashlib.sha256()
    for frame in frames:
        rounded = [
            (round(lm.x, 4), round(lm.y, 4), round(lm.z, 4), round(lm.visibility, 2))
            for lm in frame
        ]
        h.update(json.dumps(rounded, separators=(",", ":")).encode("utf-8"))
    return h.hexdigest()


def _mean_core_visibility(frame: Sequence[CanonicalLandmark]) -> float:
    vals = [frame[i].visibility for i in CORE_LANDMARK_INDICES if i < len(frame)]
    return sum(vals) / max(1, len(vals))


def build_windows(
    recordings: Iterable[RecordingSample],
    window_frames: int = 30,
    stride: int = 5,
    min_visibility: float = 0.45,
) -> Tuple[List[TrainingWindow], Dict[str, int]]:
    seen_hashes: Set[str] = set()
    windows: List[TrainingWindow] = []
    stats = {
        "recordings_total": 0,
        "recordings_deduped": 0,
        "windows_emitted": 0,
        "windows_skipped_low_vis": 0,
    }

    for rec in recordings:
        stats["recordings_total"] += 1
        if len(rec.frames) < window_frames:
            continue

        rec_hash = compute_recording_sha256(rec.frames)
        if rec_hash in seen_hashes:
            stats["recordings_deduped"] += 1
            continue
        seen_hashes.add(rec_hash)

        rep_set = set(rec.rep_boundaries)
        for start in range(0, len(rec.frames) - window_frames + 1, stride):
            end = start + window_frames
            slice_frames = rec.frames[start:end]
            mean_vis = sum(_mean_core_visibility(f) for f in slice_frames) / window_frames
            if mean_vis < min_visibility:
                stats["windows_skipped_low_vis"] += 1
                continue

            feats = extract_sequence_64d(slice_frames)
            phase = (
                rec.phase_labels[end - 1]
                if rec.phase_labels and len(rec.phase_labels) > end - 1
                else "ready"
            )
            has_rep_end = 1.0 if any(f in rep_set for f in range(max(start, end - stride), end)) else 0.0
            windows.append(
                TrainingWindow(
                    window_id=f"{rec.recording_id}_w{start}",
                    dataset_id=rec.dataset_id,
                    participant_id=rec.participant_id,
                    recording_id=rec.recording_id,
                    exercise_label=rec.exercise_label,
                    phase_label=phase,
                    rep_boundary=has_rep_end,
                    features=feats,
                )
            )
            stats["windows_emitted"] += 1

    return windows, stats
