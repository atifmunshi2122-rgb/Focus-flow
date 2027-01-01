"""Export FocusPoseTCN-v1 to ONNX opset-17 + versioned model_manifest.json."""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import torch

from models.tcn import FocusPoseTCN


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--checkpoint", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()

    ckpt = torch.load(args.checkpoint, map_location="cpu")
    cfg = ckpt["config"]
    model = FocusPoseTCN(
        input_dim=int(cfg["model"]["input_dim"]),
        hidden_dim=int(cfg["model"]["hidden_dim"]),
        num_classes=len(cfg["classes"]),
        num_phases=len(cfg["phases"]),
        dilations=cfg["model"]["dilations"],
        kernel_size=int(cfg["model"]["kernel_size"]),
        dropout=float(cfg["model"]["dropout"]),
    )
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    args.out.parent.mkdir(parents=True, exist_ok=True)
    dummy = torch.randn(1, int(cfg["window_frames"]), int(cfg["model"]["input_dim"]), dtype=torch.float32)
    torch.onnx.export(
        model,
        dummy,
        str(args.out),
        opset_version=17,
        input_names=["pose_window"],
        output_names=["exercise_logits", "phase_logits", "rep_boundary_logit"],
        dynamic_axes={"pose_window": {0: "batch"}},
    )

    onnx_sha = hashlib.sha256(args.out.read_bytes()).hexdigest()
    manifest = {
        "modelName": cfg["model_name"],
        "modelVersion": cfg["model_version"],
        "featureSchemaVersion": cfg["feature_schema_version"],
        "featureSchemaHash": ckpt["feature_schema_hash"],
        "windowFrames": cfg["window_frames"],
        "inputDim": cfg["model"]["input_dim"],
        "classes": cfg["classes"],
        "phases": cfg["phases"],
        "unknownRejection": cfg["unknown_rejection"],
        "onnxSha256": onnx_sha,
    }
    manifest_path = args.out.with_name("model_manifest.json")
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Exported {args.out} (sha256={onnx_sha[:12]}...) and {manifest_path}")


if __name__ == "__main__":
    main()
