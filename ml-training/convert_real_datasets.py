"""Convert downloaded UI-PRMD (Kinect FK) and MM-Fit (.npy + labels) into canonical JSONL."""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np

from ingestion.dataset_adapters import assert_dataset_license_approved

# UI-PRMD 0-indexed 22-joint Kinect/Brekel skeleton -> MediaPipe 33-landmark indices
UIPRMD_KINECT_TO_MP: Dict[int, int] = {
    7: 11,   # Left upper arm (shoulder)
    8: 13,   # Left forearm (elbow)
    9: 15,   # Left hand (wrist)
    11: 12,  # Right upper arm (shoulder)
    12: 14,  # Right forearm (elbow)
    13: 16,  # Right hand (wrist)
    14: 23,  # Left upper leg (hip)
    15: 25,  # Left lower leg (knee)
    16: 27,  # Left foot (ankle)
    18: 24,  # Right upper leg (hip)
    19: 26,  # Right lower leg (knee)
    20: 28,  # Right foot (ankle)
}

UIPRMD_MOVEMENT_LABELS: Dict[str, str] = {
    "m01": "squat",               # Deep squat
    "m02": "unknown_exercise",    # Hurdle step
    "m03": "lunge",               # Inline lunge
    "m04": "lunge",               # Side lunge
    "m05": "unknown_exercise",    # Sit to stand
    "m06": "unknown_exercise",    # Standing active straight leg raise
    "m07": "unknown_exercise",    # Standing shoulder abduction
    "m08": "unknown_exercise",    # Standing shoulder extension
    "m09": "unknown_exercise",    # Standing shoulder internal-external rotation
    "m10": "unknown_exercise",    # Standing shoulder scaption
}

# MM-Fit pose_3d.npy (shape 3 x T x 18, col 0 = frame_id, cols 1..17 = 3D joints in mm):
# 2: right_shoulder, 3: right_elbow, 4: right_wrist,
# 5: left_shoulder, 6: left_elbow, 7: left_wrist,
# 12: left_hip, 13: left_knee, 14: left_ankle,
# 15: right_hip, 16: right_knee, 17: right_ankle
MMFIT_3D_TO_MP: Dict[int, int] = {
    2: 12,   # right_shoulder
    3: 14,   # right_elbow
    4: 16,   # right_wrist
    5: 11,   # left_shoulder
    6: 13,   # left_elbow
    7: 15,   # left_wrist
    12: 23,  # left_hip
    13: 25,  # left_knee
    14: 27,  # left_ankle
    15: 24,  # right_hip
    16: 26,  # right_knee
    17: 28,  # right_ankle
}


def _euler_zyx_matrix(deg_xyz: np.ndarray) -> np.ndarray:
    rx, ry, rz = np.radians(deg_xyz)
    cx, sx = math.cos(rx), math.sin(rx)
    cy, sy = math.cos(ry), math.sin(ry)
    cz, sz = math.cos(rz), math.sin(rz)
    rotx = np.array([[1.0, 0.0, 0.0], [0.0, cx, -sx], [0.0, sx, cx]])
    roty = np.array([[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]])
    rotz = np.array([[cz, -sz, 0.0], [sz, cz, 0.0], [0.0, 0.0, 1.0]])
    return rotz @ roty @ rotx


