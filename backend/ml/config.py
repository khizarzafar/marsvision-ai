"""Shared constants: classes, colours, image size and input normalisation.

Origin: copied from `marsvision/config.py` of the MarsVision AI deep-learning project
(only the constants the web app needs). The models were trained with exactly these values,
so they must not be changed here.
"""
from __future__ import annotations

# The four terrain classes of the AI4Mars NAV label set, in the order the models output them.
CLASS_NAMES = ["soil", "bedrock", "sand", "big_rock"]
CLASS_LABELS = ["Soil", "Bedrock", "Sand", "Big rock"]  # pretty names for the UI
NUM_CLASSES = len(CLASS_NAMES)

# Pixels with this label (rover body, further than 30 m, or simply not labelled) are
# ignored by every loss and metric.
IGNORE_INDEX = 255

# Colour of each class in terrain maps (RGB). The same colours are used in the frontend.
CLASS_COLORS = [
    (242, 166, 0),    # soil      #f2a600 amber
    (37, 125, 224),   # bedrock   #257de0 blue
    (0, 184, 148),    # sand      #00b894 aqua
    (236, 70, 71),    # big rock  #ec4647 red
]
IGNORE_COLOR = (0, 0, 0)

# Every image is resized to 256 x 256 before it goes into a model.
IMG_SIZE = 256

# Photos are grayscale. They are copied into 3 channels and standardised with the ImageNet
# mean / standard deviation, because the pretrained encoders were trained on ImageNet.
IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)

# One Martian day (sol) measured in spacecraft-clock seconds; used to turn the clock time in
# a file name into an approximate sol number.
MARS_SOL_SECONDS = 88775

MODEL_DISPLAY_NAMES = {
    "unet_scratch": "U-Net (scratch)",
    "unet_effb0": "U-Net + EfficientNet-B0",
    "segformer_b0": "SegFormer-B0",
}
