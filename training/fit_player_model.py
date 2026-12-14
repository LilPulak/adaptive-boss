"""Fit the player-model v1 behaviour tables (battle_engine/player_model_v1.json).

    python -m training.fit_player_model --n 1500

Rollouts: the four single archetypes of the TRAIN3 pool (common moveset, random teams)
under ruleset 'durus', against a rotation of scripted bosses (Greedy, Heavy, Always-<stance>,
Reactive) so the decision contexts vary. Battle seeds start at FIT_SEED_BASE, disjoint from
the gate seeds (exp3_checks.SEED_BASE = 3,000,000), the RL evaluation seeds
(train.EVAL_SEED_BASE = 1,000,000 + i, i < 400) and the RL training seeds. Each turn adds one
count to counts[archetype, context, class]; player_model_v1.fit_tables smooths them.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing as mp
from pathlib import Path

import numpy as np

from battle_engine import player_model_v1 as pm1
from battle_engine.bots import ARCHETYPES, with_common_moveset
from battle_engine.data import load_data
from training.exp3_checks import run_battle
from training.exp4_checks import BOSSES

FIT_SEED_BASE = 7_000_000
FIT_BOSSES = ("Greedy", "Heavy", "Always-yansitma", "Always-kirici", "Always-gozcu", "Always-irade",
              "Reactive")


def _rollouts(job):
    arch, start, n = job
    data = load_data("durus")
    counts = np.zeros((pm1.N_CONTEXTS, pm1.NC), dtype=np.int64)
    k = pm1.ARCHETYPES.index(arch)
    for i in range(start, start + n):
        boss = BOSSES[FIT_BOSSES[i % len(FIT_BOSSES)]]()
        player = with_common_moveset(ARCHETYPES[arch]())
        if hasattr(boss, "set_opponent"):
            boss.set_opponent(player)
        seed = FIT_SEED_BASE + k * 1_000_000 + i
        rec = []
        run_battle(boss, player, seed, data, on_player_action=lambda b, a: rec.append(b))
        battle = rec[0] if rec else None
        if battle is None:
            continue
        for r in battle.history:
            counts[pm1.context_index(r.context), pm1.action_class(data, r.player_action)] += 1
    return arch, counts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=1500, help="battles per archetype")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--out", default=str(pm1.TABLES_PATH))
    args = ap.parse_args()
    chunk = max(1, args.n // 10)
    jobs = [(a, s, min(chunk, args.n - s)) for a in pm1.ARCHETYPES for s in range(0, args.n, chunk)]
    counts = np.zeros((len(pm1.ARCHETYPES), pm1.N_CONTEXTS, pm1.NC), dtype=np.int64)
    with mp.get_context("fork").Pool(args.workers) as pool:
        for arch, c in pool.imap_unordered(_rollouts, jobs):
            counts[pm1.ARCHETYPES.index(arch)] += c
    lt = pm1.fit_tables(counts)
    Path(args.out).write_text(json.dumps({
        "about": "player model v1 behaviour tables, see battle_engine/player_model_v1.py and "
                 "training/fit_player_model.py",
        "archetypes": pm1.ARCHETYPES, "classes": pm1.CLASSES, "context_shape": pm1.CONTEXT_SHAPE,
        "battles_per_archetype": args.n, "seed_base": FIT_SEED_BASE,
        "turns_per_archetype": counts.sum(axis=(1, 2)).tolist(),
        "log_prob": np.round(lt, 5).tolist()}))
    tot = counts.sum(axis=1)
    print("class distribution per archetype (%):")
    print("          " + " ".join(f"{c:>8s}" for c in pm1.CLASSES))
    for a, row in zip(pm1.ARCHETYPES, tot):
        print(f"{a:>9s} " + " ".join(f"{100 * x / row.sum():8.1f}" for x in row))
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
