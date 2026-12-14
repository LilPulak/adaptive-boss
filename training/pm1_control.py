"""Player-model v1 control: which part of the v1 block do the RL-v1 models use?

    python -m training.pm1_control --n 200 --workers 4

Evaluates models/exp4_v1_s*.zip on the 28 non-old opponents (singles, switching, mixed,
held-out; ruleset 'durus', evaluation seeds) with one part of the player-model block
replaced at evaluation time:

    none     unchanged
    arch     archetype posteriors set to uniform (as with no evidence)
    ngram    n-gram predictions set to uniform
    all_v1   both (the v1-only part blanked, v0 block kept)
    v0       the v0 block set to zeros (as in the off models), v1 part kept

A blanked block is a value the model saw at turn 1 of every fight, so it stays in
distribution for 'arch', 'ngram' and 'all_v1'. Zeros for v0 are what v0 shows before any
history. Writes results/exp4_v1_control.csv/.md.
"""
from __future__ import annotations

import argparse
import multiprocessing as mp
from pathlib import Path

import numpy as np

from battle_engine import player_model as v0
from battle_engine import player_model_v1 as pm1

ROOT = Path(__file__).resolve().parent.parent
CONDITIONS = ("none", "arch", "ngram", "all_v1", "v0")
_ORIG = pm1.features


def _blanked(kind):
    o, A, NC = v0.N_FEATURES, len(pm1.ARCHETYPES), pm1.NC

    def f(battle, log_table=None):
        x = _ORIG(battle, log_table)
        if kind in ("arch", "all_v1"):
            x[o + 3 * NC:o + 3 * NC + 2 * A] = 1 / A
        if kind in ("ngram", "all_v1"):
            x[o:o + 3 * NC] = 1 / NC
        if kind == "v0":
            x[:o] = 0
        return x
    return f


def _job(job):
    cond, path, seed, n, opps = job
    import training.evaluate as ev
    pm1.features = _ORIG if cond == "none" else _blanked(cond)
    raw, _ = ev._eval_one3(("RL-v1", "v1", seed, ("model", path), n, opps, "durus"))
    return [dict(r, condition=cond) for r in raw]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    import pandas as pd

    from training.evaluate import COMMON_SINGLES, EXP3_HELDOUT, EXP3_MIX, EXP3_SWITCH, write_csv
    opps = COMMON_SINGLES + EXP3_SWITCH + EXP3_MIX + EXP3_HELDOUT
    models = sorted((ROOT / "models").glob("exp4_v1_s*.zip"))
    jobs = [(c, str(p), p.stem.rsplit("_s", 1)[1], args.n, opps) for c in CONDITIONS for p in models]
    with mp.get_context("fork").Pool(args.workers) as pool:
        rows = [r for rs in pool.map(_job, jobs, chunksize=1) for r in rs]
    write_csv(ROOT / "results" / "exp4_v1_control.csv", rows)
    raw = pd.DataFrame(rows)
    groups = ("single", "switching", "mixed", "held-out")
    per_seed = raw.groupby(["condition", "seed", "group"]).player_win.mean().unstack() * 100
    per_seed["all 28"] = raw.groupby(["condition", "seed"]).player_win.mean() * 100
    base = per_seed.loc["none"]
    md = ["| Condition | " + " | ".join(groups) + " | all 28 | Δ all vs none (pp) |", "|---|" + "---|" * 6]
    for c in CONDITIONS:
        s = per_seed.loc[c]
        d = (s["all 28"] - base["all 28"])
        md.append(f"| {c} | " + " | ".join(f"{s[g].mean():.1f}" for g in groups)
                  + f" | {s['all 28'].mean():.1f}±{s['all 28'].std(ddof=1):.1f} | {d.mean():+.1f} |")
    text = (f"RL-v1 (5 seeds), player win rate %, {args.n} battles per opponent, ruleset 'durus'. "
            "One part of the player-model block replaced at evaluation time (see "
            "training/pm1_control.py). Higher = the model lost something it used.\n\n" + "\n".join(md) + "\n")
    (ROOT / "results" / "exp4_v1_control.md").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
