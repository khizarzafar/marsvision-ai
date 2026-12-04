"""MarsVision AI — the five stages of the AI pipeline.

    1. gather.py    download NavCam images from Kaggle, validate each record (Pydantic)
    2. clean.py     missing files, duplicates, outliers (IQR / Z-score), normalisation
    3. features.py  resize, masking, channel copy, ImageNet standardisation, StandardScaler
    4. model.py     load the trained models once, predict, fine-tune
    5. evaluate.py  our own metric code on the held-out expert test set

Run all stages from the command line with `python -m pipeline.run_all`, or from the admin
page of the web app (each stage then reports its progress live).
"""
