// node --test web/tests/recap.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
global.Engine = require("../src/engine");
global.Brain = require("../src/brain");
require("../src/levels");
require("../src/recap");

const data = Engine.loadData(require("../game_data.json"));
const policy = new Brain.Policy(require("../boss_policy.json"));
const final = Levels.LEVELS.at(-1);

function finish() {
  const battle = new Engine.Battle(["kor", "dalga", "filiz"], { data, seed: 1, boss_policy: policy });
  battle.boss.hp = 1;
  battle.begin_turn();
  battle.play_turn(Engine.A.move("kivilcim"));
  assert.equal(battle.winner, "player");
  return battle;
}

test("only a completed final victory produces a summary", () => {
  const battle = finish();
  for (const lesson of Levels.LEVELS.slice(0, -1)) {
    assert.equal(YankiRecap.summarize(lesson, battle, "pivot"), null);
  }
  assert.equal(YankiRecap.summarize(final, battle, "unknown"), null);
  battle.boss.hp = 1;
  assert.equal(YankiRecap.summarize(final, battle, "pivot"), null);
  battle.boss.hp = 0;
  for (const winner of ["boss", null]) {
    battle.winner = winner;
    assert.equal(YankiRecap.summarize(final, battle, "pivot"), null);
  }
});

test("summaries contain categories, not raw moves or per-turn context", () => {
  const battle = finish();
  battle.history.push({ player_action: Engine.A.sw(1) }, { player_action: Engine.A.recharge() });
  battle.turn = 3;
  assert.deepEqual(YankiRecap.summarize(final, battle, "pivot"), {
    version: 1, boss: "yanki", winner: "player", team: ["kor", "dalga", "filiz"],
    turns: 3, style: "pivot",
    counts: { hafif: 1, normal: 0, hizli: 0, agir: 0, destek: 0, kontrol: 0, koruma: 0, swap: 1, recharge: 1 },
  });
  battle.history[0].player_action = Engine.A.move("unknown");
  assert.equal(YankiRecap.summarize(final, battle, "pivot"), null);
});
