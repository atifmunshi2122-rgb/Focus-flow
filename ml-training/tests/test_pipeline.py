"""Unit tests for Phase B1 dataset license gate, canonical 64D features, deduplication, and splits."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ML_ROOT = Path(__file__).resolve().parent.parent
if str(ML_ROOT) not in sys.path:
    sys.path.insert(0, str(ML_ROOT))

from ingestion.dataset_adapters import (
    DatasetLicenseError,
    assert_dataset_license_approved,
    canonicalize_label,
    ingest_skeleton_jsonl,
)
from preprocessing.canonical_schema import (
    INPUT_FEATURE_DIM,
    CanonicalLandmark,
    extract_sequence_64d,
)
from preprocessing.splits import split_by_participant
from preprocessing.window_builder import RecordingSample, build_windows


def _make_pose_frame(knee_offset_y: float = 0.0, vis: float = 0.95) -> list[CanonicalLandmark]:
    frame = [CanonicalLandmark(0.5, 0.5, 0.0, vis) for _ in range(33)]
    frame[11] = CanonicalLandmark(0.42, 0.30, 0.0, vis)
    frame[12] = CanonicalLandmark(0.58, 0.30, 0.0, vis)
    frame[13] = CanonicalLandmark(0.38, 0.45, 0.0, vis)
    frame[14] = CanonicalLandmark(0.62, 0.45, 0.0, vis)
    frame[15] = CanonicalLandmark(0.36, 0.58, 0.0, vis)
    frame[16] = CanonicalLandmark(0.64, 0.58, 0.0, vis)
    frame[23] = CanonicalLandmark(0.44, 0.55, 0.0, vis)
    frame[24] = CanonicalLandmark(0.56, 0.55, 0.0, vis)
    frame[25] = CanonicalLandmark(0.43, 0.72 + knee_offset_y, 0.0, vis)
    frame[26] = CanonicalLandmark(0.57, 0.72 + knee_offset_y, 0.0, vis)
    frame[27] = CanonicalLandmark(0.43, 0.90, 0.0, vis)
    frame[28] = CanonicalLandmark(0.57, 0.90, 0.0, vis)
    return frame


class PhaseB1PipelineTests(unittest.TestCase):
    def test_license_gate_approves_commercial_safe_and_blocks_fit3d(self) -> None:
        self.assertTrue(assert_dataset_license_approved("mmfit")["approvedForCommercialTraining"])
        self.assertTrue(assert_dataset_license_approved("uiprmd")["approvedForCommercialTraining"])
        self.assertTrue(assert_dataset_license_approved("mex")["approvedForCommercialTraining"])
        with self.assertRaises(DatasetLicenseError):
            assert_dataset_license_approved("fit3d")

    def test_canonical_64d_feature_shape_and_label_mapping(self) -> None:
        frames = [_make_pose_frame(0.02 * (i % 5)) for i in range(30)]
        seq = extract_sequence_64d(frames)
        self.assertEqual(len(seq), 30)
        self.assertEqual(len(seq[0]), INPUT_FEATURE_DIM)
        self.assertEqual(canonicalize_label("Deep Squat"), "squat")
        self.assertEqual(canonicalize_label("Dumbbell Shoulder Press"), "shoulder_press")
        self.assertEqual(canonicalize_label("Weird Unseen Move"), "unknown_exercise")

    def test_window_builder_dedupes_recordings_and_filters_low_visibility(self) -> None:
        frames_a = [_make_pose_frame(0.01 * (i % 6), vis=0.95) for i in range(40)]
        frames_b = [_make_pose_frame(0.01 * (i % 6), vis=0.95) for i in range(40)]
        frames_low = [_make_pose_frame(0.0, vis=0.20) for _ in range(40)]

        recordings = [
            RecordingSample("rec_1", "mmfit", "subj_1", "squat", frames_a, rep_boundaries=[29]),
            RecordingSample("rec_1_dup", "mmfit", "subj_1", "squat", frames_b, rep_boundaries=[29]),
            RecordingSample("rec_low", "mmfit", "subj_2", "squat", frames_low),
        ]
        windows, stats = build_windows(recordings, window_frames=30, stride=5, min_visibility=0.45)
        self.assertEqual(stats["recordings_deduped"], 1)
        self.assertGreater(stats["windows_skipped_low_vis"], 0)
        self.assertEqual(len(windows), 3)
        self.assertEqual(windows[0].rep_boundary, 1.0)

    def test_subject_independent_split_has_zero_participant_leakage(self) -> None:
        recordings = [
            RecordingSample(
                f"rec_{subj}",
                "mmfit",
                f"subj_{subj}",
                "squat",
                [_make_pose_frame(0.005 * ((i + subj) % 7), vis=0.95) for i in range(40)],
            )
            for subj in range(1, 7)
        ]
        windows, _ = build_windows(recordings, window_frames=30, stride=5)
        splits = split_by_participant(windows, val_ratio=0.17, test_ratio=0.17, seed=42)
        train_p = {w.participant_id for w in splits["train"]}
        val_p = {w.participant_id for w in splits["val"]}
        test_p = {w.participant_id for w in splits["test"]}
        self.assertTrue(train_p.isdisjoint(val_p))
        self.assertTrue(train_p.isdisjoint(test_p))
        self.assertTrue(val_p.isdisjoint(test_p))
        self.assertEqual(len(train_p | val_p | test_p), 6)

    def test_ingest_skeleton_jsonl_enforces_license_and_maps_joints(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "mmfit.jsonl"
            joints = [[0.5, 0.5, 0.0, 0.9] for _ in range(18)]
            p.write_text(
                json.dumps(
                    {
                        "recording_id": "r1",
                        "participant_id": "p01",
                        "exercise_label": "Lunges",
                        "frames": [joints for _ in range(30)],
                    }
                )
                + "\n",
                encoding="utf-8",
            )
            with self.assertRaises(DatasetLicenseError):
                ingest_skeleton_jsonl("fit3d", p)
            samples = ingest_skeleton_jsonl("mmfit", p)
            self.assertEqual(len(samples), 1)
            self.assertEqual(samples[0].exercise_label, "lunge")
            self.assertEqual(len(samples[0].frames[0]), 33)


if __name__ == "__main__":
    unittest.main()
