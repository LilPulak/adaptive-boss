"""Player-model v2 gates (ruleset 'durus'), run before any training.

    python -m training.pm2_checks --n 400 --workers 4

Gate A, switch detection: on the switching bots, how often does each posterior name the
strategy in use k turns after the switch (k = 0..6)? Compares v1's fast and slow posteriors
with v2's switch-aware filter. Same battles as the v1 gates (Heavy boss, gate seeds).
Pass: the filter is ahead of v1's best posterior, averaged over k = 1..4, by >= 5 pp, and
not worse than it on the single archetypes by more than 2 pp.

Gate B, value: PM2 is the Experiment 4 StanceBoss whose stance answers the filter's argmax
once it is >= 0.6 (PM1 used v1's slow posterior). Same 28 opponents, seeds and teams as the
Experiment 4 gate (results/exp4_profit.csv) and results/pm1_checks.csv. Reported, not gated:
the RL boss decides what to do with the features.

Writes results/pm2_checks.csv/.md.
"""
from __future__ import annotations

import argparse
import csv
import multiprocessing as mp
from pathlib import Path

import numpy as np

from battle_engine import player_model_v1 as pm1
from battle_engine import player_model_v2 as pm2
from battle_engine.data import load_data
from battle_engine.envs.boss_env import ORACLE_CLASSES, oracle_features
from training.exp3_checks import SEED_BASE, FixedBoss, _heavy, run_battle
from training.exp4_checks import ANSWER, StanceBoss

ROOT = Path(__file__).resolve().parent.parent
THRESHOLD = 0.6
K_AFTER = range(0, 7)


def _pm2_want(self, battle):
    if not battle.history:
        return None
    post = pm2.switch_filter(battle)["post"]
    i = int(np.argmax(post))
    return ANSWER[pm2.ARCHETYPES[i]] if post[i] >= THRESHOLD else None


BOSSES = {"PM2-filter": lambda: StanceBoss(_pm2_want)}


def _opponents():
    from battle_engine.envs import heldout3_opponents, train3_opponents
    return {o.name: o for o in train3_opponents() + heldout3_opponents()}


def _value_job(job):
    boss_name, opp_name, n = job
    data = load_data("durus")
    opp = _opponents()[opp_name]
    wins = 0
    for i in range(n):
        boss, player = BOSSES[boss_name](), opp.make_policy()
        boss.set_opponent(player)
        w, _ = run_battle(boss, player, SEED_BASE + i, data)
        wins += w == "player"
    return dict(boss=boss_name, opponent=opp_name, n=n, player_win=wins / n)


