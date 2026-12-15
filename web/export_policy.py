"""Export a trained MaskablePPO boss for the browser game (web/).

    python -m web.export_policy models/exp4_v1_s0.zip --pm v1 --out web/dist/boss_policy.json

Writes the policy network (MLP with tanh, then the action head) as base64 float32 arrays,
the action list in action-space order, the player-model version and its fitted behaviour
table, so web/src/brain.js can rebuild the observation and pick the same action.
"""
from __future__ import annotations

import argparse
import base64
import json
from pathlib import Path

import numpy as np
import torch
from sb3_contrib import MaskablePPO

from battle_engine import player_model_v1
from battle_engine.data import load_data
from battle_engine.envs.boss_env import boss_action_list
from battle_engine.models import ShellChange, UseMove


def _b64(t: torch.Tensor) -> str:
    return base64.b64encode(t.detach().cpu().numpy().astype("<f4").tobytes()).decode()


def export(model_path: str, pm: str, ruleset: str = "durus") -> dict:
    model = MaskablePPO.load(model_path, device="cpu")
    pol = model.policy
    layers = []
    for m in pol.mlp_extractor.policy_net:
        if isinstance(m, torch.nn.Linear):
            layers.append(m)
        else:
            assert isinstance(m, torch.nn.Tanh), m
    layers.append(pol.action_net)
    data = load_data(ruleset)
    actions = [f"m:{a.move_id}" if isinstance(a, UseMove) else f"k:{a.new_type}"
               for a in boss_action_list(data)]
    assert layers[-1].out_features == len(actions)
    return {
        "source": Path(model_path).name,
        "ruleset": ruleset,
        "player_model": pm,
        "obs_size": layers[0].in_features,
        "actions": actions,
        "layers": [{"in": l.in_features, "out": l.out_features, "w": _b64(l.weight), "b": _b64(l.bias)}
                   for l in layers],
        "table": player_model_v1.tables().ravel().tolist() if pm in ("v1", "v2") else None,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("model")
    ap.add_argument("--pm", choices=("v0", "v1", "v2"), required=True)
    ap.add_argument("--out", default="web/dist/boss_policy.json")
    args = ap.parse_args()
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(export(args.model, args.pm)))
    print(f"wrote {out} ({out.stat().st_size / 1e3:.0f} kB)")


if __name__ == "__main__":
    main()
