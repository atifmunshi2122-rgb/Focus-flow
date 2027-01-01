"""Canonical 33-landmark MediaPipe schema & 64D feature extractor for FocusFlow."""

from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass
from typing import Iterable, List, Optional, Sequence, Tuple

FEATURE_SCHEMA_VERSION = "ff_pose_64d_v1"
INPUT_FEATURE_DIM = 64

# 12 core body joints in MediaPipe Pose 33-landmark order
CORE_LANDMARK_INDICES: Tuple[int, ...] = (11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28)

LEFT_SHOULDER = 11
RIGHT_SHOULDER = 12
LEFT_ELBOW = 13
RIGHT_ELBOW = 14
LEFT_WRIST = 15
RIGHT_WRIST = 16
LEFT_HIP = 23
RIGHT_HIP = 24
LEFT_KNEE = 25
RIGHT_KNEE = 26
LEFT_ANKLE = 27
RIGHT_ANKLE = 28

# Mirror pairs for left/right anatomical augmentation
MIRROR_SWAP_PAIRS: Tuple[Tuple[int, int], ...] = (
    (11, 12),
    (13, 14),
    (15, 16),
    (23, 24),
    (25, 26),
    (27, 28),
)


@dataclass(frozen=True)
class CanonicalLandmark:
    x: float
    y: float
    z: float = 0.0
    visibility: float = 1.0


def feature_schema_hash() -> str:
    payload = f"{FEATURE_SCHEMA_VERSION}:{INPUT_FEATURE_DIM}:{CORE_LANDMARK_INDICES}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


def _dist3(a: CanonicalLandmark, b: CanonicalLandmark) -> float:
    return math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2)


def _angle_deg(a: CanonicalLandmark, b: CanonicalLandmark, c: CanonicalLandmark) -> float:
    v1 = (a.x - b.x, a.y - b.y, a.z - b.z)
    v2 = (c.x - b.x, c.y - b.y, c.z - b.z)
    n1 = math.sqrt(sum(v * v for v in v1))
    n2 = math.sqrt(sum(v * v for v in v2))
    if n1 < 1e-6 or n2 < 1e-6:
        return 180.0
    dot = sum(p * q for p, q in zip(v1, v2))
    cos_val = max(-1.0, min(1.0, dot / (n1 * n2)))
    return math.degrees(math.acos(cos_val))


def _midpoint(a: CanonicalLandmark, b: CanonicalLandmark) -> CanonicalLandmark:
    return CanonicalLandmark(
        x=(a.x + b.x) * 0.5,
        y=(a.y + b.y) * 0.5,
        z=(a.z + b.z) * 0.5,
        visibility=min(a.visibility, b.visibility),
    )


def normalize_33_landmarks(landmarks: Sequence[CanonicalLandmark]) -> List[CanonicalLandmark]:
    """Center at hip midpoint and scale by torso length (matching TS normalizePoseSequenceFrame)."""
    if len(landmarks) < 29:
        raise ValueError(f"Expected >= 29 landmarks, got {len(landmarks)}")
    hip_mid = _midpoint(landmarks[LEFT_HIP], landmarks[RIGHT_HIP])
    sh_mid = _midpoint(landmarks[LEFT_SHOULDER], landmarks[RIGHT_SHOULDER])
    scale = max(0.08, _dist3(hip_mid, sh_mid))

    out: List[CanonicalLandmark] = []
    for lm in landmarks:
        if lm.visibility <= 0.0:
            out.append(CanonicalLandmark(0.0, 0.0, 0.0, 0.0))
        else:
            out.append(
                CanonicalLandmark(
                    x=(lm.x - hip_mid.x) / scale,
                    y=(lm.y - hip_mid.y) / scale,
                    z=(lm.z - hip_mid.z) / scale,
                    visibility=max(0.0, min(1.0, lm.visibility)),
                )
            )
    return out


