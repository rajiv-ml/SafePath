# SafePath detector benchmark

Run from the repository root with the backend environment installed. Keep local data under the ignored directory `backend/data/evaluation`.

## Dataset

Use a single-class YOLO detection export. Class 0 must mean pothole. Each split needs at least one labeled pothole. Include negative examples with empty label files.

```text
backend/data/evaluation/
  valid/images/a.jpg
  valid/labels/a.txt
  test/images/b.jpg
  test/labels/b.txt
```

The validation folder can also be named `val`. Each line contains `0 x_center y_center width height` normalized to the upright photo. Use flat directories of JPEG, PNG or WebP images. Keep related frames, road segments and repeat photos in the same split. Check training provenance independently. The tool detects identical preprocessed images within and across validation and test, but cannot verify the model's training set or identify all near duplicates.

## Offline workflow

```powershell
.\.venv\Scripts\python.exe -B -m unittest backend.tests.test_benchmark -v
.\.venv\Scripts\python.exe -B -m backend.benchmark backend/data/evaluation
```

The first command uses temporary images and deterministic predictions. The second validates a local export and prints image and object counts. Neither sends images or needs an API key. The tests exercise the evaluator only.

## Optional hosted measurement

Only use this after approving the dataset for external processing and checking available Roboflow credits. Adding `--send-to-roboflow` to the second command submits all validation and test images to the backend's configured model using the server key. It prints JSON on success. Inference failures stop the run. The live app configuration stays unchanged.

- Tune confidence from 0.05 to 0.95 in 0.05 increments on validation only. Maximize F1 at IoU 0.50, breaking ties by recall and then higher confidence. No validation matches means no recommendation.
- Report precision, recall, F1 and counts on the test split using the frozen threshold. Zero denominators return zero.
- Single-class mAP uses the top 100 returned detections per image above or at the 0.05 floor, matched once per ground-truth object per IoU level. Interpolate precision at 101 recall levels. Report AP at 0.50 and the mean over 0.50 through 0.95 in steps of 0.05. These ranking metrics use the full available score range. Provider filtering or suppression can limit recall.
- Median and nearest-rank p95 measure serial inference calls including network and response validation, excluding local image preparation. Include sample counts and model ID when reporting results. Avoid repeatedly tuning against the test split.

## Screened v10 comparison

The local API uses `new-pothole-detection-q0t2r/2` with a 0.05 retrieval floor and a 0.45 application cutoff. The detector can raise this locally without new inference. The comparison below used the validation F1 optimum of 0.65. Benchmark runs keep lower scores for ranking. Use `--model new-pothole-detection/1` to evaluate the previous model without changing the application. A null recommended threshold means the sweep could not identify a meaningful cutoff.

Both models used the same screened 46 validation images (81 annotations) and 24 test images (48 annotations). Validation F1 rose from 0.600 to 0.749. On test, true positives changed from 43 to 41, false positives from 28 to 9 and misses from 5 to 7. Median hosted latency rose from 1.38 to 1.59 seconds. These are preliminary measurements. No undamaged roads were included and training overlap is unknown. The original model returned a single score for every detection, making its AP sensitive to ordering. Neither model's scores establish calibrated probabilities.