def _uiprmd_fk_frame(pos_22x3: np.ndarray, ang_22x3: np.ndarray) -> np.ndarray:
    """Reconstruct global 3D joint positions (in meters, +Y down) from UI-PRMD local offsets."""
    j = pos_22x3.copy()
    # Spine / chest / neck / head (0-indexed: 0..5)
    r1 = _euler_zyx_matrix(ang_22x3[0])
    j[1] = r1 @ j[1] + j[0]
    r2 = r1 @ _euler_zyx_matrix(ang_22x3[1])
    j[2] = r2 @ j[2] + j[1]
    r3 = r2 @ _euler_zyx_matrix(ang_22x3[2])
    j[3] = r3 @ j[3] + j[2]
    r4 = r3 @ _euler_zyx_matrix(ang_22x3[3])
    j[4] = r4 @ j[4] + j[3]
    r5 = r4 @ _euler_zyx_matrix(ang_22x3[4])
    j[5] = r5 @ j[5] + j[4]

    # Left arm (6..9)
    r6 = _euler_zyx_matrix(ang_22x3[2])
    j[6] = r6 @ j[6] + j[2]
    r7 = r6 @ _euler_zyx_matrix(ang_22x3[6])
    j[7] = r7 @ j[7] + j[6]
    r8 = r7 @ _euler_zyx_matrix(ang_22x3[7])
    j[8] = r8 @ j[8] + j[7]
    r9 = r8 @ _euler_zyx_matrix(ang_22x3[8])
    j[9] = r9 @ j[9] + j[8]

    # Right arm (10..13)
    r10 = _euler_zyx_matrix(ang_22x3[2])
    j[10] = r10 @ j[10] + j[2]
    r11 = r10 @ _euler_zyx_matrix(ang_22x3[10])
    j[11] = r11 @ j[11] + j[10]
    r12 = r11 @ _euler_zyx_matrix(ang_22x3[11])
    j[12] = r12 @ j[12] + j[11]
    r13 = r12 @ _euler_zyx_matrix(ang_22x3[12])
    j[13] = r13 @ j[13] + j[12]

    # Left leg (14..17)
    r14 = _euler_zyx_matrix(ang_22x3[0])
    j[14] = r14 @ j[14] + j[0]
    r15 = r14 @ _euler_zyx_matrix(ang_22x3[14])
    j[15] = r15 @ j[15] + j[14]
    r16 = r15 @ _euler_zyx_matrix(ang_22x3[15])
    j[16] = r16 @ j[16] + j[15]
    r17 = r16 @ _euler_zyx_matrix(ang_22x3[16])
    j[17] = r17 @ j[17] + j[16]

    # Right leg (18..21)
    r18 = _euler_zyx_matrix(ang_22x3[0])
    j[18] = r18 @ j[18] + j[0]
    r19 = r18 @ _euler_zyx_matrix(ang_22x3[18])
    j[19] = r19 @ j[19] + j[18]
    r20 = r19 @ _euler_zyx_matrix(ang_22x3[19])
    j[20] = r20 @ j[20] + j[19]
    r21 = r20 @ _euler_zyx_matrix(ang_22x3[20])
    j[21] = r21 @ j[21] + j[20]

    # Convert cm -> m and flip Y (+Y up -> +Y down to match MediaPipe)
    j = j * 0.01
    j[:, 1] = -j[:, 1]
    return j


def convert_uiprmd(raw_dir: Path, out_jsonl: Path) -> int:
    assert_dataset_license_approved("uiprmd")
    pos_dir = raw_dir / "Segmented Movements" / "Kinect" / "Positions"
    ang_dir = raw_dir / "Segmented Movements" / "Kinect" / "Angles"
    if not pos_dir.exists() or not ang_dir.exists():
        raise FileNotFoundError(f"Expected UI-PRMD Kinect Positions/Angles under {raw_dir}")

    count = 0
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    with out_jsonl.open("w", encoding="utf-8") as out:
        for pos_file in sorted(pos_dir.glob("*_positions.txt")):
            m = re.match(r"^(m\d+)_(s\d+)_(e\d+)_positions\.txt$", pos_file.name)
            if not m:
                continue
            mov, subj, ep = m.groups()
            ang_file = ang_dir / f"{mov}_{subj}_{ep}_angles.txt"
            if not ang_file.exists():
                continue

            pos_arr = np.loadtxt(pos_file, delimiter=",", dtype=np.float64)
            ang_arr = np.loadtxt(ang_file, delimiter=",", dtype=np.float64)
            if pos_arr.ndim == 1:
                pos_arr = pos_arr[None, :]
                ang_arr = ang_arr[None, :]
            n_frames = min(len(pos_arr), len(ang_arr))
            if n_frames < 10:
                continue

            frames_33: List[List[List[float]]] = []
            for t in range(n_frames):
                skel = _uiprmd_fk_frame(pos_arr[t].reshape(22, 3), ang_arr[t].reshape(22, 3))
                mp = [[0.0, 0.0, 0.0, 0.0] for _ in range(33)]
                for k_idx, mp_idx in UIPRMD_KINECT_TO_MP.items():
                    x, y, z = skel[k_idx]
                    mp[mp_idx] = [round(float(x), 5), round(float(y), 5), round(float(z), 5), 0.95]
                frames_33.append(mp)

            record = {
                "recording_id": f"uiprmd_{mov}_{subj}_{ep}",
                "participant_id": subj,
                "exercise_label": UIPRMD_MOVEMENT_LABELS.get(mov, "unknown_exercise"),
                "frames": frames_33,
                "rep_boundaries": [n_frames - 1],
            }
            out.write(json.dumps(record) + "\n")
            count += 1
    return count


