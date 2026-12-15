// JS engine + boss brain vs the Python engine.
//   python -m web.tests.make_traces --model models/exp4_v1_s0.zip --pm v1 --out /tmp/traces.json
//   python -m web.export_policy models/exp4_v1_s0.zip --pm v1 --out /tmp/policy.json
//   node web/tests/parity.test.js /tmp/traces.json /tmp/policy.json
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("../src/engine.js");
const B = require("../src/brain.js");

const dataDir = path.join(__dirname, "..", "..", "battle_engine", "data");
const rd = (f) => JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"));
const data = E.loadData({ types: rd("types.json"), characters: rd("characters.json"), moves: rd("moves.json"), boss: rd("boss_durus.json") });

const traces = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const spec = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const policy = new B.Policy(spec);

// RNG sanity against CPython values for random.Random(42)
{
  const r = new E.PyRandom(42);
  const got = [r.random(), r.random(), r.randint(2, 4), r.uniform(0.9, 1.0)];
  const want = JSON.parse(process.env.PYRAND || "null");
  if (want) for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) { console.error("rng mismatch", got, want); process.exit(1); }
}

let failures = 0, obsMax = 0, v2Max = 0, bossSteps = 0, policyAgree = 0, greedyAgree = 0, greedySteps = 0;
const fail = (msg) => { failures++; if (failures < 15) console.error(msg); };
const keyOf = (a) => E.A.key(a);
const parse = (k, legal) => legal.find((a) => keyOf(a) === k);

for (const [bi, tr] of traces.entries()) {
  const steps = tr.steps.slice();
  let ok = true;
  const greedy = new E.GreedyBoss();
  const bossPolicy = {
    choose(b, legal) {
      const s = steps.shift();
      if (!s || s.who !== "boss") throw new Error(`battle ${bi}: expected a boss step`);
      const obs = B.buildObservation(b, { pm: spec.player_model, table: spec.table, turn: b.turn - 1 });
      if (obs.length !== s.obs.length) fail(`battle ${bi} turn ${b.turn}: obs size ${obs.length} vs ${s.obs.length}`);
      for (let i = 0; i < obs.length; i++) {
        const d = Math.abs(obs[i] - s.obs[i]);
        obsMax = Math.max(obsMax, d);
        if (d > 1e-6) { fail(`battle ${bi} turn ${b.turn}: obs[${i}] ${obs[i]} vs ${s.obs[i]}`); ok = false; break; }
      }
      const v2 = B.v2features(b, spec.table).slice(-10);
      for (let i = 0; i < 10; i++) v2Max = Math.max(v2Max, Math.abs(v2[i] - s.v2[i]));
      bossSteps++;
      if (tr.boss === "trained") {
        const a = policy.choose(b, legal);
        if (keyOf(a) === s.a) policyAgree++;
        else fail(`battle ${bi} turn ${b.turn}: policy ${keyOf(a)} vs python ${s.a}`);
      } else {
        greedySteps++;
        const a = greedy.choose(b, legal);
        if (keyOf(a) === s.a) greedyAgree++;
        else fail(`battle ${bi} turn ${b.turn}: greedy ${keyOf(a)} vs python ${s.a}`);
      }
      return parse(s.a, legal);
    },
  };
  const b = new E.Battle(tr.team, { seed: tr.seed, data, boss_policy: bossPolicy, movesets: tr.movesets || undefined });
  try {
    while (!b.over && b.turn < 100) {
      b.begin_turn();
      const s = steps.shift();
      if (s.who !== "player") throw new Error("expected player step");
      const legal = b.player_legal_actions();
      if (s.draw === "randint") b.rng.randint(4, 12);
      if (s.draw === "random") b.rng.random();
      let a;
      if (s.rand) { a = b.rng.choice(legal); if (keyOf(a) !== s.a) throw new Error(`random player drew ${keyOf(a)} vs ${s.a}`); }
      else a = parse(s.a, legal);
      if (!a) throw new Error(`illegal replayed player action ${s.a}`);
      b.play_turn(a);
      while (b.awaiting_replacement && !b.over) {
        const r = steps.shift();
        b.replace(r.i);
      }
    }
  } catch (e) { fail(`battle ${bi}: ${e.message}`); ok = false; }
  if (b.log.length !== tr.log.length) { fail(`battle ${bi}: log length ${b.log.length} vs ${tr.log.length}`); ok = false; }
  for (let i = 0; i < Math.min(b.log.length, tr.log.length); i++) {
    if (b.log[i] !== tr.log[i]) { fail(`battle ${bi} log[${i}]:\n  js: ${b.log[i]}\n  py: ${tr.log[i]}`); ok = false; break; }
  }
  if (b.winner !== tr.winner) { fail(`battle ${bi}: winner ${b.winner} vs ${tr.winner}`); ok = false; }
}
console.log(`${traces.length} battles, ${bossSteps} boss decisions; max |obs diff| ${obsMax.toExponential(2)}, ` +
  `max |v2 diff| ${v2Max.toExponential(2)}; policy agrees ${policyAgree}/${bossSteps - greedySteps}, greedy ${greedyAgree}/${greedySteps}`);
if (failures || v2Max > 1e-6) { console.error(`FAIL (${failures} failures)`); process.exit(1); }
console.log("PASS");
