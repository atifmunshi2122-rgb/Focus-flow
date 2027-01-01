"""Prepare windowed training data from license-approved skeleton JSONL files or a smoke dataset."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import List

from ingestion.dataset_adapters import ingest_skeleton_jsonl
from preprocessing.canonical_schema import CanonicalLandmark
from preprocessing.window_builder import RecordingSample, build_windows


def _make_smoke_recordings() -> List[RecordingSample]:
    """Generate synthetic multi-subject recordings ONLY for pipeline smoke testing."""
    exercises = ["squat", "pushup", "lunge", "plank", "unknown_exercise"]
    samples: List[RecordingSample] = []
    for subj_idx in range(1, 7):
        for ex in exercises:
            frames: List[List[CanonicalLandmark]] = []
            for t in range(45):
                phase = math.sin((t + subj_idx) * 0.25)
                frame = [CanonicalLandmark(0.5, 0.5, 0.0, 0.95) for _ in range(33)]
                is_horiz = ex == "pushup" or ex == "plank"
                sh_y = 0.52 if is_horiz else 0.30
                hip_x = 0.62 if is_horiz else 0.44
                knee_dy = 0.08 * phase if ex == "squat" else (0.04 * phase if ex == "lunge" else 0.0)
                elbow_dx = 0.06 * phase if ex == "pushup" else 0.0
                frame[11] = CanonicalLandmark(0.42, sh_y, 0.0, 0.95)
                frame[12] = CanonicalLandmark(0.58 if not is_horiz else 0.44, sh_y, 0.0, 0.95)
                frame[13] = CanonicalLandmark(0.38 + elbow_dx, sh_y + 0.14, 0.0, 0.95)
                frame[14] = CanonicalLandmark(0.62 + elbow_dx, sh_y + 0.14, 0.0, 0.95)
                frame[15] = CanonicalLandmark(0.36, sh_y + 0.26, 0.0, 0.95)
                frame[16] = CanonicalLandmark(0.64, sh_y + 0.26, 0.0, 0.95)
                frame[23] = CanonicalLandmark(hip_x, 0.55, 0.0, 0.95)
                frame[24] = CanonicalLandmark(hip_x + 0.10, 0.55, 0.0, 0.95)
                frame[25] = CanonicalLandmark(0.43, 0.72 + knee_dy, 0.0, 0.95)
                frame[26] = CanonicalLandmark(0.57, 0.72 + knee_dy, 0.0, 0.95)
                frame[27] = CanonicalLandmark(0.43, 0.90, 0.0, 0.95)
                frame[28] = CanonicalLandmark(0.57, 0.90, 0.0, 0.95)
                frames.append(frame)
            samples.append(
                RecordingSample(
                    recording_id=f"smoke_{ex}_s{subj_idx}",
                    dataset_id="focusflow_consented",
                    participant_id=f"smoke_subj_{subj_idx}",
                    exercise_label=ex,
                    frames=frames,
                    rep_boundaries=[29],
                )
            )
    return samples


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--source",
        action="append",
        default=[],
        help="Approved dataset input in format dataset_id:/path/to/file.jsonl",
    )
    parser.add_argument(
        "--smoke",
        action="store_true",
        help="Generate synthetic multi-subject data for pipeline smoke testing only.",
    )
    parser.add_argument("--out", type=Path, default=Path("./data/processed/windows.jsonl"))
    parser.add_argument("--window-frames", type=int, default=30)
    parser.add_argument("--stride", type=int, default=5)
    args = parser.parse_args()

    recordings: List[RecordingSample] = []
    if args.smoke:
        recordings.extend(_make_smoke_recordings())
    for spec in args.source:
        if ":" not in spec:
            raise ValueError(f"Invalid --source '{spec}', expected dataset_id:path")
        dataset_id, raw_path = spec.split(":", 1)
        recordings.extend(ingest_skeleton_jsonl(dataset_id.strip(), Path(raw_path)))

    if not recordings:
        raise SystemExit("No recordings provided. Pass --source dataset_id:path or --smoke.")

    windows, stats = build_windows(
        recordings, window_frames=args.window_frames, stride=args.stride
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", encoding="utf-8") as fh:
        for w in windows:
            fh.write(json.dumps(w.__dict__) + "\n")
    print(json.dumps({"out": str(args.out), **stats}, indent=2))


if __name__ == "__main__":
    main()
