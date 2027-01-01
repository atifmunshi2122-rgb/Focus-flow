"""Unseen-subject evaluation: per-class precision/recall/F1, confusion matrix, unknown rejection."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Dict, List

import numpy as np
import torch
from sklearn.metrics import classification_report, confusion_matrix, roc_auc_score

from models.tcn import FocusPoseTCN
from train import WindowDataset, load_processed_windows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--test-windows", type=Path, required=True)
    parser.add_argument("--out-report", type=Path, default=Path("./checkpoints/eval_report.json"))
    args = parser.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu")
    cfg = ckpt["config"]
    classes: List[str] = cfg["classes"]
    phases: List[str] = cfg["phases"]
    class_to_idx = {c: i for i, c in enumerate(classes)}
    phase_to_idx = {p: i for i, p in enumerate(phases)}

    model = FocusPoseTCN(
        input_dim=int(cfg["model"]["input_dim"]),
        hidden_dim=int(cfg["model"]["hidden_dim"]),
        num_classes=len(classes),
        num_phases=len(phases),
        dilations=cfg["model"]["dilations"],
        kernel_size=int(cfg["model"]["kernel_size"]),
        dropout=float(cfg["model"]["dropout"]),
    )
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    ds = WindowDataset(load_processed_windows(args.test_windows), class_to_idx, phase_to_idx)
    y_true: List[int] = []
    y_pred: List[int] = []
    max_probs: List[float] = []
    unknown_idx = class_to_idx["unknown_exercise"]
    min_conf = float(cfg["unknown_rejection"]["min_confidence"])
    min_margin = float(cfg["unknown_rejection"]["min_margin"])

    with torch.no_grad():
        for x, y_cls, _, _ in ds:
            logits, _, _ = model(x.unsqueeze(0))
            probs = torch.softmax(logits, dim=-1).squeeze(0).numpy()
            sorted_p = np.sort(probs)[::-1]
            top1 = float(sorted_p[0])
            margin = float(sorted_p[0] - sorted_p[1])
            pred = int(np.argmax(probs))
            if top1 < min_conf or margin < min_margin:
                pred = unknown_idx
            y_true.append(int(y_cls.item()))
            y_pred.append(pred)
            max_probs.append(top1)

    all_labels = list(range(len(classes)))
    report = classification_report(
        y_true,
        y_pred,
        labels=all_labels,
        target_names=classes,
        output_dict=True,
        zero_division=0,
    )
    cm = confusion_matrix(y_true, y_pred, labels=all_labels).tolist()
    is_known = [1 if y != unknown_idx else 0 for y in y_true]
    auroc = float(roc_auc_score(is_known, max_probs)) if len(set(is_known)) > 1 else None

    out = {
        "modelVersion": cfg["model_version"],
        "featureSchemaHash": ckpt["feature_schema_hash"],
        "classificationReport": report,
        "confusionMatrix": cm,
        "unknownRejectionAuroc": auroc,
    }
    args.out_report.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(json.dumps({"macro_f1": report["macro avg"]["f1-score"], "unknown_auroc": auroc}, indent=2))


if __name__ == "__main__":
    main()
