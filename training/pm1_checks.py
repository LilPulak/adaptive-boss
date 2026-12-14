"""Player-model v1 gates (ruleset 'durus'), run before any training.

    python -m training.pm1_checks --n 400 --workers 4

Gate A, identification: does the v1 archetype posterior name the strategy the opponent is
playing right now? Per-turn argmax accuracy (fast and slow posterior) against the true
current archetype (the oracle label), with Heavy as the boss, per group and per turn bucket,
plus the confusion matrix on the single archetypes.

Pass: every single archetype is named correctly on >= 50% of its turns (slow posterior), the
Experiment 3 distinguishability target, now for the model instead of the bots.

Gate B, value: a scripted boss that reads v1 and nothing else. PM1-<fast|slow> is the
Experiment 4 StanceBoss whose stance is the answer (exp4_checks.ANSWER) to the posterior's
argmax once that is above 0.6; no stance before that. It plays the same 28 opponents, seeds
and teams as the Experiment 4 gate, so its row compares with results/exp4_profit.csv:
the best no-knowledge boss (Always-Yansıtma, 46.7%), Reactive (51.8%) and Oracle (23.6%).
Pass: PM1 beats the best no-knowledge boss by >= 5 pp over all 28 opponents (the same
threshold as the Experiment 4 gate). The share of the Oracle's 23 pp it recovers is the
expected ceiling for what v1 can give the RL boss.

Writes results/pm1_checks.csv/.md.
"""
from __future__ import annotations

import argparse
import csv
import multiprocessing as mp
from pathlib import Path

import numpy as np

from battle_engine import player_model_v1 as pm1
from battle_engine.data import load_data
from battle_engine.envs.boss_env import ORACLE_CLASSES, oracle_features
from training.exp3_checks import SEED_BASE, FixedBoss, _heavy, run_battle
from training.exp4_checks import ANSWER, StanceBoss

ROOT = Path(__file__).resolve().parent.parent
THRESHOLD = 0.6
TURN_BUCKETS = ((1, 2), (3, 5), (6, 10), (11, 20), (21, 100))


def _pm1(which):
    k = 0 if which == "fast" else 1

    def want(self, battle):
        if not battle.history:
            return None
        post = pm1.archetype_posteriors(battle)[k]
        i = int(np.argmax(post))
        return ANSWER[pm1.ARCHETYPES[i]] if post[i] >= THRESHOLD else None
    return want


