"""Reproducible subject-independent training script for FocusPoseTCN-v1."""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path
from typing import Dict, List, Sequence

import numpy as np
import torch
import torch.nn as nn
import yaml
from torch.utils.data import DataLoader, Dataset

from models.tcn import FocusPoseTCN
from preprocessing.canonical_schema import feature_schema_hash
from preprocessing.splits import split_by_participant
from preprocessing.window_builder import TrainingWindow


class WindowDataset(Dataset):
    def __init__(
        self,
        windows: Sequence[TrainingWindow],
        class_to_idx: Dict[str, int],
        phase_to_idx: Dict[str, int],
        augment: bool = False,
        seed: int = 42,
    ):
        self.features = np.stack(
            [np.asarray(w.features, dtype=np.float32) for w in windows], axis=0
        ) if windows else np.zeros((0, 30, 64), dtype=np.float32)
        self.cls_targets = np.array(
            [class_to_idx.get(w.exercise_label, class_to_idx["unknown_exercise"]) for w in windows],
            dtype=np.int64,
        )
        self.phase_targets = np.array(
            [phase_to_idx.get(w.phase_label, 0) for w in windows],
            dtype=np.int64,
        )
        self.rep_targets = np.array([w.rep_boundary for w in windows], dtype=np.float32)
        self.augment = augment
        self.rng = np.random.default_rng(seed)

    def __len__(self) -> int:
        return len(self.cls_targets)

    def __getitem__(self, idx: int):
        arr = self.features[idx].copy() if self.augment else self.features[idx]
        if self.augment:
            # Gaussian landmark jitter + random core joint visibility dropout
            arr[:, :36] += self.rng.normal(0.0, 0.015, size=arr[:, :36].shape).astype(np.float32)
            if self.rng.random() < 0.15:
                drop_joint = int(self.rng.integers(0, 12))
                arr[:, 36 + drop_joint] = 0.0
                arr[:, drop_joint * 3 : (drop_joint + 1) * 3] = 0.0
        return (
            torch.from_numpy(arr),
            torch.tensor(self.cls_targets[idx], dtype=torch.long),
            torch.tensor(self.phase_targets[idx], dtype=torch.long),
            torch.tensor(self.rep_targets[idx], dtype=torch.float32),
        )


def load_processed_windows(path: Path) -> List[TrainingWindow]:
    windows: List[TrainingWindow] = []
    with path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            windows.append(TrainingWindow(**json.loads(line)))
    return windows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--windows", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, default=Path("./checkpoints"))
    args = parser.parse_args()

    cfg = yaml.safe_load(args.config.read_text(encoding="utf-8"))
    seed = int(cfg["training"]["seed"])
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)

    classes: List[str] = cfg["classes"]
    phases: List[str] = cfg["phases"]
    class_to_idx = {c: i for i, c in enumerate(classes)}
    phase_to_idx = {p: i for i, p in enumerate(phases)}

    all_windows = load_processed_windows(args.windows)
    splits = split_by_participant(
        all_windows,
        val_ratio=float(cfg["training"]["val_subject_ratio"]),
        test_ratio=float(cfg["training"]["test_subject_ratio"]),
        seed=seed,
    )

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "splits_manifest.json").write_text(
        json.dumps(
            {
                k: sorted({f"{w.dataset_id}:{w.participant_id}" for w in v})
                for k, v in splits.items()
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    with (args.out_dir / "test_windows.jsonl").open("w", encoding="utf-8") as fh:
        for w in splits["test"]:
            fh.write(json.dumps(w.__dict__) + "\n")

    train_loader = DataLoader(
        WindowDataset(splits["train"], class_to_idx, phase_to_idx, augment=True, seed=seed),
        batch_size=int(cfg["training"]["batch_size"]),
        shuffle=True,
    )
    val_loader = DataLoader(
        WindowDataset(splits["val"], class_to_idx, phase_to_idx, augment=False),
        batch_size=int(cfg["training"]["batch_size"]),
        shuffle=False,
    )

    device = torch.device(
        "cuda"
        if torch.cuda.is_available()
        else "mps"
        if torch.backends.mps.is_available()
        else "cpu"
    )
    print(f"Training on device={device} (train={len(splits['train'])}, val={len(splits['val'])}, test={len(splits['test'])})", flush=True)
    model = FocusPoseTCN(
        input_dim=int(cfg["model"]["input_dim"]),
        hidden_dim=int(cfg["model"]["hidden_dim"]),
        num_classes=len(classes),
        num_phases=len(phases),
        dilations=cfg["model"]["dilations"],
        kernel_size=int(cfg["model"]["kernel_size"]),
        dropout=float(cfg["model"]["dropout"]),
    ).to(device)

    opt = torch.optim.AdamW(
        model.parameters(),
        lr=float(cfg["training"]["learning_rate"]),
        weight_decay=float(cfg["training"]["weight_decay"]),
    )
    ce = nn.CrossEntropyLoss()
    bce = nn.BCEWithLogitsLoss()

    best_val_loss = float("inf")
    for epoch in range(1, int(cfg["training"]["epochs"]) + 1):
        model.train()
        for x, y_cls, y_phase, y_rep in train_loader:
            x, y_cls, y_phase, y_rep = x.to(device), y_cls.to(device), y_phase.to(device), y_rep.to(device)
            opt.zero_grad()
            ex_l, ph_l, rep_l = model(x)
            loss = ce(ex_l, y_cls) + 0.4 * ce(ph_l, y_phase) + 0.2 * bce(rep_l, y_rep)
            loss.backward()
            opt.step()

        model.eval()
        val_loss = 0.0
        val_n = 0
        with torch.no_grad():
            for x, y_cls, y_phase, y_rep in val_loader:
                x, y_cls, y_phase, y_rep = x.to(device), y_cls.to(device), y_phase.to(device), y_rep.to(device)
                ex_l, ph_l, rep_l = model(x)
                val_loss += float(ce(ex_l, y_cls).item()) * x.size(0)
                val_n += x.size(0)
        avg_val = val_loss / max(1, val_n)
        if epoch == 1 or epoch % 5 == 0 or avg_val < best_val_loss:
            print(f"Epoch {epoch:02d} val_loss={avg_val:.4f}", flush=True)
        if avg_val < best_val_loss:
            best_val_loss = avg_val
            torch.save(
                {
                    "state_dict": model.state_dict(),
                    "config": cfg,
                    "feature_schema_hash": feature_schema_hash(),
                    "val_loss": avg_val,
                    "epoch": epoch,
                },
                args.out_dir / "best.pt",
            )


if __name__ == "__main__":
    main()