def extract_frame_features_64d(
    landmarks: Sequence[CanonicalLandmark],
    prev_norm: Optional[Sequence[CanonicalLandmark]] = None,
    temporal_pos: float = 0.0,
) -> Tuple[List[float], List[CanonicalLandmark]]:
    """Extract 64D feature vector from 33 canonical landmarks."""
    norm = normalize_33_landmarks(landmarks)
    feats: List[float] = []

    # 1. 36D normalized 3D coordinates of 12 core landmarks
    for idx in CORE_LANDMARK_INDICES:
        lm = norm[idx]
        feats.extend((lm.x, lm.y, lm.z))

    # 2. 12D visibility confidence of 12 core landmarks
    for idx in CORE_LANDMARK_INDICES:
        feats.append(norm[idx].visibility)

    # 3. 8D normalized joint angles [0..1]
    angles = (
        _angle_deg(norm[LEFT_HIP], norm[LEFT_KNEE], norm[LEFT_ANKLE]) / 180.0,
        _angle_deg(norm[RIGHT_HIP], norm[RIGHT_KNEE], norm[RIGHT_ANKLE]) / 180.0,
        _angle_deg(norm[LEFT_SHOULDER], norm[LEFT_ELBOW], norm[LEFT_WRIST]) / 180.0,
        _angle_deg(norm[RIGHT_SHOULDER], norm[RIGHT_ELBOW], norm[RIGHT_WRIST]) / 180.0,
        _angle_deg(norm[LEFT_SHOULDER], norm[LEFT_HIP], norm[LEFT_KNEE]) / 180.0,
        _angle_deg(norm[RIGHT_SHOULDER], norm[RIGHT_HIP], norm[RIGHT_KNEE]) / 180.0,
        _angle_deg(norm[LEFT_ELBOW], norm[LEFT_SHOULDER], norm[LEFT_HIP]) / 180.0,
        _angle_deg(norm[RIGHT_ELBOW], norm[RIGHT_SHOULDER], norm[RIGHT_HIP]) / 180.0,
    )
    feats.extend(angles)

    # 4. 4D body geometry & orientation
    hip_mid = _midpoint(norm[LEFT_HIP], norm[RIGHT_HIP])
    sh_mid = _midpoint(norm[LEFT_SHOULDER], norm[RIGHT_SHOULDER])
    dx = sh_mid.x - hip_mid.x
    dy = sh_mid.y - hip_mid.y
    torso_pitch = math.atan2(abs(dx), max(1e-4, abs(dy))) / (math.pi * 0.5)
    leg_spread = min(2.0, _dist3(norm[LEFT_ANKLE], norm[RIGHT_ANKLE])) / 2.0
    wrist_above_sh = 1.0 if min(norm[LEFT_WRIST].y, norm[RIGHT_WRIST].y) < sh_mid.y else 0.0
    body_line = _angle_deg(sh_mid, hip_mid, _midpoint(norm[LEFT_ANKLE], norm[RIGHT_ANKLE])) / 180.0
    feats.extend((torso_pitch, leg_spread, wrist_above_sh, body_line))

    # 5. 4D temporal velocity & position
    if prev_norm is not None:
        vel_sum = sum(_dist3(norm[idx], prev_norm[idx]) for idx in CORE_LANDMARK_INDICES)
        mean_vel = min(2.0, vel_sum / len(CORE_LANDMARK_INDICES)) / 2.0
        prev_knee = _angle_deg(prev_norm[LEFT_HIP], prev_norm[LEFT_KNEE], prev_norm[LEFT_ANKLE]) / 180.0
        knee_delta = angles[0] - prev_knee
        prev_elbow = _angle_deg(prev_norm[LEFT_SHOULDER], prev_norm[LEFT_ELBOW], prev_norm[LEFT_WRIST]) / 180.0
        elbow_delta = angles[2] - prev_elbow
    else:
        mean_vel = 0.0
        knee_delta = 0.0
        elbow_delta = 0.0

    feats.extend((mean_vel, knee_delta, elbow_delta, max(0.0, min(1.0, temporal_pos))))
    assert len(feats) == INPUT_FEATURE_DIM, f"Expected {INPUT_FEATURE_DIM} features, got {len(feats)}"
    return feats, norm


def extract_sequence_64d(frames: Sequence[Sequence[CanonicalLandmark]]) -> List[List[float]]:
    n = max(1, len(frames) - 1)
    prev_norm: Optional[List[CanonicalLandmark]] = None
    seq: List[List[float]] = []
    for i, frame in enumerate(frames):
        vec, prev_norm = extract_frame_features_64d(frame, prev_norm, temporal_pos=i / n)
        seq.append(vec)
    return seq
