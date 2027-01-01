"""Reproducible subject-independent splits (zero frame/recording leakage across subjects)."""

from __future__ import annotations

import random
from typing import Dict, List, Sequence, Set, Tuple

from .window_builder import TrainingWindow


def split_by_participant(
    windows: Sequence[TrainingWindow],
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
) -> Dict[str, List[TrainingWindow]]:
    participants = sorted({f"{w.dataset_id}:{w.participant_id}" for w in windows})
    if len(participants) < 3:
        raise ValueError(
            f"Need at least 3 distinct participants for train/val/test split, got {len(participants)}"
        )

    rng = random.Random(seed)
    shuffled = list(participants)
    rng.shuffle(shuffled)

    n_test = max(1, round(len(shuffled) * test_ratio))
    n_val = max(1, round(len(shuffled) * val_ratio))
    if n_test + n_val >= len(shuffled):
        n_test = 1
        n_val = 1

    test_subjects: Set[str] = set(shuffled[:n_test])
    val_subjects: Set[str] = set(shuffled[n_test : n_test + n_val])
    train_subjects: Set[str] = set(shuffled[n_test + n_val :])

    assert train_subjects.isdisjoint(val_subjects)
    assert train_subjects.isdisjoint(test_subjects)
    assert val_subjects.isdisjoint(test_subjects)

    splits: Dict[str, List[TrainingWindow]] = {"train": [], "val": [], "test": []}
    for w in windows:
        key = f"{w.dataset_id}:{w.participant_id}"
        if key in test_subjects:
            splits["test"].append(w)
        elif key in val_subjects:
            splits["val"].append(w)
        else:
            splits["train"].append(w)

    return splits
