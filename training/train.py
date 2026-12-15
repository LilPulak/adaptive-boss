"""Train the boss with MaskablePPO (sb3-contrib) in BossEnv.

    python -m training.train --player-model on --seed 0 --steps 1000000 --out pm_on_s0

Experiment 2 (non-stationary opponents): --variant off|on|oracle trains on the TRAIN pool
(--pool train) and the periodic evaluation also covers the HELD-OUT pool:

    python -m training.train --variant oracle --seed 0      # -> models/exp2_oracle_s0.zip

Experiment 3 (common-moveset opponents): --exp3 --variant off|oracle trains on TRAIN3:

    python -m training.train --exp3 --variant oracle --seed 0   # -> models/exp3_oracle_s0.zip

Player model v1 (stance rules, TRAIN3): --exp4 --variant v1 sees the v1 player model
(player_model_v1: v0 + n-grams + archetype scores) and no oracle:

    python -m training.train --exp4 --variant v1 --seed 0      # -> models/exp4_v1_s0.zip

Player model v2 (v1 + switch detection, player_model_v2):

    python -m training.train --exp4 --variant v2 --seed 0      # -> models/exp4_v2_s0.zip

Writes:
    models/<out>.zip            final policy
    runs/<out>/                 TensorBoard logs
    results/curves/<out>.csv    periodic evaluation (every --eval-every steps, and at step 0)
"""
from __future__ import annotations

import argparse
import csv
import os
import time
from pathlib import Path

import numpy as np
import torch
from sb3_contrib import MaskablePPO
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv

from battle_engine.data import load_data
from battle_engine.envs import BossEnv, default_opponents, opponent_pool

ROOT = Path(__file__).resolve().parent.parent

HYPERPARAMS = dict(
    learning_rate=3e-4,
    n_steps=1024,          # per env
    batch_size=2048,
    n_epochs=10,
    gamma=0.99,
    gae_lambda=0.95,
    ent_coef=0.01,
    clip_range=0.2,
    policy_kwargs=dict(net_arch=[256, 256]),
)

EVAL_SEED_BASE = 1_000_000  # evaluation battles use seeds never drawn on purpose in training


def make_env(use_player_model: bool, seed: int, rank: int, pool: str = "default",
             use_oracle: bool = False, ruleset: str = "base", pm_version: str = "v0"):
    def _init():
        # BossEnv directly (not gym.make) so action_masks() stays reachable.
        env = Monitor(BossEnv(opponent_pool(pool), use_player_model=use_player_model,
                              use_oracle=use_oracle, data=load_data(ruleset),
                              player_model_version=pm_version))
        env.reset(seed=seed * 1000 + rank)
        return env
    return _init


def evaluate_policy(model, use_player_model: bool, n_per_opponent: int = 50,
                    opponents=None, seed_base: int = EVAL_SEED_BASE, deterministic: bool = True,
                    pool=None, use_oracle: bool = False, ruleset: str = "base",
                    pm_version: str = "v0"):
    """Deterministic, masked play against each opponent. Returns a list of dict rows.
    `pool` is a list of Opponent (default: the default pool); `opponents` names a subset."""
    pool = pool or default_opponents()
    env = BossEnv(pool, use_player_model=use_player_model, use_oracle=use_oracle,
                  data=load_data(ruleset), player_model_version=pm_version)
    opponents = opponents or [o.name for o in pool]
    rows = []
    for name in opponents:
        boss_wins = player_wins = 0
        turns, returns = [], []
        for i in range(n_per_opponent):
            obs, _ = env.reset(seed=seed_base + i, options={"opponent": name})
            ret, done = 0.0, False
            while not done:
                action, _ = model.predict(obs, action_masks=env.action_masks(),
                                          deterministic=deterministic)
                obs, r, term, trunc, info = env.step(int(action))
                ret += r
                done = term or trunc
            boss_wins += info["winner"] == "boss"
            player_wins += info["winner"] == "player"
            turns.append(info["turn"])
            returns.append(ret)
        rows.append(dict(opponent=name, n=n_per_opponent,
                         boss_win=boss_wins / n_per_opponent,
                         player_win=player_wins / n_per_opponent,
                         mean_turns=float(np.mean(turns)), mean_return=float(np.mean(returns))))
    return rows


