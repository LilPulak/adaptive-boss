"""Optional same-origin WSGI endpoint. Never serve this directory as static content."""
import base64
import hashlib
import http.client
import json
import os
import re
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_DATA = json.loads((Path(__file__).resolve().parents[1] / "web/game_data.json").read_text("utf-8"))
HEROES = {hero["id"] for hero in _DATA["characters"]["characters"]}
CATEGORIES = set("hafif normal hizli agir destek kontrol koruma swap recharge".split())
FIELDS = set("consent version playerId runId boss winner team turns style counts".split())
LIMIT = 2048


def valid(p):
    if type(p) is not dict or p.keys() != FIELDS:
        return False
    team, turns, counts = p["team"], p["turns"], p["counts"]
    return (
        p["consent"] is True and type(p["version"]) is int and p["version"] == 1
        and p["boss"] == "yanki" and p["winner"] == "player"
        and all(type(p[k]) is str and re.fullmatch("[0-9a-f]{32}", p[k])
                for k in ("playerId", "runId"))
        and p["style"] in ("supurucu", "duvar", "pivot", "kontrol")
        and type(team) is list and len(team) == 3
        and all(type(h) is str and h in HEROES for h in team) and len(set(team)) == 3
        and type(turns) is int and 1 <= turns <= 256
        and type(counts) is dict and counts.keys() == CATEGORIES
        and all(type(v) is int and 0 <= v <= turns for v in counts.values())
        and sum(counts.values()) == turns
    )


def encode(data):
    return base64.b64encode(data).decode("ascii")


def seal(p, path, public_key):
    # Only the offline trainer needs decryption capability.
    key = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    wrapped = public_key.encrypt(key, padding.OAEP(
        mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    record = dict(p, source="unverified-browser")
    plaintext = json.dumps(record, sort_keys=True).encode()
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, path.encode())
    return json.dumps({"format": 1, "key": encode(wrapped), "nonce": encode(nonce),
                       "ciphertext": encode(ciphertext)}).encode()


def github(token, method, path, payload=None):
    # No redirects, forwarded headers, browser credentials or user-controlled hosts.
    conn = http.client.HTTPSConnection("api.github.com", timeout=5)
    try:
        conn.request(method, path, json.dumps(payload) if payload else None, {
            "Authorization": "Bearer " + token, "User-Agent": "yanki-wins",
            "Accept": "application/vnd.github+json", "Content-Type": "application/json"})
        response = conn.getresponse()
        if method == "GET" and response.status == 200:
            return 200, json.loads(response.read(65536))
        return response.status, {}
    finally:
        conn.close()


def store(p, repo, token, public_key):
    base = "/repos/" + repo
    status, meta = github(token, "GET", base)
    if not (status == 200 and meta.get("private") is True
            and meta.get("visibility") == "private"
            and meta.get("full_name", "").lower() == repo.lower()):
        return 503
    digest = hashlib.sha256((p["playerId"] + p["runId"]).encode()).hexdigest()
    path = f"wins/v1/{digest[:2]}/{digest}.json"
    url = base + "/contents/" + path
    # No sha: create only. On a retry, confirm that the file actually exists.
    status, _ = github(token, "PUT", url, {
        "message": "Record opt-in Yankı win", "content": encode(seal(p, path, public_key))})
    if status == 201:
        return 201
    if status in (409, 422):
        status, _ = github(token, "HEAD", url)
        if status == 200:
            return 200
    return 503


def collect(env):
    if env.get("PATH_INFO") != "/api/yanki-wins":
        return 404
    if env.get("REQUEST_METHOD") != "POST":
        return 405
    origin, repo, token, keyfile = (os.getenv("YANKI_" + k, "") for k in
                                    ("ORIGIN", "REPO", "TOKEN", "PUBLIC_KEY_FILE"))
    if (not re.fullmatch(r"https://[a-zA-Z0-9.-]+(:[0-9]+)?", origin)
            or not re.fullmatch(r"[a-zA-Z0-9-]+/[a-zA-Z0-9_-]+", repo)
            or repo.lower() == "lilpulak/adaptive-boss" or not token or not keyfile):
        return 503
    if env.get("HTTP_ORIGIN") != origin:
        return 403
    if env.get("CONTENT_TYPE", "").split(";")[0].strip().lower() != "application/json":
        return 415
    try:
        size = int(env.get("CONTENT_LENGTH") or "0")
        if not 0 < size <= LIMIT:
            return 413
        raw = env["wsgi.input"].read(size)
        if len(raw) != size:
            return 400
        p = json.loads(raw.decode("utf-8"))
        if not valid(p):
            return 400
    except (ValueError, RecursionError):
        return 400
    key = serialization.load_pem_public_key(Path(keyfile).read_bytes())
    if not isinstance(key, rsa.RSAPublicKey) or key.key_size < 3072:
        return 503
    return store(p, repo, token, key)


def application(environ, start_response):
    try:
        status = collect(environ)
    except Exception:
        # Fail closed. Never echo upstream responses or serialize the request in logs.
        status = 503
    start_response(f"{status} {http.client.responses[status]}",
                   [("Content-Type", "application/json"), ("Cache-Control", "no-store")])
    return [json.dumps({"stored": status in (200, 201)}).encode()]
