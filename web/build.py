"""Build the browser game's data files.

    python -m web.build --model models/exp4_v1_s1.zip --pm v1 --label "RL-v1, seed 1"

Writes web/game_data.json (the 'durus' ruleset JSON files the engine reads) and
web/boss_policy.json (web/export_policy.py). Open web/index.html through any static file
server (fetch needs http), e.g. `python -m http.server -d web`.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from web.export_policy import export

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "battle_engine" / "data"
WEB = ROOT / "web"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--model", required=True)
    ap.add_argument("--pm", choices=("v0", "v1", "v2"), required=True)
    ap.add_argument("--label", default=None)
    args = ap.parse_args()
    rd = lambda f: json.loads((DATA / f).read_text(encoding="utf-8"))
    game = {"types": rd("types.json"), "characters": rd("characters.json"), "moves": rd("moves.json"),
            "boss": rd("boss_durus.json")}
    (WEB / "game_data.json").write_text(json.dumps(game, ensure_ascii=False))
    spec = export(args.model, args.pm)
    spec["label"] = args.label or spec["source"]
    (WEB / "boss_policy.json").write_text(json.dumps(spec))
    print("wrote web/game_data.json, web/boss_policy.json")


if __name__ == "__main__":
    main()