class Checkpoint(BaseCallback):
    """Saves the model every `every` steps so a run cut off by a machine restart can resume
    (--resume). A resumed run continues the same model and optimiser state, but the env and
    sampling RNG streams restart, so it is not bit-identical to an uninterrupted run."""

    def __init__(self, every: int, path: Path):
        super().__init__()
        self.every, self.path = every, path
        self.next_at = every

    def _on_training_start(self):
        self.next_at = (self.num_timesteps // self.every + 1) * self.every

    def _on_step(self) -> bool:
        if self.num_timesteps >= self.next_at:
            self.model.save(self.path)
            self.next_at += self.every
        return True


class PeriodicEval(BaseCallback):
    def __init__(self, every: int, n_per_opponent: int, use_player_model: bool, csv_path: Path,
                 pool=None, use_oracle: bool = False, groups=None, ruleset: str = "base",
                 pm_version: str = "v0"):
        super().__init__()
        self.ruleset = ruleset
        self.pm_version = pm_version
        self.every, self.n = every, n_per_opponent
        self.use_player_model = use_player_model
        self.pool, self.use_oracle = pool, use_oracle
        self.groups = groups or {}     # opponent name -> group label (for the printout)
        self.csv_path = csv_path
        self.next_at = 0
        self.t0 = time.time()

    def _run(self):
        rows = evaluate_policy(self.model, self.use_player_model, self.n, pool=self.pool,
                               use_oracle=self.use_oracle, ruleset=self.ruleset,
                               pm_version=self.pm_version)
        for r in rows:
            r["group"] = self.groups.get(r["opponent"], "")
        new = not self.csv_path.exists()
        with open(self.csv_path, "a", newline="") as f:
            w = csv.DictWriter(f, fieldnames=["step", *rows[0].keys()])
            if new:
                w.writeheader()
            for r in rows:
                w.writerow({"step": self.num_timesteps, **r})
        mean_boss = np.mean([r["boss_win"] for r in rows])
        self.logger.record("eval/boss_win_mean", mean_boss)
        for r in rows:
            self.logger.record(f"eval_boss_win/{r['opponent']}", r["boss_win"])
        by_group = ""
        if self.groups:
            gs = sorted({r["group"] for r in rows})
            by_group = "  " + " ".join(
                f"{g}={100 * np.mean([r['boss_win'] for r in rows if r['group'] == g]):5.1f}%" for g in gs)
        print(f"[eval] step={self.num_timesteps:>8d}  boss win (mean over opponents)="
              f"{100 * mean_boss:5.1f}%{by_group}  elapsed={time.time() - self.t0:6.0f}s", flush=True)

    def _on_training_start(self):
        if self.num_timesteps > 0:          # resumed from a checkpoint: keep the curve so far
            self.next_at = (self.num_timesteps // self.every + 1) * self.every
            return
        if self.csv_path.exists():
            self.csv_path.unlink()
        self._run()
        self.next_at = self.every

    def _on_step(self) -> bool:
        if self.num_timesteps >= self.next_at:
            self._run()
            self.next_at += self.every
        return True


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--player-model", choices=("on", "off"), default="on")
    ap.add_argument("--variant", choices=("off", "on", "oracle", "v1", "v2"), default=None,
                    help="Experiment 2: off / on (player model) / oracle (player model + true "
                         "opponent strategy). Implies --pool train; overrides --player-model.")
    ap.add_argument("--exp3", action="store_true",
                    help="Experiment 3: --variant off|oracle on the TRAIN3 pool (common-moveset "
                         "bots). Both variants get zeros for the player model, so oracle - off "
                         "isolates the oracle input. -> models/exp3_<variant>_s<seed>.zip")
    ap.add_argument("--exp4", action="store_true",
                    help="Experiment 4: as --exp3 but with the stance rules (ruleset 'durus') "
                         "-> models/exp4_<variant>_s<seed>.zip. --variant v1: the v1 player "
                         "model instead of zeros, no oracle. --variant on: the v0 player model only (control).")
    ap.add_argument("--pool", choices=("default", "train", "train3"), default=None)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--steps", type=int, default=1_000_000)
    ap.add_argument("--out", default=None, help="run name (default pm_<on|off>_s<seed>)")
    ap.add_argument("--n-envs", type=int, default=min(os.cpu_count() or 1, 8))
    ap.add_argument("--eval-every", type=int, default=100_000)
    ap.add_argument("--eval-n", type=int, default=50, help="battles per opponent per evaluation")
    ap.add_argument("--resume", action="store_true",
                    help="continue from models/ckpt_<name>.zip if it exists (saved every --eval-every steps)")
    args = ap.parse_args()

    use_oracle = args.variant == "oracle"
    ruleset = "durus" if args.exp4 else "base"
    pm_version = "v0"
    if args.variant in ("v1", "v2") and not args.exp4:
        ap.error(f"--variant {args.variant} needs --exp4")
    if args.variant == "on" and args.exp3:
        ap.error("--exp3 needs --variant off or oracle")
    if args.exp3 or args.exp4:
        if args.variant not in ("off", "oracle", "v1", "v2", "on"):
            ap.error("--exp3/--exp4 need --variant off or oracle (or v1/on with --exp4)")
        use_pm = args.variant in ("v1", "v2", "on")       # on = the v0 block only (v1 control)
        pm_version = args.variant if args.variant in ("v1", "v2") else "v0"
        pool = args.pool or "train3"
        name = args.out or f"{'exp4' if args.exp4 else 'exp3'}_{args.variant}_s{args.seed}"
    elif args.variant:
        use_pm = args.variant in ("on", "oracle")
        pool = args.pool or "train"
        name = args.out or f"exp2_{args.variant}_s{args.seed}"
    else:
        use_pm = args.player_model == "on"
        pool = args.pool or "default"
        name = args.out or f"pm_{args.player_model}_s{args.seed}"
    eval_pool, groups = opponent_pool(pool), {}
    if pool == "train":   # also track the held-out opponents during training
        eval_pool = eval_pool + opponent_pool("heldout")
        from training.evaluate import group_of
        groups = {o.name: group_of(o.name) for o in eval_pool}
    if pool == "train3":
        eval_pool = eval_pool + opponent_pool("heldout3")
        from training.evaluate import group_of3
        groups = {o.name: group_of3(o.name) for o in eval_pool}
    for d in ("models", "runs", "results/curves"):
        (ROOT / d).mkdir(parents=True, exist_ok=True)

    torch.set_num_threads(1)
    fns = [make_env(use_pm, args.seed, i, pool, use_oracle, ruleset, pm_version) for i in range(args.n_envs)]
    venv = SubprocVecEnv(fns, start_method="fork") if args.n_envs > 1 else DummyVecEnv(fns)

    ckpt = ROOT / "models" / f"ckpt_{name}.zip"
    if args.resume and ckpt.exists():
        model = MaskablePPO.load(ckpt, env=venv, device="cpu", tensorboard_log=str(ROOT / "runs"))
        print(f"resumed {name} at step {model.num_timesteps}", flush=True)
    else:
        model = MaskablePPO("MlpPolicy", venv, seed=args.seed, verbose=0, device="cpu",
                            tensorboard_log=str(ROOT / "runs"), **HYPERPARAMS)
    cb = PeriodicEval(args.eval_every, args.eval_n, use_pm, ROOT / "results/curves" / f"{name}.csv",
                      pool=eval_pool, use_oracle=use_oracle, groups=groups, ruleset=ruleset,
                      pm_version=pm_version)
    t0 = time.time()
    remaining = args.steps - model.num_timesteps
    model.learn(total_timesteps=remaining, callback=[cb, Checkpoint(args.eval_every, ckpt)], tb_log_name=name,
                reset_num_timesteps=model.num_timesteps == 0)
    model.save(ROOT / "models" / f"{name}.zip")
    ckpt.unlink(missing_ok=True)
    venv.close()
    dt = time.time() - t0
    print(f"done: {name}  {model.num_timesteps} steps in {dt:.0f}s ({model.num_timesteps / dt:.0f} steps/s)")


if __name__ == "__main__":
    main()