def _ident_job(job):
    """Per decision: (turn, switch turn or None, true archetype, fast, slow, filter argmax)."""
    opp_name, n = job
    data = load_data("durus")
    opp = _opponents()[opp_name]
    lt = pm1.tables()
    rows = []
    for i in range(n):
        player = opp.make_policy()
        pending = []

        def on_action(b, a, player=player, pending=pending):
            if not b.history:
                return
            post_f, post_s, _ = pm1.archetype_posteriors(b, lt)
            filt = pm2.switch_filter(b, lt)["post"]
            true = ORACLE_CLASSES[int(np.argmax(oracle_features(player)))]
            inner = getattr(player, "bot", player)
            pending.append((b.turn, getattr(inner, "switch_turn", None), true,
                            int(np.argmax(post_f)), int(np.argmax(post_s)), int(np.argmax(filt))))
        run_battle(FixedBoss(_heavy), player, SEED_BASE + i, data, on_player_action=on_action)
        rows += pending
    return opp_name, rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    from training.evaluate import COMMON_SINGLES, EXP3_HELDOUT, EXP3_MIX, EXP3_SWITCH, write_csv
    groups = {"single": COMMON_SINGLES, "switching": EXP3_SWITCH, "mixed": EXP3_MIX, "held-out": EXP3_HELDOUT}
    opps = [o for g in groups.values() for o in g]
    A = pm1.ARCHETYPES
    names = ("v1 fast", "v1 slow", "v2 filter")

    with mp.get_context("fork").Pool(args.workers) as pool:
        ident = dict(pool.map(_ident_job, [(o, args.n) for o in opps]))
        value = pool.map(_value_job, [(b, o, args.n) for b in BOSSES for o in opps], chunksize=2)
    write_csv(ROOT / "results" / "pm2_checks.csv", value)

    def acc(rows, k):
        return 100 * np.mean([A[r[k]] == r[2] for r in rows]) if rows else float("nan")

    md = [f"Ruleset 'durus'. {args.n} battles per opponent, Experiment 4 gate seeds and teams. "
          "Boss for gate A: Heavy.", "", "## Gate A: switch detection", "",
          "Argmax accuracy against the strategy that made the decision (%, turns ≥ 2).", "",
          "| Group | " + " | ".join(names) + " |", "|---|---|---|---|"]
    for g, ns in list(groups.items()) + [("all", opps)]:
        rows = [r for o in ns for r in ident[o]]
        md.append(f"| {g} | " + " | ".join(f"{acc(rows, k):.1f}" for k in (3, 4, 5)) + " |")

    sw_names = [o for o in opps if o.startswith("switch3_")]   # train + held-out switching bots
    sw = [r for o in sw_names for r in ident[o] if r[1] is not None]
    md += ["", "Switching bots (train and held-out): accuracy k turns after the switch "
           "(k = 0 is the first decision made by B).", "",
           "| k | n | " + " | ".join(names) + " |", "|---|---|---|---|---|"]
    after = {}
    for k in K_AFTER:
        rows = [r for r in sw if r[0] - r[1] == k]
        after[k] = [acc(rows, j) for j in (3, 4, 5)]
        md.append(f"| {k} | {len(rows)} | " + " | ".join(f"{x:.1f}" for x in after[k]) + " |")
    m14 = np.mean([after[k] for k in range(1, 5)], axis=0)
    single_rows = [r for o in COMMON_SINGLES for r in ident[o]]
    s = [acc(single_rows, j) for j in (3, 4, 5)]
    best_v1 = max(m14[0], m14[1])
    passed = m14[2] - best_v1 >= 5 and s[2] >= max(s[0], s[1]) - 2
    md += ["", f"**Gate A: {'PASS' if passed else 'FAIL'}** — k = 1..4 after a switch: filter "
           f"{m14[2]:.1f}% vs best v1 {best_v1:.1f}% ({m14[2] - best_v1:+.1f} pp, ≥ 5 required); single "
           f"archetypes: filter {s[2]:.1f}% vs best v1 {max(s[0], s[1]):.1f}% (≥ −2 pp required)."]

    with open(ROOT / "results" / "exp4_profit.csv") as f:
        ref = {(r["boss"], r["opponent"]): 100 * float(r["player_win"]) for r in csv.DictReader(f)}
    with open(ROOT / "results" / "pm1_checks.csv") as f:
        ref.update({(r["boss"], r["opponent"]): 100 * float(r["player_win"]) for r in csv.DictReader(f)})
    pw = {**ref, **{(r["boss"], r["opponent"]): 100 * r["player_win"] for r in value}}

    def mean_over(b, ns):
        return float(np.mean([pw[(b, o)] for o in ns]))
    md += ["", "## Gate B: value of the filter for a scripted boss (reported)", "",
           "Player win rate (%), lower = stronger boss.", "",
           "| Boss | single | switching | mixed | held-out | all |", "|---|---|---|---|---|---|"]
    for b in ("Always-yansitma", "PM1-slow", "PM1-fast", *BOSSES, "Oracle"):
        md.append(f"| {b} | " + " | ".join(f"{mean_over(b, ns):.1f}" for ns in groups.values())
                  + f" | {mean_over(b, opps):.1f} |")
    text = "\n".join(md) + "\n"
    (ROOT / "results" / "pm2_checks.md").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
