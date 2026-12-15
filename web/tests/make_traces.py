"""Record Python battles for the JS parity test (web/tests/parity.test.js).

    python -m web.tests.make_traces --model models/exp4_v1_s0.zip --pm v1 --n 60 --out /tmp/traces.json

Each battle is played by the Python engine with a trained boss (or GreedyBoss) against a
mix of bots. The trace holds the team, seed and movesets, every boss and player decision
(with any battle.rng draw the bot made), the observation and v2 features the boss saw,
and the full battle log. The JS test replays the decisions and must reproduce all of it.
"""
from __future__ import annotations

import argparse
import json

import numpy as np

from battle_engine import player_model_v2
from battle_engine.bots import ARCHETYPES, MIXABLE, MixedBot, SwitchingBot, with_common_moveset
from battle_engine.data import load_data
from battle_engine.engine import Battle
from battle_engine.envs.boss_env import build_observation
from battle_engine.models import Recharge, ShellChange, Switch, UseMove
from battle_engine.policies import GreedyBoss, GreedyPlayer, RandomPolicy, TrainedBoss


def key(a) -> str:
    if isinstance(a, UseMove):
        return f"m:{a.move_id}"
    if isinstance(a, Switch):
        return f"s:{a.index}"
    if isinstance(a, ShellChange):
        return f"k:{a.new_type}"
    return "r"


class Recorder:
    def __init__(self, inner, pm, steps):
        self.inner, self.pm, self.steps = inner, pm, steps

    def choose(self, battle, legal):
        obs = build_observation(battle, battle.data, use_player_model=True, turn=battle.turn - 1,
                                player_model_version=self.pm)
        a = self.inner.choose(battle, legal)
        self.steps.append({"who": "boss", "a": key(a), "obs": obs.tolist(),
                           "v2": player_model_v2.v2_block(battle).tolist()})
        return a


def make_player(kind, rng):
    if kind == "random":
        return RandomPolicy(), None
    if kind == "greedy":
        return GreedyPlayer(), None
    if kind == "archetype":
        return ARCHETYPES[rng.choice(list(ARCHETYPES))](), None
    a, b = rng.choice(MIXABLE, size=2, replace=False)
    if kind == "switch":
        return with_common_moveset(SwitchingBot(a, b)), "randint"
    if kind == "mix":
        return with_common_moveset(MixedBot(a, b, 0.7)), "random"
    if kind == "single_common":
        return with_common_moveset(ARCHETYPES[a]()), None
    raise ValueError(kind)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--pm", default="v1")
    ap.add_argument("--n", type=int, default=60)
    ap.add_argument("--out", default="/tmp/traces.json")
    args = ap.parse_args()
    data = load_data("durus")
    rng = np.random.default_rng(12345)
    kinds = ["random", "greedy", "archetype", "switch", "mix", "single_common"]
    trained = TrainedBoss(args.model, use_player_model=True, player_model_version=args.pm)
    out = []
    for i in range(args.n):
        kind = kinds[i % len(kinds)]
        boss_kind = "greedy" if i % 5 == 4 else "trained"
        player, draw = make_player(kind, rng)
        team = list(getattr(player, "team", None) or rng.choice(list(data.species), size=3, replace=False))
        seed = int(rng.integers(2**31))
        steps = []
        boss = Recorder(GreedyBoss() if boss_kind == "greedy" else trained, args.pm, steps)
        movesets = getattr(player, "movesets", None)
        b = Battle(team, seed=seed, data=data, boss_policy=boss, movesets=movesets)
        first = True
        while not b.over and b.turn < 100:
            b.begin_turn()
            a = player.choose(b, b.player_legal_actions())
            d = draw if (draw == "random" or (draw == "randint" and first)) else None
            first = False
            steps.append({"who": "player", "a": key(a), "draw": d,
                          "rand": kind == "random"})
            b.play_turn(a)
            while b.awaiting_replacement and not b.over:
                opts = b.replacement_options()
                pick = player.replace(b, opts) if hasattr(player, "replace") else opts[0]
                steps.append({"who": "replace", "i": pick})
                b.replace(pick)
        out.append({"team": team, "seed": seed, "movesets": movesets, "boss": boss_kind, "kind": kind,
                    "steps": steps, "log": b.log, "winner": b.winner, "turns": b.turn})
    with open(args.out, "w") as f:
        json.dump(out, f, ensure_ascii=False)
    print(f"wrote {len(out)} battles, {sum(len(t['steps']) for t in out)} steps -> {args.out}")


if __name__ == "__main__":
    main()
