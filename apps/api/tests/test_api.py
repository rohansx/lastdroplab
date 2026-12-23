import os
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

directory = tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"] = os.getenv("TEST_DATABASE_URL", "sqlite:///" + str(Path(directory.name) / "test.db"))
from lab.main import app, prefix


class CommunityTest(unittest.TestCase):
    def test_loop(self):
        with TestClient(app) as first, TestClient(app) as second:
            self.assertEqual(len(first.get(prefix).json()), 79)
            second.get(prefix)
            url = prefix + "/1"
            for client in [first, first, second]:
                self.assertTrue(client.put(url + "/vote").json()["voted"])
            def count():
                return next(x for x in first.get(prefix).json() if x["id"] == "1")["votes"]
            self.assertEqual(count(), 2)
            first.delete(url + "/vote")
            self.assertEqual(count(), 1)
            second.delete(url + "/vote")
            self.assertEqual(first.post(url + "/comments", json={"body":"   "}).status_code, 422)
            self.assertEqual(first.post(url + "/comments", json={"body":"Try 18 degrees"}).status_code, 201)
            self.assertEqual(first.post(url + "/runs", json={"body":"tilt", "baseline":11, "variant":7}).status_code, 201)
            self.assertEqual(second.get(url + "/entries").json()[0]["variant"], 7)
            self.assertEqual(first.put(prefix + "/unknown/vote").status_code, 404)
            result = first.post(prefix, json=dict(title="Cup", category="Home", metric="ml", brief="spill", method="tilt"))
            self.assertEqual(result.status_code, 201)