BOSSES = {"PM1-fast": lambda: StanceBoss(_pm1("fast")),
          "PM1-slow": lambda: StanceBoss(_pm1("slow"))}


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
    """Per decision: (turn, true current archetype index, fast argmax, slow argmax)."""
    opp_name, n = job
    data = load_data("durus")
    opp = _opponents()[opp_name]
    lt = pm1.tables()
    rows = []
    for i in range(n):
        player = opp.make_policy()
        pending = []

        def on_action(b, a, player=player, pending=pending):
            # posterior from the turns before this decision, label = who made this decision
            post_f, post_s, _ = pm1.archetype_posteriors(b, lt)
            w = oracle_features(player)
            true = ORACLE_CLASSES[int(np.argmax(w))]
            pending.append((b.turn, true, int(np.argmax(post_f)), int(np.argmax(post_s)), bool(b.history)))
        run_battle(FixedBoss(_heavy), player, SEED_BASE + i, data, on_player_action=on_action)
        rows += [r for r in pending if r[4]]   # turn 1 has no evidence: not scored
    return opp_name, rows


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()
    from training.evaluate import COMMON_SINGLES, EXP3_HELDOUT, EXP3_MIX, EXP3_SWITCH, write_csv
    groups = {"single": COMMON_SINGLES, "switching": EXP3_SWITCH, "mixed": EXP3_MIX, "held-out": EXP3_HELDOUT}
    opps = [o for g in groups.values() for o in g]

    with mp.get_context("fork").Pool(args.workers) as pool:
        ident = dict(pool.map(_ident_job, [(o, args.n) for o in opps]))
        value = pool.map(_value_job, [(b, o, args.n) for b in BOSSES for o in opps], chunksize=2)
    write_csv(ROOT / "results" / "pm1_checks.csv", value)

    # ---- gate A ----
    A = pm1.ARCHETYPES
    md = [f"Ruleset 'durus'. {args.n} battles per opponent, Experiment 4 gate seeds and teams. "
          "Boss for gate A: Heavy.", "", "## Gate A: identification",
          "", "Per-turn argmax accuracy of the v1 posterior against the strategy that made the "
          "decision (%, turns ≥ 2; chance = 25%).", "",
          "| Group | fast | slow | " + " | ".join(f"turns {a}–{b} (fast)" for a, b in TURN_BUCKETS) + " |",
          "|---|---|---|" + "---|" * len(TURN_BUCKETS)]

    def acc(rows, k):
        return 100 * np.mean([A[r[k]] == r[1] for r in rows]) if rows else float("nan")
    for g, names in list(groups.items()) + [("all", opps)]:
        rows = [r for o in names for r in ident[o]]
        bucket = [acc([r for r in rows if lo <= r[0] <= hi], 2) for lo, hi in TURN_BUCKETS]
        md.append(f"| {g} | {acc(rows, 2):.1f} | {acc(rows, 3):.1f} | " + " | ".join(f"{x:.1f}" for x in bucket) + " |")
    md += ["", "Confusion on the single archetypes, slow posterior (row = true, %):", "",
           "| true \\ predicted | " + " | ".join(A) + " |", "|---|" + "---|" * len(A)]
    for o in COMMON_SINGLES:
        rows = ident[o]
        c = np.bincount([r[3] for r in rows], minlength=len(A)) / max(1, len(rows))
        md.append(f"| {o.removesuffix('_ortak')} | " + " | ".join(f"{100 * x:.1f}" for x in c) + " |")

    single_acc = {o: 100 * np.mean([A[r[3]] == r[1] for r in ident[o]]) for o in COMMON_SINGLES}
    md += ["", f"**Gate A: {'PASS' if min(single_acc.values()) >= 50 else 'FAIL'}** — single-archetype "
           "accuracy (slow): " + ", ".join(f"{o.removesuffix('_ortak')} {v:.1f}%" for o, v in single_acc.items())
           + " (≥ 50% each required)."]

    # ---- gate B ----
    with open(ROOT / "results" / "exp4_profit.csv") as f:
        ref = {(r["boss"], r["opponent"]): 100 * float(r["player_win"]) for r in csv.DictReader(f)}
    pw = {**ref, **{(r["boss"], r["opponent"]): 100 * r["player_win"] for r in value}}
    no_know = sorted({b for b, _ in ref} - {"Reactive", "Oracle"})

    def mean_over(b, names):
        return float(np.mean([pw[(b, o)] for o in names]))
    shown = ["Reactive", *BOSSES, "Oracle"]
    md += ["", "## Gate B: value of reading behaviour with v1", "",
           "Player win rate (%), lower = stronger boss. Reference rows from results/exp4_profit.csv "
           "(same seeds and teams).", "",
           "| Boss | " + " | ".join(o.removesuffix("_ortak") for o in COMMON_SINGLES) + " | switching | mixed | held-out | all |",
           "|---|" + "---|" * 8]
    best_all = min(no_know, key=lambda b: mean_over(b, opps))
    for b in [best_all, *shown]:
        md.append(f"| {b} | " + " | ".join(f"{pw[(b, o)]:.1f}" for o in COMMON_SINGLES) + " | "
                  + " | ".join(f"{mean_over(b, g):.1f}" for g in (EXP3_SWITCH, EXP3_MIX, EXP3_HELDOUT))
                  + f" | {mean_over(b, opps):.1f} |")
    md += ["", "| Group | best no-knowledge | " + " | ".join(f"{b}: gain (pp) / share of Oracle gain" for b in BOSSES) + " |",
           "|---|---|" + "---|" * len(BOSSES)]
    for g, names in list(groups.items()) + [("all", opps)]:
        best = min(no_know, key=lambda b: mean_over(b, names))
        full = mean_over(best, names) - mean_over("Oracle", names)
        cells = []
        for b in BOSSES:
            gain = mean_over(best, names) - mean_over(b, names)
            cells.append(f"{gain:+.1f} / {100 * gain / full:.0f}%")
        md.append(f"| {g} | {best} {mean_over(best, names):.1f} | " + " | ".join(cells) + " |")
    gains = {b: mean_over(best_all, opps) - mean_over(b, opps) for b in BOSSES}
    best_pm = max(gains, key=gains.get)
    verdict = "PASS" if gains[best_pm] >= 5 else "FAIL"
    md += ["", f"**Gate B: {verdict}** — best v1 reader {best_pm} gains {gains[best_pm]:+.1f} pp over "
           f"{best_all} on all 28 opponents (≥ 5 required)."]
    text = "\n".join(md) + "\n"
    (ROOT / "results" / "pm1_checks.md").write_text(text)
    print(text)


if __name__ == "__main__":
    main()
