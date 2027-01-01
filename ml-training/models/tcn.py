"""FocusPoseTCN-v1: Lightweight Dilated Depthwise-Separable TCN for universal pose recognition."""

from __future__ import annotations

from typing import Dict, Sequence, Tuple

import torch
import torch.nn as nn


class DepthwiseSeparableTCNBlock(nn.Module):
    def __init__(self, channels: int, kernel_size: int = 3, dilation: int = 1, dropout: float = 0.2):
        super().__init__()
        padding = ((kernel_size - 1) * dilation) // 2
        self.depthwise = nn.Conv1d(
            channels,
            channels,
            kernel_size=kernel_size,
            padding=padding,
            dilation=dilation,
            groups=channels,
            bias=False,
        )
        self.pointwise = nn.Conv1d(channels, channels, kernel_size=1, bias=False)
        self.norm = nn.BatchNorm1d(channels)
        self.act = nn.GELU()
        self.drop = nn.Dropout(dropout)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.depthwise(x)
        h = self.pointwise(h)
        h = self.norm(h)
        h = self.act(h)
        h = self.drop(h)
        return x + h


class FocusPoseTCN(nn.Module):
    """Multi-head temporal pose classifier: exercise class, movement phase, and rep boundary."""

    def __init__(
        self,
        input_dim: int = 64,
        hidden_dim: int = 64,
        num_classes: int = 11,
        num_phases: int = 5,
        dilations: Sequence[int] = (1, 2, 4),
        kernel_size: int = 3,
        dropout: float = 0.2,
    ):
        super().__init__()
        self.input_proj = nn.Sequential(
            nn.Conv1d(input_dim, hidden_dim, kernel_size=1, bias=False),
            nn.BatchNorm1d(hidden_dim),
            nn.GELU(),
        )
        self.blocks = nn.ModuleList(
            [
                DepthwiseSeparableTCNBlock(
                    hidden_dim, kernel_size=kernel_size, dilation=d, dropout=dropout
                )
                for d in dilations
            ]
        )
        self.attn_score = nn.Conv1d(hidden_dim, 1, kernel_size=1)
        head_dim = hidden_dim * 2
        self.exercise_head = nn.Sequential(
            nn.Linear(head_dim, hidden_dim),
            nn.GELU(),
            nn.Dropout(dropout),
            nn.Linear(hidden_dim, num_classes),
        )
        self.phase_head = nn.Linear(head_dim, num_phases)
        self.rep_boundary_head = nn.Linear(head_dim, 1)

    def forward(self, x: torch.Tensor) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        # x: [B, T, F] -> [B, F, T]
        h = x.transpose(1, 2)
        h = self.input_proj(h)
        for block in self.blocks:
            h = block(h)
        attn_weights = torch.softmax(self.attn_score(h), dim=-1)  # [B, 1, T]
        pooled = (h * attn_weights).sum(dim=-1)                   # [B, C]
        last = h[:, :, -1]                                        # [B, C]
        feat = torch.cat([pooled, last], dim=-1)                  # [B, 2C]
        return (
            self.exercise_head(feat),
            self.phase_head(feat),
            self.rep_boundary_head(feat).squeeze(-1),
        )
