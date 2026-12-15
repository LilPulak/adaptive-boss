Ruleset 'durus'. 400 battles per opponent, Experiment 4 gate seeds and teams. Boss for gate A: Heavy.

## Gate A: switch detection

Argmax accuracy against the strategy that made the decision (%, turns ≥ 2).

| Group | v1 fast | v1 slow | v2 filter |
|---|---|---|---|
| single | 97.5 | 98.0 | 97.7 |
| switching | 79.7 | 68.5 | 84.2 |
| mixed | 71.9 | 77.6 | 66.1 |
| held-out | 76.8 | 73.6 | 76.0 |
| all | 79.5 | 77.2 | 78.9 |

Switching bots (train and held-out): accuracy k turns after the switch (k = 0 is the first decision made by B).

| k | n | v1 fast | v1 slow | v2 filter |
|---|---|---|---|---|
| 0 | 3771 | 0.2 | 0.0 | 0.2 |
| 1 | 3543 | 13.0 | 2.5 | 59.5 |
| 2 | 3183 | 58.3 | 8.2 | 76.2 |
| 3 | 2742 | 81.8 | 22.9 | 87.5 |
| 4 | 2234 | 90.4 | 44.2 | 92.1 |
| 5 | 1802 | 95.2 | 63.5 | 95.9 |
| 6 | 1431 | 96.9 | 77.1 | 97.3 |

**Gate A: PASS** — k = 1..4 after a switch: filter 78.8% vs best v1 60.9% (+17.9 pp, ≥ 5 required); single archetypes: filter 97.7% vs best v1 98.0% (≥ −2 pp required).

## Gate B: value of the filter for a scripted boss (reported)

Player win rate (%), lower = stronger boss.

| Boss | single | switching | mixed | held-out | all |
|---|---|---|---|---|---|
| Always-yansitma | 45.8 | 49.6 | 43.4 | 47.7 | 46.7 |
| PM1-slow | 23.4 | 40.6 | 41.1 | 42.2 | 38.7 |
| PM1-fast | 24.1 | 36.5 | 44.7 | 43.1 | 39.0 |
| PM2-filter | 23.9 | 34.2 | 45.8 | 43.2 | 38.6 |
| Oracle | 14.9 | 22.5 | 26.0 | 26.7 | 23.6 |
