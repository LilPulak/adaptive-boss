RL-v1 (5 seeds), player win rate %, 200 battles per opponent, ruleset 'durus'. One part of the player-model block replaced at evaluation time (see training/pm1_control.py). Higher = the model lost something it used.

| Condition | single | switching | mixed | held-out | all 28 | Δ all vs none (pp) |
|---|---|---|---|---|---|---|
| none | 15.0 | 31.5 | 24.7 | 28.3 | 26.3±0.6 | +0.0 |
| arch | 18.5 | 33.7 | 26.4 | 28.6 | 28.0±1.1 | +1.7 |
| ngram | 15.8 | 31.6 | 24.7 | 28.4 | 26.5±0.9 | +0.2 |
| all_v1 | 21.0 | 34.2 | 26.8 | 28.9 | 28.7±0.9 | +2.4 |
| v0 | 20.4 | 35.4 | 29.3 | 33.5 | 31.0±1.6 | +4.7 |
