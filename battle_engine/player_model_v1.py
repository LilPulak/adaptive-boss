"""In-fight player model, v1: n-gram action prediction + archetype scores.

v0 (player_model.py) summarises *what* the player has done. v1 adds two things the
roadmap asked for:

* **n-gram prediction** — what the player is likely to do next: a decayed bigram
  P(next class | last class) and two decayed unigrams, one for turns the boss
  telegraphed an attack and one for the other turns.
* **archetype scores** — a posterior over the four mixable strategies (Sweeper, Wall,
  Pivot, Control). Each one has a *learned* behaviour table P(action class | decision
  context, archetype), fitted offline from bot rollouts by `training/fit_player_model.py`
  (seeds disjoint from every evaluation seed) and stored in `player_model_v1.json`. The
  table only sees what any player model could see: the telegraphed intent, the hero's HP,
  its ATK stage, the type matchup and the bench, whether the boss has a status. It never
  reads the bot code or the bot's true archetype. The posterior forgets (log-odds decay)
  so it can follow a player who changes plan; two decays are given, fast and slow.

The decision context of every turn is stored by the engine in TurnRecord.context
(`decision_context`, computed before the turn resolves), so the features are a pure
function of the battle and a trained policy can rebuild them outside the env.

Observation block = v0's 18 features followed by the v1 block (N_FEATURES in total).
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import numpy as np

from . import player_model as v0
from .models import Recharge, Switch, UseMove

ARCHETYPES = ("supurucu", "duvar", "pivot", "kontrol")
CLASSES = ("attack", "heavy", "setup", "heal", "protect", "status", "switch")
NC = len(CLASSES)

NGRAM_DECAY = 0.85
POSTERIOR_DECAYS = (0.7, 0.95)      # fast, slow
LOGLIK_FLOOR = -4.0                 # per-turn evidence cap (log-likelihood ratio stays bounded)

TABLES_PATH = Path(__file__).resolve().parent / "player_model_v1.json"

V1_NAMES = (
    *(f"next_{c}" for c in CLASSES),               # bigram P(next | last class)
    *(f"on_attack_{c}" for c in CLASSES),          # unigram on attack-intent turns
    *(f"on_other_{c}" for c in CLASSES),           # unigram on the other turns
    *(f"arch_fast_{a}" for a in ARCHETYPES),       # posterior, decay 0.7
    *(f"arch_slow_{a}" for a in ARCHETYPES),       # posterior, decay 0.95
    "arch_evidence",                               # how many turns carried evidence, 0..1
)
FEATURE_NAMES = (*v0.FEATURE_NAMES, *V1_NAMES)
N_FEATURES = len(FEATURE_NAMES)

# ---- decision context ---------------------------------------------------------------
# A small tuple of what the player sees when choosing. Indexes into the fitted tables.
CONTEXT_SHAPE = (3, 3, 2, 2, 2, 2)   # intent, hp bucket, atk boosted, SE incoming, better bench, boss status
N_CONTEXTS = int(np.prod(CONTEXT_SHAPE))


def decision_context(battle) -> tuple:
    data, hero, boss, intent = battle.data, battle.active_hero, battle.boss, battle.intent
    cat = intent.category if intent is not None else ""
    i = 0 if cat == "saldiri" else 1 if cat == "agir" else 2
    hp = 0 if hero.hp_ratio < 0.5 else 1 if hero.hp_ratio <= 0.6 else 2
    atk = int(hero.stages["atk"] >= 2)
    incoming_type = intent.move_type if cat == "kabuk" and intent.move_type else boss.type
    here = data.type_multiplier(incoming_type, hero.type)
    se = int(here >= 2)
    better = int(any(not h.fainted and h is not hero and h.hp_ratio > 0.3
                     and data.type_multiplier(incoming_type, h.type) < here for h in battle.team))
    st = int(boss.status is not None)
    return (i, hp, atk, se, better, st)


def context_index(ctx) -> int:
    return int(np.ravel_multi_index(ctx, CONTEXT_SHAPE))


def action_class(data, action) -> int:
    if isinstance(action, Switch):
        return CLASSES.index("switch")
    if isinstance(action, Recharge):
        return CLASSES.index("attack")
    m = data.moves[action.move_id]
    if m.category == "koruma":
        return CLASSES.index("protect")
    if m.has("heal"):
        return CLASSES.index("heal")
    if any(e["kind"] == "stage" and e.get("target") == "self" and e["delta"] > 0 for e in m.effects) \
            and not m.is_damaging:
        return CLASSES.index("setup")
    if not m.is_damaging:
        return CLASSES.index("status")
    if m.category == "agir":
        return CLASSES.index("heavy")
    return CLASSES.index("attack")


# ---- fitted behaviour tables --------------------------------------------------------

@lru_cache(maxsize=4)
def _load_tables(path: str) -> np.ndarray:
    """log P(class | context, archetype), shape (archetypes, contexts, classes)."""
    raw = json.loads(Path(path).read_text())
    t = np.asarray(raw["log_prob"], dtype=np.float64)
    assert t.shape == (len(ARCHETYPES), N_CONTEXTS, NC), t.shape
    return t


def tables(path: Path | None = None) -> np.ndarray:
    return _load_tables(str(path or TABLES_PATH))


def fit_tables(counts: np.ndarray, prior_strength: float = 5.0) -> np.ndarray:
    """counts (archetypes, contexts, classes) -> smoothed log-probabilities. Each cell
    shrinks towards the archetype's overall class distribution, which itself is smoothed
    with add-one."""
    counts = np.asarray(counts, dtype=np.float64)
    marg = counts.sum(axis=1) + 1.0
    marg /= marg.sum(axis=1, keepdims=True)
    p = (counts + prior_strength * marg[:, None, :]) / (counts.sum(axis=2, keepdims=True) + prior_strength)
    return np.log(p)


def archetype_posteriors(battle, log_table: np.ndarray | None = None) -> tuple[np.ndarray, ...]:
    """Posterior over ARCHETYPES for each decay in POSTERIOR_DECAYS (uniform with no
    history), and the number of turns that carried a context."""
    lt = tables() if log_table is None else log_table
    logs = [np.zeros(len(ARCHETYPES)) for _ in POSTERIOR_DECAYS]
    n = 0
    for rec in battle.history:
        if rec.context is None:
            continue
        ll = lt[:, context_index(rec.context), action_class(battle.data, rec.player_action)]
        ll = np.maximum(ll - ll.max(), LOGLIK_FLOOR)
        for k, d in enumerate(POSTERIOR_DECAYS):
            logs[k] = d * logs[k] + ll
        n += 1
    out = []
    for lg in logs:
        e = np.exp(lg - lg.max())
        out.append(e / e.sum())
    return (*out, n)


def ngram_features(battle) -> np.ndarray:
    data, hist = battle.data, battle.history
    big = np.zeros((NC, NC))
    on_att = np.zeros(NC)
    on_oth = np.zeros(NC)
    uni = np.zeros(NC)
    w = 1.0
    classes = [action_class(data, r.player_action) for r in hist]
    for t in range(len(hist) - 1, -1, -1):
        c = classes[t]
        uni[c] += w
        if hist[t].intent.category in ("saldiri", "agir"):
            on_att[c] += w
        else:
            on_oth[c] += w
        if t > 0:
            big[classes[t - 1], c] += w
        w *= NGRAM_DECAY
    prior = (uni + 0.5) / (uni.sum() + 0.5 * NC)   # the decayed unigram as the smoothing prior
    last = classes[-1]
    nxt = (big[last] + prior) / (big[last].sum() + 1.0)
    att = (on_att + prior) / (on_att.sum() + 1.0)
    oth = (on_oth + prior) / (on_oth.sum() + 1.0)
    return np.concatenate([nxt, att, oth])


def features(battle, log_table: np.ndarray | None = None) -> np.ndarray:
    out = np.zeros(N_FEATURES, dtype=np.float32)
    out[:v0.N_FEATURES] = v0.features(battle)
    if not battle.history:
        # no evidence yet: uniform predictions / posteriors, so 'nothing seen' is explicit
        o = v0.N_FEATURES
        out[o:o + 3 * NC] = 1.0 / NC
        out[o + 3 * NC:o + 3 * NC + 2 * len(ARCHETYPES)] = 1.0 / len(ARCHETYPES)
        return out
    fast, slow, n = archetype_posteriors(battle, log_table)
    v1 = np.concatenate([ngram_features(battle), fast, slow, [min(1.0, n / 8)]])
    out[v0.N_FEATURES:] = v1
    return out
