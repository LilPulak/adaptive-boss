Ruleset 'durus'. 400 battles per opponent, Experiment 4 gate seeds and teams. Boss for gate A: Heavy.

## Gate A: identification

Per-turn argmax accuracy of the v1 posterior against the strategy that made the decision (%, turns ≥ 2; chance = 25%).

| Group | fast | slow | turns 1–2 (fast) | turns 3–5 (fast) | turns 6–10 (fast) | turns 11–20 (fast) | turns 21–100 (fast) |
|---|---|---|---|---|---|---|---|
| single | 97.5 | 98.0 | 75.0 | 99.9 | 99.0 | 99.4 | 99.9 |
| switching | 79.7 | 68.5 | 75.0 | 88.1 | 71.8 | 82.2 | 99.9 |
| mixed | 71.9 | 77.6 | 54.2 | 66.2 | 74.2 | 80.7 | 89.7 |
| held-out | 76.8 | 73.6 | 65.8 | 79.3 | 72.8 | 80.8 | 95.5 |
| all | 79.5 | 77.2 | 66.4 | 81.0 | 76.6 | 84.4 | 97.0 |

Confusion on the single archetypes, slow posterior (row = true, %):

| true \ predicted | supurucu | duvar | pivot | kontrol |
|---|---|---|---|---|
| supurucu | 100.0 | 0.0 | 0.0 | 0.0 |
| duvar | 0.0 | 97.4 | 0.0 | 2.6 |
| pivot | 0.0 | 0.0 | 100.0 | 0.0 |
| kontrol | 0.0 | 3.7 | 0.0 | 96.3 |

**Gate A: PASS** — single-archetype accuracy (slow): supurucu 100.0%, duvar 97.4%, pivot 100.0%, kontrol 96.3% (≥ 50% each required).

## Gate B: value of reading behaviour with v1

Player win rate (%), lower = stronger boss. Reference rows from results/exp4_profit.csv (same seeds and teams).

| Boss | supurucu | duvar | pivot | kontrol | switching | mixed | held-out | all |
|---|---|---|---|---|---|---|---|---|
| Always-yansitma | 0.2 | 99.2 | 62.0 | 21.5 | 49.6 | 43.4 | 47.7 | 46.7 |
| Reactive | 38.5 | 67.0 | 45.5 | 0.0 | 50.8 | 56.7 | 55.0 | 51.8 |
| PM1-fast | 38.5 | 26.5 | 31.2 | 0.2 | 36.5 | 44.7 | 43.1 | 39.0 |
| PM1-slow | 36.5 | 25.8 | 31.2 | 0.0 | 40.6 | 41.1 | 42.2 | 38.7 |
| Oracle | 0.2 | 28.0 | 31.2 | 0.0 | 22.5 | 26.0 | 26.7 | 23.6 |

| Group | best no-knowledge | PM1-fast: gain (pp) / share of Oracle gain | PM1-slow: gain (pp) / share of Oracle gain |
|---|---|---|---|
| single | Heavy 43.2 | +19.1 / 67% | +19.9 / 70% |
| switching | Heavy 49.0 | +12.5 / 47% | +8.4 / 32% |
| mixed | Always-yansitma 43.4 | -1.2 / -7% | +2.4 / 14% |
| held-out | Always-yansitma 47.7 | +4.5 / 22% | +5.5 / 26% |
| all | Always-yansitma 46.7 | +7.8 / 34% | +8.0 / 35% |

**Gate B: PASS** — best v1 reader PM1-slow gains +8.0 pp over Always-yansitma on all 28 opponents (≥ 5 required).
