// Optional: install Playwright and its Chromium browser, then run
// node --test web/tests/browser.test.js (or set CHROMIUM_PATH to a Chromium binary).
// All requests are intercepted. No server, GitHub credentials or player data needed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const {chromium} = require("playwright");

const origin = "https://game.test";
let browser;
test.before(async () => { browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH}); });
test.after(async () => { await browser?.close(); });

async function open(t, width, sharing = false) {
  const page = await browser.newPage({viewport: {width, height: 720}, reducedMotion: "reduce"});
  const errors = [], requests = [];
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", err => errors.push(err.message));
  await page.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin && url.pathname === "/api/yanki-wins" && req.method() === "POST") {
      requests.push(req.postDataJSON());
      const stored = requests.length > 1;
      return route.fulfill({status: stored ? 201 : 503, json: {stored}});
    }
    if (url.origin === origin && req.method() === "GET" && /^\/(index\.html|[\w-]+\.json|src\/[\w.-]+)$/.test(url.pathname)) {
      return route.fulfill({path: path.join(__dirname, "..", url.pathname)});
    }
    if (!(req.resourceType() === "stylesheet" && url.host === "fonts.googleapis.com")) errors.push(req.url());
    return route.abort();
  });
  await page.addInitScript(() => localStorage.setItem("yanki-progress", "6"));
  await page.goto(origin + "/index.html");
  await page.waitForSelector("#lv-0");
  await page.evaluate(enabled => {
    // Capture a reference only in this test's isolated page, not in shipped code.
    const begin = Engine.Battle.prototype.begin_turn;
    Engine.Battle.prototype.begin_turn = function () {
      window.testBattle = this;
      return begin.call(this);
    };
    if (enabled) {
      const meta = document.createElement("meta");
      meta.name = "yanki-wins";
      meta.content = "enabled";
      document.head.append(meta);
    }
  }, sharing);
  return {page, requests};
}

for (const width of [360, 1280]) test("guide is readable and leaves the turn intact at " + width, async t => {
  const {page, requests} = await open(t, width);
  await page.click("#openGuide");
  assert.equal(await page.locator("#guideType option").count(), 15);
  await page.click("#guideClose");
  await page.click("#lv-0");
  await page.click("#start");
  const snapshot = () => page.evaluate(() => JSON.stringify(testBattle, (key, val) =>
    key === "data" || key === "boss_policy" ? undefined : val));
  const start = await snapshot();
  await page.click("#battleGuide");
  assert.ok(await page.getByRole("dialog", {name: "Savaş rehberi"}).isVisible());
  assert.equal(await page.inputValue("#guideType"), "ates");
  assert.match(await page.innerText(".guide-now"), /×2/);
  await page.selectOption("#guideType", "toprak");
  assert.match(await page.innerText("#guideRelations"), /Şimşek/);
  for (const [tab, text] of [["combos", /Elektroşok/], ["effects", /Kafa Karışık/], ["rules", /enerji/i]]) {
    await page.click('[data-section="' + tab + '"]');
    assert.match(await page.innerText("#guideContent"), text);
    assert.ok(await page.locator("#guideContent").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  }
  await page.keyboard.press("Escape");
  await page.waitForSelector("#guide", {state: "hidden"});
  assert.equal(await page.evaluate(() => document.activeElement.id), "battleGuide");
  assert.equal(await snapshot(), start);
  await page.click("#m-kivilcim");
  await page.waitForFunction(() => testBattle.turn === 2);
  assert.deepEqual(requests, []);
});

// Make the next legal move decisive; leave turn resolution and the result UI untouched.
async function finish(page, win) {
  await page.evaluate(won => {
    const b = testBattle;
    b._boss_action = Engine.A.move("yanki_vurusu");
    if (won) b.boss.hp = 1;
    else b.team.forEach((hero, i) => { hero.hp = i ? 0 : 1; });
  }, win);
  await page.click("#m-kivilcim");
  await page.waitForSelector("#again");
  assert.equal(await page.evaluate(() => testBattle.winner), win ? "player" : "boss");
}

test("only a final win offers sharing; consent is per win and retries reuse IDs", async t => {
  const {page, requests} = await open(t, 360, true);
  await page.click("#lv-0");
  await page.click("#start");
  await finish(page, true);
  assert.equal(await page.locator(".win-recap").count(), 0);
  await page.click("#back");
  await page.click("#lv-6");
  for (const id of ["kor", "dalga", "volt"]) await page.click("#c-" + id);
  await page.click("#start");
  await finish(page, false);
  assert.equal(await page.locator(".win-recap").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("yanki-wins-v1")), null);
  await page.click("#again");
  await finish(page, true);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("yanki-wins-v1")).length), 1);
  assert.equal(await page.evaluate(() => localStorage.getItem("yanki-player-v1")), null);
  assert.deepEqual(requests, []);
  await page.click(".win-share");
  await page.waitForSelector(".win-share:enabled");
  assert.equal(requests.length, 1);
  const {playerId, runId, style, ...rest} = requests[0];
  assert.match(playerId, /^[0-9a-f]{32}$/);
  assert.match(runId, /^[0-9a-f]{32}$/);
  assert.match(style, /^(supurucu|duvar|pivot|kontrol)$/);
  assert.deepEqual(rest, {consent: true, version: 1, boss: "yanki", winner: "player",
    team: ["kor", "dalga", "volt"], turns: 1, counts: {hafif: 1, normal: 0, hizli: 0, agir: 0,
      destek: 0, kontrol: 0, koruma: 0, swap: 0, recharge: 0}});
  await page.click(".win-share");
  await page.locator(".win-status").filter({hasText: /kaydedildi/}).waitFor();
  assert.deepEqual(requests, [requests[0], requests[0]]);
  await page.click("#again");
  await finish(page, true);
  assert.equal(requests.length, 2);
  assert.ok(await page.locator(".win-share").isEnabled());
});

test("the default static build keeps even a final win local", async t => {
  const {page, requests} = await open(t, 360);
  await page.click("#lv-6");
  for (const id of ["kor", "dalga", "volt"]) await page.click("#c-" + id);
  await page.click("#start");
  await finish(page, true);
  assert.ok(await page.locator(".win-recap").isVisible());
  assert.equal(await page.locator(".win-share").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("yanki-player-v1")), null);
  assert.deepEqual(requests, []);
});
