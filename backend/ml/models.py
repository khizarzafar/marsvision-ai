"""The three segmentation architectures and checkpoint loading.

Origin: copied from `marsvision/models.py` of the MarsVision AI deep-learning project
(the U-Net code, `build_model` and `load_checkpoint`; training helpers left out).

Every model maps a batch of images (N, 3, 256, 256) to class scores, called logits,
of shape (N, 4, 256, 256): one score per class for every pixel.
"""
from __future__ import annotations

from pathlib import Path

import torch
import torch.nn as nn
import torch.nn.functional as F

from . import config as C

MODEL_NAMES = ["unet_scratch", "unet_effb0", "segformer_b0"]


class DoubleConv(nn.Module):
    """(3x3 convolution -> BatchNorm -> ReLU) twice: the basic U-Net building block."""

    def __init__(self, in_ch: int, out_ch: int):
        super().__init__()
        self.block = nn.Sequential(
            nn.Conv2d(in_ch, out_ch, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_ch, out_ch, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(out_ch),
            nn.ReLU(inplace=True),
        )

    def forward(self, x):
        return self.block(x)


class Down(nn.Module):
    """Encoder step: halve the resolution (2x2 max-pool), then extract richer features."""

    def __init__(self, in_ch: int, out_ch: int):
        super().__init__()
        self.pool = nn.MaxPool2d(2)
        self.conv = DoubleConv(in_ch, out_ch)

    def forward(self, x):
        return self.conv(self.pool(x))


class Up(nn.Module):
    """Decoder step: double the resolution, add the matching encoder features (skip
    connection) so fine details come back, then refine with convolutions."""

    def __init__(self, in_ch: int, out_ch: int):
        super().__init__()
        self.up = nn.ConvTranspose2d(in_ch, in_ch // 2, kernel_size=2, stride=2)
        self.conv = DoubleConv(in_ch, out_ch)

    def forward(self, x, skip):
        x = self.up(x)
        if x.shape[-2:] != skip.shape[-2:]:
            x = F.interpolate(x, size=skip.shape[-2:], mode="bilinear", align_corners=False)
        return self.conv(torch.cat([skip, x], dim=1))


class UNetScratch(nn.Module):
    """Classic U-Net (Ronneberger et al., 2015): 4 down and 4 up steps, ~7.8 M parameters."""

    def __init__(self, in_channels: int = 3, num_classes: int = C.NUM_CLASSES, base: int = 32):
        super().__init__()
        c = [base, base * 2, base * 4, base * 8, base * 16]
        self.inc = DoubleConv(in_channels, c[0])
        self.down1 = Down(c[0], c[1])
        self.down2 = Down(c[1], c[2])
        self.down3 = Down(c[2], c[3])
        self.down4 = Down(c[3], c[4])
        self.up1 = Up(c[4], c[3])
        self.up2 = Up(c[3], c[2])
        self.up3 = Up(c[2], c[1])
        self.up4 = Up(c[1], c[0])
        self.head = nn.Conv2d(c[0], num_classes, kernel_size=1)

    def forward(self, x):
        x1 = self.inc(x)
        x2 = self.down1(x1)
        x3 = self.down2(x2)
        x4 = self.down3(x3)
        x5 = self.down4(x4)
        x = self.up1(x5, x4)
        x = self.up2(x, x3)
        x = self.up3(x, x2)
        x = self.up4(x, x1)
        return self.head(x)


def build_model(name: str, num_classes: int = C.NUM_CLASSES, pretrained: bool = False) -> nn.Module:
    """Create an empty model by name. The web app always loads trained weights afterwards,
    so `pretrained` stays False (no ImageNet download needed)."""
    if name == "unet_scratch":
        return UNetScratch(3, num_classes)
    import segmentation_models_pytorch as smp

    weights = "imagenet" if pretrained else None
    if name == "unet_effb0":
        return smp.Unet(encoder_name="efficientnet-b0", encoder_weights=weights,
                        in_channels=3, classes=num_classes)
    if name == "segformer_b0":
        return smp.Segformer(encoder_name="mit_b0", encoder_weights=weights,
                             in_channels=3, classes=num_classes)
    raise ValueError(f"Unknown model '{name}'. Choose from {MODEL_NAMES}.")


def count_params(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())


def load_checkpoint(path: Path | str, device: str | torch.device = "cpu"):
    """Rebuild the right architecture and load the trained weights.

    A checkpoint is a dict saved by the DL project: model_name, state_dict, num_classes,
    class_names, img_size, epoch, val_miou, run_name. Returns (model in eval mode, dict).
    """
    ckpt = torch.load(path, map_location=device, weights_only=False)
    model = build_model(ckpt["model_name"], ckpt.get("num_classes", C.NUM_CLASSES))
    model.load_state_dict(ckpt["state_dict"])
    return model.to(device).eval(), ckpt