def convert_mmfit(raw_dir: Path, out_jsonl: Path) -> int:
    assert_dataset_license_approved("mmfit")
    label_files = sorted(raw_dir.rglob("*_labels.csv"))
    if not label_files:
        raise FileNotFoundError(f"No *_labels.csv found under {raw_dir}")

    count = 0
    out_jsonl.parent.mkdir(parents=True, exist_ok=True)
    with out_jsonl.open("w", encoding="utf-8") as out:
        for lbl_path in label_files:
            w_dir = lbl_path.parent
            w_id = w_dir.name
            pose_3d_files = list(w_dir.glob("*_pose_3d.npy"))
            pose_2d_files = list(w_dir.glob("*_pose_2d.npy"))
            pose_path = pose_3d_files[0] if pose_3d_files else (pose_2d_files[0] if pose_2d_files else None)
            if pose_path is None:
                continue

            pose = np.load(pose_path)
            # MM-Fit pose_3d.npy has shape (3, T, 18) where col 0 holds frame numbers
            if pose.ndim != 3 or pose.shape[0] < 3 or pose.shape[2] < 18:
                continue
            frame_ids = pose[0, :, 0]

            with lbl_path.open("r", encoding="utf-8") as fh:
                reader = csv.reader(fh)
                for seg_idx, row in enumerate(reader):
                    if len(row) < 4:
                        continue
                    try:
                        start_frame = int(float(row[0]))
                        end_frame = int(float(row[1]))
                        reps = int(float(row[2]))
                        label = row[3].strip()
                    except ValueError:
                        continue

                    mask = (frame_ids >= start_frame) & (frame_ids <= end_frame)
                    indices = np.where(mask)[0]
                    if len(indices) < 10:
                        continue

                    frames_33: List[List[List[float]]] = []
                    for t_idx in indices:
                        mp = [[0.0, 0.0, 0.0, 0.0] for _ in range(33)]
                        for mm_idx, mp_idx in MMFIT_3D_TO_MP.items():
                            x = float(pose[0, t_idx, mm_idx]) * 0.001
                            y = -float(pose[1, t_idx, mm_idx]) * 0.001
                            z = float(pose[2, t_idx, mm_idx]) * 0.001
                            if math.isfinite(x) and math.isfinite(y) and math.isfinite(z):
                                mp[mp_idx] = [round(x, 5), round(y, 5), round(z, 5), 0.95]
                        frames_33.append(mp)

                    record = {
                        "recording_id": f"mmfit_{w_id}_seg{seg_idx}_{label}",
                        "participant_id": w_id,
                        "exercise_label": label,
                        "frames": frames_33,
                        "rep_boundaries": [len(frames_33) - 1] if reps > 0 else [],
                    }
                    out.write(json.dumps(record) + "\n")
                    count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--uiprmd-dir", type=Path, default=None)
    parser.add_argument("--mmfit-dir", type=Path, default=None)
    parser.add_argument("--out-dir", type=Path, default=Path("./data/raw"))
    args = parser.parse_args()

    summary: Dict[str, int] = {}
    if args.uiprmd_dir:
        summary["uiprmd_recordings"] = convert_uiprmd(args.uiprmd_dir, args.out_dir / "uiprmd.jsonl")
    if args.mmfit_dir:
        summary["mmfit_recordings"] = convert_mmfit(args.mmfit_dir, args.out_dir / "mmfit.jsonl")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
