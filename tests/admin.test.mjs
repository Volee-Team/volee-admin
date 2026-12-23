// Runs the real page in a browser against a fake database. Every request to
// Supabase is answered here, so nothing can reach production.
//   npm install --no-save playwright && npx playwright install chromium
//   node tests/admin.test.mjs
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import assert from "node:assert/strict";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("..", import.meta.url).pathname;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, "http://x").pathname);
  try {
    const body = await readFile(join(ROOT, path === "/" ? "index.html" : path));
    res.writeHead(200, { "content-type": TYPES[extname(path === "/" ? ".html" : path)] ?? "text/html" }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const URL_ = `http://127.0.0.1:${server.address().port}/`;

const UID = "00000000-0000-4000-8000-000000000001";
const USER = { id: UID, email: "admin@example.test", aud: "authenticated", role: "authenticated" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 3600;
const SESSION = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: UID, exp })}.c2ln`, refresh_token: "r",
                  token_type: "bearer", expires_in: 3600, expires_at: exp, user: USER };

const SEASON = { id: "s1", name: "Fall", state: "upcoming", bracket: "adult", ladders: 2, teams: 0, open_challenges: 0, lifecycle_managed: true,
                 registration_opens_on: "2027-01-01", registration_closes_on: "2027-02-01", late_registration_ends_on: "2027-02-08", starts_on: "2027-02-01", ends_on: "2027-06-01" };
const SINGLES = [{ id: "x1", number: 1, name: "One", starts_on: "2026-07-01", ends_on: "2026-10-31", status: "current" }];
const player = (over = {}) => ({
  profile: { id: "p1", display_name: "Pat Example", email: "pat@example.test", city: "Atlanta", gender: "Mens", ntrp: 3.5, tier: null,
             date_of_birth: "1990-01-02", rating: 350, no_show_count: 0, managing: false, hidden: false, ...over },
  record: { wins: 1, losses: 2 }, recent_challenges: [], reports_against: [], doubles_teams: [], blocked_by: 0, family: null });
const BASE = {
  app_is_admin: true,
  admin_dashboard: { signups_by_week: [], singles_season: { number: 1, starts_on: "2026-09-01", ends_on: "2026-12-31" } },
  admin_find_players: [{ id: "p1", display_name: "Pat Example", email: "pat@example.test" }],
  admin_player: player(), admin_player_flags: { is_admin: false, suspension: null },
  admin_singles_challenges: [{ id: "c1", from_player: "A", to_player: "B", status: "accepted", scheduled_for: "2025-03-04T15:00:00Z" }],
  admin_seasons: [SEASON], admin_singles_seasons: SINGLES, admin_set_season_state: null, admin_set_season_managed: null, admin_save_singles_season: null,
  admin_singles_matches: [], admin_doubles_matches: [], admin_flex_requests: [], admin_update_player: null,
};

const browser = await chromium.launch();
// One page with its own fake database. `calls` records every function called.
async function open(over = {}, { signedIn = true } = {}) {
  const page = await browser.newPage();
  const answers = { ...BASE, ...over }, calls = [], logouts = [], errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && /Content Security Policy/.test(m.text()) && errors.push(m.text()));
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === "127.0.0.1") return route.continue();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 200, headers });
    if (u.pathname.endsWith("/token")) return route.fulfill({ status: 200, headers, body: JSON.stringify(SESSION) });
    if (u.pathname.endsWith("/logout")) { logouts.push(u.searchParams.get("scope")); return route.fulfill({ status: 204, headers }); }
    if (!u.pathname.includes("/rest/v1/rpc/")) return route.fulfill({ status: 404, headers, body: "{}" });
    const fn = u.pathname.split("/").pop(), args = route.request().postDataJSON() ?? {};
    calls.push({ fn, args });
    let a = fn in answers ? answers[fn] : [];
    if (typeof a === "function") a = await a(args);
    if (a instanceof Error) return route.fulfill({ status: 400, headers, body: JSON.stringify({ message: a.message }) });
    return route.fulfill({ status: 200, headers, body: JSON.stringify(a) });
  });
  await page.goto(URL_);
  if (signedIn) {
    await page.fill("#login", "admin@example.test"); await page.fill("#password", "x"); await page.click("#signin-form button");
  }
  return { page, calls, logouts, errors, answers, of: (fn) => calls.filter((c) => c.fn === fn) };
}
const openPlayer = async (t) => {
  await t.page.click('[data-tab="players"]'); await t.page.fill("#player-q", "pat");
  await t.page.click("[data-player] button"); await t.page.waitForSelector("#edit-player");
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const tests = {
  async "loads under its security policy with no outside script"() {
    const t = await open(); await t.page.waitForSelector(".tile");
    assert.deepEqual(t.errors, []);
    const src = await t.page.$$eval("script", (s) => s.map((x) => x.src));
    assert.ok(src.length === 2 && src.every((x) => x.startsWith(URL_)), String(src));
  },
  async "an unreachable server isn't reported as 'not an admin', and keeps the session"() {
    const t = await open({ app_is_admin: new Error("upstream timeout") });
    await t.page.waitForFunction(() => /Couldn't reach/.test(document.querySelector("#signin-error").textContent));
    assert.deepEqual(t.logouts, []);
  },
  async "a non-admin is signed out of this browser only and told why"() {
    const t = await open({ app_is_admin: false });
    await t.page.waitForFunction(() => /isn't a Volee admin/.test(document.querySelector("#signin-error").textContent));
    assert.deepEqual(t.logouts, ["local"]);
  },
  async "dashboard works between seasons"() {
    const t = await open({ admin_dashboard: { signups_by_week: [], singles_season: null } });
    await t.page.waitForSelector("text=No singles season running");
  },
  async "a failed load shows the reason and a retry that works"() {
    let n = 0;
    const t = await open({ admin_dashboard: () => (n++ ? BASE.admin_dashboard : new Error("boom")) });
    await t.page.waitForSelector("text=Couldn't load this. boom");
    await t.page.click("#tab-dashboard button"); await t.page.waitForSelector(".tile");
  },
  async "saving a player sends only what changed"() {
    const t = await open(); await openPlayer(t);
    await t.page.fill('[name="city"]', "Charlotte"); await t.page.fill('[name="rating"]', "");
    await t.page.click("#edit-player button"); await t.page.click('[data-x="yes"]');
    await t.page.waitForSelector("text=Saved");
    assert.deepEqual(t.of("admin_update_player")[0].args, { p_id: "p1", p_patch: { city: "Charlotte" } });
  },
  async "a family manager with no level or ladder can be edited"() {
    const t = await open({ admin_player: player({ gender: null, ntrp: null, tier: null, managing: true }) }); await openPlayer(t);
    await t.page.fill('[name="city"]', "Charlotte");
    await t.page.click("#edit-player button"); await t.page.click('[data-x="yes"]'); await t.page.waitForSelector("text=Saved");
    assert.deepEqual(t.of("admin_update_player")[0].args.p_patch, { city: "Charlotte" });
  },
  async "cancelling or failing keeps what was typed"() {
    const t = await open({ admin_update_player: new Error("nope") }); await openPlayer(t);
    await t.page.fill('[name="city"]', "Charlotte"); await t.page.click("#edit-player button");
    await t.page.click('[data-x="no"]'); await wait(200);
    assert.equal(await t.page.inputValue('[name="city"]'), "Charlotte");
    assert.equal(t.of("admin_update_player").length, 0);
    await t.page.click("#edit-player button"); await t.page.click('[data-x="yes"]'); await t.page.waitForSelector("text=nope");
    assert.equal(await t.page.inputValue('[name="city"]'), "Charlotte");
  },
  async "a slow old search can't replace a newer one"() {
    const t = await open({ admin_find_players: async ({ p_q }) => { if (p_q === "sl") await wait(900); return [{ id: "p", display_name: "for " + p_q, email: "e" }]; } });
    await t.page.click('[data-tab="players"]');
    await t.page.fill("#player-q", "sl"); await wait(400); await t.page.fill("#player-q", "new");
    await t.page.waitForSelector("text=for new"); await wait(900);
    assert.match(await t.page.textContent("#player-results"), /for new/);
  },
  async "an announcement goes out once, as confirmed, to the named player"() {
    const t = await open({ admin_announce: 1 });
    await t.page.click('[data-tab="announce"]'); await t.page.selectOption('[name="audience"]', "player");
    await t.page.fill('[name="title"]', "Hello"); await t.page.fill('[name="body"]', "Body");
    await t.page.click('#announce [type="submit"]'); await t.page.waitForSelector("text=pick them first");
    assert.equal(t.of("admin_announce").length, 0);
    await t.page.fill('[name="playerq"]', "pat"); await t.page.waitForSelector('[name="player"] option', { state: "attached" });
    await t.page.evaluate(() => { const f = document.querySelector("#announce"); f.requestSubmit(); f.requestSubmit(); });
    await t.page.waitForSelector(".modal");
    assert.equal(await t.page.locator(".modal").count(), 1);
    assert.match(await t.page.textContent(".modal h3"), /Pat Example/);
    await t.page.evaluate(() => { document.querySelector('[name="body"]').value = "changed"; });
    await t.page.click('[data-x="yes"]'); await t.page.waitForSelector("text=Sent to 1 person");
    const sent = t.of("admin_announce").filter((c) => c.args.p_send);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].args, { p_audience: "player", p_city: null, p_player: "p1", p_title: "Hello", p_body: "Body", p_send: true });
  },
  async "Enter doesn't run a destructive action by reflex, and focus returns"() {
    const t = await open(); await t.page.click('[data-tab="matches"]'); await openPlayer(t);
    await t.page.click("#toggle-admin"); await t.page.keyboard.press("Enter"); await wait(200);
    assert.equal(t.of("admin_set_admin").length, 0);
    assert.equal(await t.page.evaluate(() => document.activeElement.id), "toggle-admin");
  },
  async "signing out is for this browser only"() {
    const t = await open(); await t.page.waitForSelector(".tile"); await t.page.click("#signout"); await t.page.waitForSelector("#signin-form");
    assert.deepEqual(t.logouts, ["local"]);
  },
  async "cancelling a stage or automatic-move change puts the control back"() {
    const t = await open(); await t.page.click('[data-tab="seasons"]');
    await t.page.selectOption("[data-state]", "active"); await t.page.click('[data-x="no"]');
    assert.equal(await t.page.inputValue("[data-state]"), "upcoming");
    await t.page.click("[data-managed]"); await t.page.click('[data-x="no"]');
    assert.equal(await t.page.isChecked("[data-managed]"), true);
    assert.equal(t.of("admin_set_season_state").length + t.of("admin_set_season_managed").length, 0);
  },
  async "cancelling another box doesn't undo a change still being saved"() {
    let state = "upcoming";
    const t = await open({ admin_seasons: () => [{ ...SEASON, state }], admin_set_season_state: async ({ p_state }) => { await wait(600); state = p_state; return null; } });
    await t.page.click('[data-tab="seasons"]'); await t.page.selectOption("[data-state]", "active"); await t.page.click('[data-x="yes"]');
    await t.page.click("#run-tick"); await t.page.click('[data-x="no"]'); await t.page.waitForSelector("text=Season moved to active"); await wait(300);
    assert.equal(await t.page.inputValue("[data-state]"), "active");
    assert.equal(t.of("admin_seasons").length, 2);
  },
  async "a season saves the dates its box showed"() {
    const t = await open(); await t.page.click('[data-tab="seasons"]');
    await t.page.fill("[data-sname]", "Uno"); await t.page.click("[data-ssave]");
    await t.page.evaluate(() => { document.querySelector("[data-sname]").value = "Else"; });
    await t.page.click('[data-x="yes"]'); await t.page.waitForSelector("text=Season saved");
    assert.deepEqual(t.of("admin_save_singles_season")[0].args, { p_id: "x1", p_name: "Uno", p_starts_on: "2026-07-01", p_ends_on: "2026-10-31" });
  },
  async "the next season is suggested as four calendar months"() {
    const t = await open(); await t.page.click('[data-tab="seasons"]');
    assert.equal(await t.page.inputValue('#new-singles [name="end"]'), "2027-02-28");
  },
  async "a refresh that fails after a save says so instead of loading forever"() {
    let n = 0;
    const t = await open({ admin_player: () => (n++ ? new Error("gone") : player()) }); await openPlayer(t);
    await t.page.fill('[name="city"]', "Charlotte"); await t.page.click("#edit-player button"); await t.page.click('[data-x="yes"]');
    await t.page.waitForSelector("text=Couldn't load this. gone");
  },
  async "a player with both levels can be switched to the other one"() {
    const t = await open({ admin_player: player({ tier: 1 }) }); await openPlayer(t);
    await t.page.selectOption('[name="level_type"]', "ntrp"); await t.page.click("#edit-player button"); await t.page.click('[data-x="yes"]');
    await t.page.waitForSelector("text=Saved");
    assert.deepEqual(t.of("admin_update_player")[0].args.p_patch, { ntrp: 3.5 });
  },
  async "a city announcement carries the city, and Tab stays in the box"() {
    const t = await open({ admin_announce: 4 }); await t.page.click('[data-tab="announce"]'); await t.page.selectOption('[name="audience"]', "city");
    await t.page.fill('#announce [name="city"]', "Atlanta"); await t.page.fill('[name="title"]', "Hi"); await t.page.fill('[name="body"]', "B");
    await t.page.click('#announce [type="submit"]'); await t.page.waitForSelector(".modal");
    for (let i = 0; i < 3; i++) { await t.page.keyboard.press("Tab"); assert.ok(await t.page.evaluate(() => Boolean(document.activeElement.closest(".modal")))); }
    await t.page.click('[data-x="yes"]'); await t.page.waitForSelector("text=Sent to 4 people");
    assert.equal(t.of("admin_announce").at(-1).args.p_city, "Atlanta");
  },
  async "dates from another year show the year"() {
    const t = await open(); await t.page.click('[data-tab="matches"]'); await t.page.waitForSelector("text=2025");
  },
  async "text from players is shown as text"() {
    const evil = `<img src=x onerror="window.hacked=1">`;
    const t = await open({ admin_find_players: [{ id: "p1", display_name: evil, email: evil, city: evil }], admin_player: player({ display_name: evil, city: evil }) });
    await openPlayer(t); await t.page.click("#suspend"); await t.page.waitForSelector(".modal"); await wait(200);
    assert.equal(await t.page.evaluate(() => window.hacked), undefined);
    assert.equal(await t.page.locator("main img, .modal img").count(), 0);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { await fn(); console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + String(e.message).split("\n").slice(0, 6).join("\n     ")); }
  for (const p of browser.contexts()) await p.close();
}
console.log(`${Object.keys(tests).length - failed} passed, ${failed} failed`);
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
