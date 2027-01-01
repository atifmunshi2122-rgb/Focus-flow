# FocusFlow Universal ML Exercise Recognition — Training Workspace (Phase B1)

Isolated Python training and evaluation pipeline for `FocusPoseTCN-v1` (Option B).
Raw datasets, checkpoints, and virtual environments are gitignored and never bundled into the web app.

## Approved Datasets (Commercial-Safe)
- **MM-Fit** (`CC-BY-4.0`)
- **UI-PRMD** (`PDDL-1.0`)
- **MEx** (`CC-BY-4.0`)
- **FocusFlow Consented Landmark-Only** (`internal_consented`, zero raw video)

> **Fit3D** is explicitly blocked in `manifests/datasets.json` due to its Non-Commercial Research License.

## Setup
```bash
cd ml-training
python3.11 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Run Verification Tests (Zero-dependency stdlib)
```bash
python3 -m unittest discover -s tests -v
```

## Train, Evaluate & Export ONNX
```bash
python train.py --config configs/baseline_tcn.yaml --data-dir ./data/processed
python evaluate.py --checkpoint ./checkpoints/best.pt --data-dir ./data/processed
python export_onnx.py --checkpoint ./checkpoints/best.pt --out ../public/models/exercise/universal_pose_tcn_v1.onnx
```
