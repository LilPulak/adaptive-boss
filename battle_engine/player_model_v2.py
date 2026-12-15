"""In-fight player model, v2: v1 + switch detection.

Player model v1 closed ~62% of the off–oracle gap; what was left sat in the switching and
mixed opponents, where the v1 posterior names the current strategy on only 69–80% of turns.
Both of v1's posteriors are log-odds with exponential forgetting, so after a switch the old
strategy's evidence has to decay away first. v2 adds features built for a player who changes
plan, from the same fitted behaviour table (player_model_v1.json) and nothing else:

* **switch-aware posterior (4):** an HMM forward filter over the four archetypes. Between
  turns the player keeps their strategy with probability 1 − HAZARD and otherwise moves to
  one of the other three. A switch therefore costs one or two turns of evidence, not the time
  it takes the old log-odds to decay.
* **mixture estimate (4):** a decayed average of the per-turn archetype likelihoods (each
  turn's evidence normalised on its own). A pure strategy gives one dominant entry, a 70/30
  mixed player gives two.
* **change score (1):** total-variation distance between the switch-aware posterior now and
  CHANGE_LAG turns ago. High right after a switch.
* **turns since the switch-aware argmax last changed (1)**, /10, capped at 1.

Observation block = v1's 66 features followed by these 10 (N_FEATURES = 76).
"""
from __future__ import annotations

import numpy as np

from . import player_model_v1 as v1

ARCHETYPES = v1.ARCHETYPES
K = len(ARCHETYPES)

HAZARD = 0.1          # per-turn probability that the player changes strategy (filter prior)
MIX_DECAY = 0.85      # decay of the mixture estimate
CHANGE_LAG = 3        # change score compares the filter with itself this many turns back
STABLE_NORM = 10      # turns-since-change is divided by this and capped at 1

V2_NAMES = (
    *(f"hmm_{a}" for a in ARCHETYPES),
    *(f"mix_{a}" for a in ARCHETYPES),
    "change_score",
    "turns_since_change",
)
FEATURE_NAMES = (*v1.FEATURE_NAMES, *V2_NAMES)
N_FEATURES = len(FEATURE_NAMES)


def switch_filter(battle, log_table: np.ndarray | None = None) -> dict:
    """Runs the HMM filter and the mixture estimate over the battle history.

    Returns {"post": current filter posterior, "trace": list of posteriors after each
    evidence turn, "mix": mixture estimate (uniform with no evidence), "n": evidence turns}.
    """
    lt = v1.tables() if log_table is None else log_table
    p = np.full(K, 1.0 / K)
    mix = np.zeros(K)
    wsum = 0.0
    trace = []
    for rec in battle.history:
        if rec.context is None:
            continue
        ll = lt[:, v1.context_index(rec.context), v1.action_class(battle.data, rec.player_action)]
        ll = np.maximum(ll - ll.max(), v1.LOGLIK_FLOOR)
        lik = np.exp(ll)
        # predict: stay with 1 - HAZARD, otherwise uniform over the other strategies
        p = (1 - HAZARD) * p + HAZARD * (1 - p) / (K - 1)
        p = p * lik
        p /= p.sum()
        trace.append(p.copy())
        mix = MIX_DECAY * mix + lik / lik.sum()
        wsum = MIX_DECAY * wsum + 1.0
    return {"post": p, "trace": trace,
            "mix": mix / wsum if wsum else np.full(K, 1.0 / K), "n": len(trace)}


def v2_block(battle, log_table: np.ndarray | None = None) -> np.ndarray:
    f = switch_filter(battle, log_table)
    trace = f["trace"]
    if len(trace) > CHANGE_LAG:
        change = 0.5 * float(np.abs(trace[-1] - trace[-1 - CHANGE_LAG]).sum())
    elif trace:
        change = 0.5 * float(np.abs(trace[-1] - np.full(K, 1.0 / K)).sum())
    else:
        change = 0.0
    since = 0
    if trace:
        cur = int(np.argmax(trace[-1]))
        for q in reversed(trace[:-1]):
            if int(np.argmax(q)) != cur:
                break
            since += 1
    return np.concatenate([f["post"], f["mix"], [change, min(1.0, since / STABLE_NORM)]])


def features(battle, log_table: np.ndarray | None = None) -> np.ndarray:
    out = np.zeros(N_FEATURES, dtype=np.float32)
    out[:v1.N_FEATURES] = v1.features(battle, log_table)
    out[v1.N_FEATURES:] = v2_block(battle, log_table)
    return out
