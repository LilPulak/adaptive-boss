"""Read an authorized local clone of an encrypted Yankı archive. No network calls."""

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
from pathlib import Path

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from .app import valid


def export_row(path, envelope, private_key):
    if not re.fullmatch(r"wins/v1/[0-9a-f]{2}/[0-9a-f]{64}\.json", path):
        raise ValueError("Invalid archive path")
    record = json.loads(envelope)
    if record.keys() != {"format", "key", "nonce", "ciphertext"} or record["format"] != 1:
        raise ValueError("Invalid archive envelope")
    wrapped, nonce, payload = (base64.b64decode(record[k], validate=True)
                               for k in ("key", "nonce", "ciphertext"))
    key = private_key.decrypt(wrapped, padding.OAEP(
        mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    row = json.loads(AESGCM(key).decrypt(nonce, payload, path.encode()))
    if row.pop("source", None) != "unverified-browser" or not valid(row):
        raise ValueError("Invalid archive record")
    player, run = row.pop("playerId"), row.pop("runId")
    digest = hashlib.sha256((player + run).encode()).hexdigest()
    if path != f"wins/v1/{digest[:2]}/{digest}.json":
        raise ValueError("Record identity does not match path")
    row.pop("consent")
    return dict(row, source="unverified-browser",
                player_group=hashlib.sha256(("yanki-v2:" + player).encode()).hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="local clone of the private archive")
    parser.add_argument("--private-key-file", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path, help="new JSONL file outside any public checkout")
    args = parser.parse_args()
    key = serialization.load_pem_private_key(
        args.private_key_file.read_bytes(), password=getpass.getpass("RSA key password: ").encode())
    if not isinstance(key, rsa.RSAPrivateKey) or key.key_size < 3072:
        parser.error("Expected a 3072-bit or larger RSA private key")
    folder = args.archive.resolve()
    files = sorted((folder / "wins/v1").glob("*/*.json"))
    if not files:
        parser.error("No encrypted wins found")
    # Validate before creating a dataset; never overwrite an existing export.
    rows = []
    for file in files:
        if file.resolve() != file or file.stat().st_size > 8192:
            parser.error("Unexpected archive entry")
        rows.append(export_row(file.relative_to(folder).as_posix(), file.read_bytes(), key))
    with os.fdopen(os.open(args.out, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),
                   "w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")
    print(f"{len(rows)} unverified summaries exported; split by player_group.")


if __name__ == "__main__":
    main()
