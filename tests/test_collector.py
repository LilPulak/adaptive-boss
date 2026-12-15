"""Synthetic records and a mocked GitHub transport only."""
import io
import json
import os
import tempfile
import unittest
from base64 import b64decode
from pathlib import Path
from unittest.mock import patch

try:
    from collector import app
    from collector.export_training import export_row
except ModuleNotFoundError as exc:
    if exc.name != "cryptography":
        raise
    raise unittest.SkipTest("Install collector/requirements.txt to test the optional collector")


class CollectorTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.private = app.rsa.generate_private_key(public_exponent=65537, key_size=3072)
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.keyfile = Path(tmp.name) / "public.pem"
        cls.keyfile.write_bytes(cls.private.public_key().public_bytes(
            app.serialization.Encoding.PEM, app.serialization.PublicFormat.SubjectPublicKeyInfo))

    def setUp(self):
        self.p = dict(version=1, consent=True, playerId="1"*32, runId="2"*32, boss="yanki",
                      winner="player", team=["kor", "dalga", "hoyuk"], style="pivot",
                      turns=10, counts={k: 10 if k == "normal" else 0 for k in app.CATEGORIES})
        self.meta = dict(private=True, visibility="private", full_name="org/wins")
        env = patch.dict(os.environ, dict(YANKI_TOKEN="dummy", YANKI_REPO="org/wins",
                         YANKI_PUBLIC_KEY_FILE=str(self.keyfile), YANKI_ORIGIN="https://game.test"))
        env.start()
        self.addCleanup(env.stop)
        gh = patch.object(app, "github")
        self.github = gh.start()
        self.addCleanup(gh.stop)

    def post(self, data=None, **changes):
        raw = json.dumps(self.p if data is None else data).encode()
        env = dict(PATH_INFO="/api/yanki-wins", REQUEST_METHOD="POST", HTTP_ORIGIN="https://game.test",
                   CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(raw)), **{"wsgi.input": io.BytesIO(raw)})
        statuses = []
        result = app.application({**env, **changes}, lambda s, _: statuses.append(int(s[:3])))
        self.assertEqual(json.loads(result[0]), {"stored": statuses[0] in (200, 201)})
        return statuses[0]

    def test_only_ciphertext_sent_and_roundtrips(self):
        self.github.side_effect = [(200, self.meta), (201, {})]
        self.assertEqual(self.post(), 201)
        _, method, url, body = self.github.call_args.args
        self.assertEqual(method, "PUT")
        self.assertNotIn("sha", body)
        path = url.split("/contents/")[1]
        self.assertRegex(path, r"^wins/v1/[0-9a-f]{2}/[0-9a-f]{64}\.json$")
        sealed = json.loads(b64decode(body["content"]))
        self.assertEqual(set(sealed), {"format", "key", "nonce", "ciphertext"})
        key = self.private.decrypt(b64decode(sealed["key"]), app.padding.OAEP(
            mgf=app.padding.MGF1(app.hashes.SHA256()), algorithm=app.hashes.SHA256(), label=None))
        decoded = app.AESGCM(key).decrypt(b64decode(sealed["nonce"]),
                                            b64decode(sealed["ciphertext"]), path.encode())
        self.assertEqual(json.loads(decoded), dict(self.p, source="unverified-browser"))
        row = export_row(path, b64decode(body["content"]), self.private)
        self.assertEqual(row["source"], "unverified-browser")
        self.assertEqual(row["counts"], self.p["counts"])
        self.assertFalse({"consent", "playerId", "runId"} & row.keys())
        self.assertRegex(row["player_group"], r"^[0-9a-f]{64}$")
        with self.assertRaises(Exception):
            export_row(path.replace("/wins/", "/invalid/") if path.startswith("/") else
                       path.replace("wins/", "invalid/", 1), b64decode(body["content"]), self.private)

    def test_invalid(self):
        for change in [dict(consent=False), dict(consent=1), dict(name="example"), dict(version=True),
                       dict(boss="other"), dict(winner="boss"), dict(turns=11), dict(turns=257),
                       dict(team=["kor"]*3), dict(playerId="x"*32), dict(runId="bad"),
                       dict(style="other"), dict(counts={"normal":10}),
                       dict(counts=dict(self.p["counts"], swap=False))]:
            self.assertEqual(self.post({**self.p, **change}), 400)
        self.assertEqual(self.post(HTTP_ORIGIN="https://other.test"), 403)
        self.assertEqual(self.post(CONTENT_TYPE="text/plain"), 415)
        self.assertEqual(self.post(CONTENT_LENGTH="999999"), 413)
        self.github.assert_not_called()

    def test_config(self):
        for name, value in [("REPO","LilPulak/adaptive-boss"), ("REPO","org/../oops"),
                            ("TOKEN",""), ("PUBLIC_KEY_FILE",""), ("ORIGIN","")]:
            with patch.dict(os.environ, {"YANKI_" + name: value}):
                self.assertEqual(self.post(), 503)
        self.github.assert_not_called()

    def test_fail_closed(self):
        for meta in [{}, dict(self.meta, private=False), dict(self.meta, visibility="internal"),
                     dict(self.meta, full_name="different/name")]:
            self.github.return_value = (200, meta)
            self.assertEqual(self.post(), 503)
            self.github.assert_called_once_with("dummy", "GET", "/repos/org/wins")
            self.github.reset_mock()
        self.github.side_effect = TimeoutError()
        self.assertEqual(self.post(), 503)

    def test_duplicate_or_unrelated_conflict(self):
        for status, expected in [(200, 200), (404, 503)]:
            self.github.side_effect = [(200, self.meta), (422, {}), (status, {})]
            self.assertEqual(self.post(), expected)
            self.assertEqual(self.github.call_args.args[1], "HEAD")
