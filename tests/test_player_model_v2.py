"""Player model v2: v1 + switch detection (battle_engine/player_model_v2.py)."""
import numpy as np

from battle_engine import player_model_v1 as pm1
from battle_engine import player_model_v2 as pm2
from battle_engine.bots import SwitchingBot, with_common_moveset
from battle_engine.data import load_data
from battle_engine.envs import BossEnv, opponent_pool
from battle_engine.envs.boss_env import observation_size
from battle_engine.policies import GreedyBoss
from training.exp3_checks import run_battle

from helpers import make_battle

DURUS = load_data("durus")


def test_features_extend_v1_and_start_neutral():
    b = make_battle()
    f = pm2.features(b)
    assert f.shape == (pm2.N_FEATURES,) == (pm1.N_FEATURES + 10,)
    np.testing.assert_array_equal(f[:pm1.N_FEATURES], pm1.features(b))
    tail = f[pm1.N_FEATURES:]
    np.testing.assert_allclose(tail[:8], 0.25)      # filter and mixture uniform
    assert tail[8] == 0 and tail[9] == 0


def test_filter_is_a_distribution_and_follows_a_switch():
    seen = []
    player = with_common_moveset(SwitchingBot("duvar", "supurucu"))
    run_battle(GreedyBoss(), player, 7, DURUS,
               on_player_action=lambda b, a: seen.append((b.turn, pm2.switch_filter(b))))
    for _, f in seen:
        assert abs(f["post"].sum() - 1) < 1e-9 and abs(f["mix"].sum() - 1) < 1e-9
    before = [f for t, f in seen if 3 <= t < player.switch_turn]
    if before:   # Wall is recognised before the switch
        assert pm2.ARCHETYPES[int(np.argmax(before[-1]["post"]))] == "duvar"


def test_v2_block_stays_in_observation_range():
    env = BossEnv(opponent_pool("train3"), data=DURUS, player_model_version="v2")
    assert env.observation_space.shape == (observation_size(DURUS, False, "v2"),)
    obs, _ = env.reset(seed=1)
    for _ in range(30):
        obs, _, term, trunc, _ = env.step(int(np.flatnonzero(env.action_masks())[0]))
        assert obs.min() >= -1 and obs.max() <= 1
        if term or trunc:
            break
