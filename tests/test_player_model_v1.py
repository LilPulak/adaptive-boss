"""Player model v1: n-grams + archetype scores (battle_engine/player_model_v1.py)."""
import numpy as np

from battle_engine import player_model as v0
from battle_engine import player_model_v1 as pm1
from battle_engine.bots import SweeperBot, WallBot, with_common_moveset
from battle_engine.data import load_data
from battle_engine.envs import BossEnv, opponent_pool
from battle_engine.envs.boss_env import build_observation, observation_size
from battle_engine.models import Switch, UseMove
from battle_engine.policies import GreedyBoss
from training.exp3_checks import run_battle

from helpers import make_battle

DURUS = load_data("durus")


def test_tables_shape_and_normalised():
    t = pm1.tables()
    assert t.shape == (len(pm1.ARCHETYPES), pm1.N_CONTEXTS, pm1.NC)
    np.testing.assert_allclose(np.exp(t).sum(axis=2), 1.0, atol=1e-3)


def test_engine_records_the_decision_context():
    b = make_battle(team=("kor", "dalga"), boss_actions=[UseMove("yanki_vurusu")] * 3)
    b.begin_turn()
    expected = pm1.decision_context(b)
    b.play_turn(UseMove(b.active_hero.moves[0]))
    assert b.history[-1].context == expected
    assert expected[0] == 0          # yanki_vurusu telegraphs a normal attack


def test_action_classes():
    d = load_data()
    assert pm1.CLASSES[pm1.action_class(d, Switch(1))] == "switch"
    assert pm1.CLASSES[pm1.action_class(d, UseMove("guc_topla"))] == "setup"
    assert pm1.CLASSES[pm1.action_class(d, UseMove("kalkan"))] == "protect"
    assert pm1.CLASSES[pm1.action_class(d, UseMove("sifa_isigi"))] == "heal"
    assert pm1.CLASSES[pm1.action_class(d, UseMove("toksin"))] == "status"


def test_features_without_history_are_uniform_and_start_with_v0():
    b = make_battle()
    f = pm1.features(b)
    assert f.shape == (pm1.N_FEATURES,) and f.dtype == np.float32
    assert not f[:v0.N_FEATURES].any()
    o = v0.N_FEATURES
    np.testing.assert_allclose(f[o:o + 3 * pm1.NC], 1 / pm1.NC)
    np.testing.assert_allclose(f[o + 3 * pm1.NC:-1], 1 / len(pm1.ARCHETYPES))
    assert f[-1] == 0


def _played(bot_cls, seed):
    player = with_common_moveset(bot_cls())
    rec = []
    run_battle(GreedyBoss(), player, seed, DURUS, on_player_action=lambda b, a: rec.append(b))
    return rec[0]


def test_posterior_names_single_archetypes():
    for cls, name in ((SweeperBot, "supurucu"), (WallBot, "duvar")):
        b = _played(cls, 123)
        fast, slow, n = pm1.archetype_posteriors(b)
        assert n == len(b.history) > 1
        assert pm1.ARCHETYPES[int(np.argmax(slow))] == name
        f = pm1.features(b)
        np.testing.assert_allclose(f[:v0.N_FEATURES], v0.features(b))
        for block in (f[o:o + k] for o, k in ((v0.N_FEATURES + i * pm1.NC, pm1.NC) for i in range(3))):
            assert abs(block.sum() - 1) < 1e-5


def test_env_v1_observation():
    env = BossEnv(opponent_pool("train3"), data=DURUS, use_player_model=True, player_model_version="v1")
    base = observation_size(DURUS)
    assert env.observation_space.shape == (base - v0.N_FEATURES + pm1.N_FEATURES,)
    obs, _ = env.reset(seed=0)
    for _ in range(5):
        obs, *_ , info = env.step(int(np.flatnonzero(env.action_masks())[0]))
        if env.battle.over:
            break
    assert env.observation_space.contains(obs)
    rebuilt = build_observation(env.battle, DURUS, player_model_version="v1")
    np.testing.assert_array_equal(obs, rebuilt)


def test_v0_observation_unchanged_by_default():
    env = BossEnv(opponent_pool("train3"), data=DURUS, use_player_model=False)
    assert env.observation_space.shape == (observation_size(DURUS),)
