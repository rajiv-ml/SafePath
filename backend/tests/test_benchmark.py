import tempfile
import unittest
from pathlib import Path

from PIL import Image

from backend.benchmark import benchmark, dataset, metrics
from backend.main import validate_result


class BenchmarkTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        for split, color in (("valid", "red"), ("test", "blue")):
            folder = self.root / split
            (folder / "images").mkdir(parents=True)
            (folder / "labels").mkdir()
            Image.new("RGB", (100, 50), color).save(folder / "images/road.png")
            (folder / "labels/road.txt").write_text("0 0.5 0.5 0.5 0.5")

    def test_leakage(self):
        Image.new("RGB", (100, 50), "red").save(self.root / "test/images/road.png")
        with self.assertRaisesRegex(ValueError, "Repeated"):
            dataset(self.root)

    def test_bad_labels(self):
        label = self.root / "valid/labels/road.txt"
        for row in ["1 .5 .5 .5 .5", "0 nan .2 .2 .2", "0 .1 .1 .9 .9", ""]:
            label.write_text(row)
            with self.assertRaises(ValueError):
                dataset(self.root)
        label.unlink()
        with self.assertRaises(ValueError):
            dataset(self.root)

    def test_duplicates_negatives_and_misses(self):
        a, b = (0, 0, .4, .4), (.5, .5, 1, 1)
        samples = [([a, b], [(.9, a), (.8, a)]), ([], [(.7, b)])]
        result = metrics(samples, .5)
        m = result["at_iou50"]
        self.assertEqual((m["tp"], m["fp"], m["fn"]), (1, 2, 1))
        self.assertAlmostEqual(m["precision"], 1/3)
        self.assertEqual(m["recall"], .5)
        self.assertAlmostEqual(result["map50"], 51/101)
        self.assertEqual(metrics([([a], [])], .5)["map50_95"], 0)
        with self.assertRaisesRegex(ValueError, "No validation matches"):
            metrics([([a], [])])

    def test_constant_confidence_is_not_a_threshold_recommendation(self):
        box = (0, 0, 1, 1)
        result = metrics([([box], [(.99999845, box), (.99999845, box)])])
        self.assertEqual(result["confidence_audit"]["distinct"], 1)
        self.assertIsNone(result["confidence_audit"]["recommended_threshold"])
        varied = metrics([([box], [(.85, box), (.35, box)])])
        self.assertEqual(varied["confidence_audit"]["recommended_threshold"], .85)

    def test_localization(self):
        result = metrics([([(0, 0, 1, 1)], [(.8, (0, 0, .62, 1))])])
        self.assertEqual(result["map50"], 1)
        self.assertAlmostEqual(result["map50_95"], .3)

    async def test_frozen_threshold_and_real_image_preprocessing(self):
        scores = iter([.8, .4])

        async def fake_infer(photo, size):
            self.assertEqual(size, (100, 50))
            self.assertTrue(photo.startswith("/9j/"))
            return validate_result({"predictions": [{
                "class": "pothole", "x": 50, "y": 25, "width": 50, "height": 25,
                "confidence": next(scores),
            }]}, size)

        result = await benchmark(dataset(self.root), fake_infer)
        self.assertEqual(result["valid"]["at_iou50"]["f1"], 1)
        self.assertEqual(result["test"]["at_iou50"]["threshold"], .8)
        self.assertEqual(result["test"]["at_iou50"]["fn"], 1)
        self.assertEqual(result["test"]["map50_95"], 1)
        self.assertEqual(result["test"]["sweep"], [])
        self.assertGreaterEqual(result["test"]["latency_ms"]["median"], 0)
