"""License-gated dataset ingestion adapters mapping external skeletons to 33-landmark schema."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Mapping, Sequence

from preprocessing.canonical_schema import CanonicalLandmark
from preprocessing.window_builder import RecordingSample

MANIFEST_PATH = Path(__file__).resolve().parent.parent / "manifests" / "datasets.json"

# Joint-index mappings from external skeletons into MediaPipe 33-landmark indices
MMFIT_TO_MEDIAPIPE: Dict[int, int] = {
    2: 12,   # right_shoulder
    3: 14,   # right_elbow
    4: 16,   # right_wrist
    5: 11,   # left_shoulder
    6: 13,   # left_elbow
    7: 15,   # left_wrist
    8: 24,   # right_hip
    9: 26,   # right_knee
    10: 28,  # right_ankle
    11: 23,  # left_hip
    12: 25,  # left_knee
    13: 27,  # left_ankle
}

KINECT_TO_MEDIAPIPE: Dict[int, int] = {
    4: 11,   # shoulder_left
    5: 13,   # elbow_left
    6: 15,   # wrist_left
    8: 12,   # shoulder_right
    9: 14,   # elbow_right
    10: 16,  # wrist_right
    12: 23,  # hip_left
    13: 25,  # knee_left
    14: 27,  # ankle_left
    16: 24,  # hip_right
    17: 26,  # knee_right
    18: 28,  # ankle_right
}

EXERCISE_LABEL_MAP: Dict[str, str] = {
    "squat": "squat",
    "squats": "squat",
    "deep_squat": "squat",
    "pushup": "pushup",
    "pushups": "pushup",
    "push_up": "pushup",
    "situp": "situp",
    "situps": "situp",
    "sit_up": "situp",
    "plank": "plank",
    "lunge": "lunge",
    "lunges": "lunge",
    "inline_lunge": "lunge",
    "side_lunge": "lunge",
    "jumping_jack": "jumping_jack",
    "jumping_jacks": "jumping_jack",
    "bicep_curl": "bicep_curl",
    "bicep_curls": "bicep_curl",
    "shoulder_press": "shoulder_press",
    "dumbbell_shoulder_press": "shoulder_press",
    "transition": "transition_movement",
    "idle": "rest_idle",
    "rest": "rest_idle",
}


class DatasetLicenseError(PermissionError):
    """Raised when attempting to ingest a non-commercial or unapproved dataset."""


def assert_dataset_license_approved(
    dataset_id: str, manifest_path: Path = MANIFEST_PATH
) -> Mapping[str, object]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    datasets = manifest.get("datasets", {})
    if dataset_id not in datasets:
        raise DatasetLicenseError(f"Unknown dataset '{dataset_id}' is not in manifests/datasets.json.")
    meta = datasets[dataset_id]
    if not meta.get("approvedForCommercialTraining", False):
        reason = meta.get("blockedReason") or f"License {meta.get('license')} is not commercial-safe."
        raise DatasetLicenseError(f"Dataset '{dataset_id}' is blocked: {reason}")
    return meta


def map_joints_to_canonical_33(
    joints: Sequence[Sequence[float]],
    joint_map: Mapping[int, int],
) -> List[CanonicalLandmark]:
    """Map an arbitrary skeleton joint array into 33 MediaPipe-compatible landmarks."""
    canonical = [CanonicalLandmark(0.0, 0.0, 0.0, 0.0) for _ in range(33)]
    for src_idx, mp_idx in joint_map.items():
        if src_idx < len(joints):
            pt = joints[src_idx]
            x = float(pt[0]) if len(pt) > 0 else 0.0
            y = float(pt[1]) if len(pt) > 1 else 0.0
            z = float(pt[2]) if len(pt) > 2 else 0.0
            vis = float(pt[3]) if len(pt) > 3 else 1.0
            canonical[mp_idx] = CanonicalLandmark(x=x, y=y, z=z, visibility=vis)
    return canonical


def canonicalize_label(raw_label: str) -> str:
    norm = raw_label.strip().lower().replace("-", "_").replace(" ", "_")
    return EXERCISE_LABEL_MAP.get(norm, "unknown_exercise")


def ingest_skeleton_jsonl(dataset_id: str, jsonl_path: Path) -> List[RecordingSample]:
    """Ingest pre-extracted JSONL recordings after enforcing the dataset license gate."""
    assert_dataset_license_approved(dataset_id)
    joint_map = (
        MMFIT_TO_MEDIAPIPE
        if dataset_id == "mmfit"
        else KINECT_TO_MEDIAPIPE
        if dataset_id in ("uiprmd", "mex")
        else {i: i for i in range(33)}
    )

    samples: List[RecordingSample] = []
    with jsonl_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            raw_frames = row["frames"]
            is_canonical_33 = bool(raw_frames and len(raw_frames[0]) == 33)
            active_map = {i: i for i in range(33)} if is_canonical_33 else joint_map
            frames = [map_joints_to_canonical_33(f, active_map) for f in raw_frames]
            samples.append(
                RecordingSample(
                    recording_id=str(row["recording_id"]),
                    dataset_id=dataset_id,
                    participant_id=str(row["participant_id"]),
                    exercise_label=canonicalize_label(str(row["exercise_label"])),
                    frames=frames,
                    phase_labels=row.get("phase_labels"),
                    rep_boundaries=[int(x) for x in row.get("rep_boundaries", [])],
                )
            )
    return samples
