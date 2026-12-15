// node --test web/tests/guide.test.js (no npm dependencies)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../src/engine.js");
const G = require("../src/guide-data.js");
const data = E.loadData(require("../game_data.json"));

test("all 225 matchups appear once on each side, in the correct direction", () => {
  assert.equal(data.types.length, 15);
  for (const type of data.types) {
    const {attack, defense} = G.matchups(data, type);
    for (const [side, groups] of Object.entries({attack, defense})) {
      const all = [];
      for (const [group, multiplier] of Object.entries({strong: 2, weak: 0.5, immune: 0, neutral: 1})) {
        for (const other of groups[group]) {
          const pair = side === "attack" ? [type, other] : [other, type];
          assert.equal(data.type_multiplier(...pair), multiplier, pair.join(" → "));
          all.push(other);
        }
      }
      assert.deepEqual(all.sort(), [...data.types].sort(), type + " / " + side);
    }
  }
  assert.ok(G.matchups(data, "ates").attack.strong.includes("doga"));
  assert.ok(G.matchups(data, "ates").attack.weak.includes("su"));
  assert.ok(G.matchups(data, "toprak").defense.immune.includes("simsek"));
  assert.ok(G.matchups(data, "simsek").defense.strong.includes("toprak"));
});

test("glossary covers the engine's reactions, statuses, marks and stances", () => {
  for (const [rows, names] of [[G.combos, E.REACTION_NAMES], [G.statuses, E.STATUS_NAMES],
    [G.stances, E.STANCE_NAMES], [G.marks, {islak: "Islak", kok: "Kök", golge: "Gölge"}]]) {
    assert.deepEqual(rows.map(row => row.id).sort(), Object.keys(names).sort());
    for (const row of rows) {
      assert.equal(row.name, names[row.id]);
      assert.ok(row.short.trim() && row.detail.trim(), row.id);
    }
  }
});

test("each advertised combo actually fires on a non-immune target", () => {
  for (const {id, setup, type} of G.combos) {
    const battle = new E.Battle(["kor"], {data, seed: 42});
    const target = battle.boss;
    target.type = "ates"; // no immunity to any finisher in this ruleset
    if (setup in E.STATUS_NAMES) target.status = setup;
    else target.marks[setup] = 2;
    battle._attack("player", battle.active_hero, target, {...data.moves.kivilcim, type});
    const reactions = battle.events.filter(e => e.k === "reaction").map(e => e.name);
    assert.deepEqual(reactions, [E.REACTION_NAMES[id]], setup + " + " + type);
  }
});
