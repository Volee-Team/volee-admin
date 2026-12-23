// Volee Admin — a static page. Everything it shows or changes goes through
// admin_* database functions that check app_is_admin() on the server, so the
// public key below can't see or do anything an ordinary player can't.
// supabase-js is a pinned copy in vendor/ (see README), loaded by index.html.
const { createClient } = window.supabase;

const SUPABASE_URL = "https://nkkgpoohmndngvivttdc.supabase.co";
const SUPABASE_KEY = "sb_publishable_UIFcRTrzrhEPpY-wflXhAg_3LAsbqej"; // public key, same one shipped in the app
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const day = (d) => (d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");
const when = (d) => {
  if (!d) return "—";
  const at = new Date(d);
  const year = at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" };
  return at.toLocaleString(undefined, { month: "short", day: "numeric", ...year, hour: "numeric", minute: "2-digit" });
};
const STATES = ["upcoming", "registration_open", "late_registration", "active", "closed", "archived"];

function toast(msg, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "toast" + (err ? " err" : "");
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.add("hidden"), 3500);
}

// Confirmation box. Resolves false/null when cancelled; true, or the typed
// text when `input` is set. `danger` paints the confirm button red.
function ask({ title, body = "", confirm = "Confirm", danger = false, input = null }) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "modal-wrap";
    const opener = document.activeElement;
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <h3 id="modal-title">${esc(title)}</h3>
        ${body ? `<p>${body}</p>` : ""}
        ${input !== null ? `<input class="modal-input" placeholder="${esc(input)}" aria-label="${esc(input)}">` : ""}
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn" data-x="no">Cancel</button>
          <button class="${danger ? "btn danger strong" : "primary"}" data-x="yes">${esc(confirm)}</button>
        </div></div>`;
    document.body.appendChild(wrap);
    const field = wrap.querySelector(".modal-input");
    const done = (ok) => {
      wrap.remove();
      document.removeEventListener("keydown", key);
      if (opener?.isConnected) opener.focus();
      resolve(ok ? (input !== null ? field.value.trim() : true) : (input !== null ? null : false));
    };
    const key = (e) => { if (e.key === "Escape") done(false); if (e.key === "Enter" && e.target === field) { e.preventDefault(); done(true); }
      if (e.key === "Tab") { // keep focus inside the box
        const items = [...wrap.querySelectorAll("input, button")], i = items.indexOf(document.activeElement);
        e.preventDefault();
        items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
      } };
    document.addEventListener("keydown", key);
    wrap.onclick = (e) => { if (e.target === wrap) done(false); };
    wrap.querySelector('[data-x="no"]').onclick = () => done(false);
    wrap.querySelector('[data-x="yes"]').onclick = () => done(true);
    // Enter shouldn't run something destructive by reflex: start on Cancel.
    (field ?? wrap.querySelector(`[data-x="${danger ? "no" : "yes"}"]`)).focus();
  });
}

async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args ?? {});
  if (error) throw new Error(error.message);
  return data;
}

// One table cell: dates read as dates, objects as compact JSON, the rest escaped.
function cell(v) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return esc(JSON.stringify(v));
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return esc(when(v));
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return esc(day(v));
  return esc(v);
}

// A table from an array of plain objects; columns are the keys of the first row.
function table(rows, cols) {
  if (!rows || !rows.length) return `<p class="muted">Nothing here.</p>`;
  cols = cols ?? Object.keys(rows[0]).filter((k) => !/(^id$|_id$)/.test(k));
  return `<table><tr>${cols.map((c) => `<th>${esc(c.replaceAll("_", " "))}</th>`).join("")}</tr>${rows
    .map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join("")}</tr>`)
    .join("")}</table>`;
}

// ---------------------------------------------------------------- auth

// Email + password only: the app's username sign-in function doesn't accept
// calls from web pages, and admins all have an email on their account.
async function signIn(login, password) {
  if (!login.includes("@")) throw new Error("Use the email address on your Volee account.");
  const { error } = await sb.auth.signInWithPassword({ email: login, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
}

async function boot() {
  const { data } = await sb.auth.getSession();
  if (!data.session) return showSignIn();
  let ok;
  try { ok = await rpc("app_is_admin"); }
  catch (e) { return showSignIn("Couldn't reach Volee. Reload to try again. (" + e.message + ")"); }
  if (!ok) {
    await sb.auth.signOut({ scope: "local" }); // this browser only, not their phone
    return showSignIn("That account isn't a Volee admin.");
  }
  $("#signin").classList.add("hidden");
  $("#app").classList.remove("hidden");
  $("#who").textContent = data.session.user.email ?? "";
  show("dashboard");
}

function showSignIn(msg = "") {
  $("#app").classList.add("hidden");
  $("#signin").classList.remove("hidden");
  $("#signin-error").textContent = msg;
}

$("#signin-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter; btn.disabled = true;
  $("#signin-error").textContent = "";
  try { await signIn($("#login").value.trim(), $("#password").value); $("#password").value = ""; await boot(); }
  catch (err) { $("#signin-error").textContent = err.message; }
  finally { btn.disabled = false; }
});
$("#signout").addEventListener("click", async () => { await sb.auth.signOut({ scope: "local" }); showSignIn(); });

// ---------------------------------------------------------------- tabs

const loaders = { dashboard: loadDashboard, seasons: loadSeasons, players: async () => {}, matches: loadMatches,
                  safety: loadSafety, announce: loadAnnounce, settings: loadSettings, activity: loadActivity };
function show(tab) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll("main > section").forEach((s) => s.classList.toggle("hidden", s.id !== "tab-" + tab));
  reloadTab(tab);
}
const reloadTab = (tab) => guarded(() => $("#tab-" + tab), loaders[tab]);
// A failed load says so where the content would be, with a way to try again.
function guarded(box, load) {
  load().catch((e) => {
    toast(e.message, true);
    const el = box();
    el.innerHTML = `<div class="card"><p>Couldn't load this. ${esc(e.message)}</p><button class="btn">Try again</button></div>`;
    el.querySelector("button").onclick = () => guarded(box, load);
  });
}
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => show(b.dataset.tab)));

// ---------------------------------------------------------------- dashboard

async function loadDashboard() {
  const el = $("#tab-dashboard");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const d = await rpc("admin_dashboard");
  const tile = (n, l) => `<div class="tile"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`;
  const weeks = d.signups_by_week ?? [];
  const max = Math.max(1, ...weeks.map((w) => w.n));
  const s = d.singles_season;
  el.innerHTML = `
    <h2>Players (real accounts)</h2>
    <div class="tiles">
      ${tile(d.players, "Players")}${tile(d.adults, "Adults")}${tile(d.juniors, "Juniors")}${tile(d.managing_parents, "Managing parents")}
      ${tile(d.active_7d, "Signed in, last 7 days")}${tile(d.active_30d, "Signed in, last 30 days")}
      ${tile(d.signups_7d, "New, last 7 days")}${tile(d.signups_30d, "New, last 30 days")}
    </div>
    <h2>Sign-ups per week</h2>
    <div class="card">
      <div class="bars">${weeks.map((w) => `<div class="bar" style="height:${(w.n / max) * 100}%"><span>${w.n}</span></div>`).join("")}</div>
      <div class="barlabels">${weeks.map((w) => `<div>${esc(new Date(w.week + "T12:00:00").toLocaleDateString(undefined, { month: "numeric", day: "numeric" }))}</div>`).join("")}</div>
    </div>
    <h2>Play</h2>
    <div class="tiles">
      ${tile(d.singles_matches_30d, "Singles matches, 30 days")}${tile(d.singles_matches_total, "Singles matches, all time")}
      ${tile(d.challenges_pending, "Challenges awaiting a reply")}${tile(d.challenges_upcoming, "Matches scheduled")}
      ${tile(d.open_challenges, "Open challenges posted")}${tile(d.doubles_teams, "Doubles teams")}${tile(d.flex_open, "Flex requests open")}
    </div>
    <h2>Health</h2>
    <div class="tiles">
      ${tile(d.push_players, "Players with push on")}${tile(d.reports_open, "Unresolved reports")}${tile(d.feedback_30d, "Feedback, 30 days")}
      ${s ? tile(`Season ${s.number}`, `Singles · ${day(s.starts_on)} → ${day(s.ends_on)}`) : tile("—", "No singles season running")}
    </div>`;
}

// ---------------------------------------------------------------- seasons

// Plain calendar dates, worked out in UTC so no time zone can shift them.
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (iso, n) => {
  const [y, m, dd] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate(); // Oct 31 + 4 months is Feb 28, not Mar 3
  return new Date(Date.UTC(y, m - 1 + n, Math.min(dd, last))).toISOString().slice(0, 10);
};

const reloadSeasons = () => reloadTab("seasons");
async function loadSeasons() {
  const el = $("#tab-seasons");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const [singles, seasons] = await Promise.all([rpc("admin_singles_seasons"), rpc("admin_seasons")]);
  const tone = { current: "good", upcoming: "warn", finished: "" };
  el.innerHTML = `
    <h2>Singles seasons</h2>
    <div class="card">
      <p class="muted small">The app shows "Season N · days left" from these, and juniors who turned 18 move up when their season ends. Seasons can't overlap. Only seasons that haven't started can be deleted.</p>
      <table><tr><th>#</th><th>Name</th><th>Starts</th><th>Ends (next starts)</th><th></th><th></th></tr>
      ${(singles ?? []).map((s) => `<tr>
        <td>${esc(s.number)}</td>
        <td><input value="${esc(s.name)}" aria-label="Season name" data-sname="${s.id}"></td>
        <td><input type="date" value="${s.starts_on}" data-sstart="${s.id}" aria-label="Starts"></td>
        <td><input type="date" value="${s.ends_on}" data-send="${s.id}" aria-label="Ends"></td>
        <td><span class="pill ${tone[s.status] ?? ""}">${esc(s.status)}</span></td>
        <td class="row"><button class="btn" data-ssave="${s.id}">Save</button>${s.status === "upcoming" ? `<button class="btn danger" data-sdel="${s.id}">Delete</button>` : ""}</td></tr>`).join("")}
      </table>
    </div>
    <form class="card" id="new-singles">
      <b>Add a singles season</b>
      <div class="grid2" style="margin-top:8px">
        <label>Name<input name="name" placeholder="Season ${(singles?.length ?? 0) + 1}" required></label>
        <label>Starts<input name="start" type="date" value="${singles?.length ? singles[singles.length - 1].ends_on : ""}" required></label>
        <label>Ends<input name="end" type="date" value="${singles?.length ? addMonths(singles[singles.length - 1].ends_on, 4) : ""}" required></label>
      </div>
      <button class="primary" type="submit" style="margin-top:10px">Add season</button>
    </form>

    <h2>Doubles seasons</h2>
    <div class="card"><div class="row">
      <button class="btn" id="run-tick">Run the daily tick now</button>
      <span class="muted small">Moves seasons that move by date along, and sends any registration reminders due. Also runs by itself every morning.</span>
    </div></div>
    ${(seasons ?? []).map(seasonCard).join("") || `<p class="muted">No doubles seasons yet.</p>`}

    <h2>Create a doubles season</h2>
    <form class="card" id="new-doubles">
      <div class="grid2">
        <label>Name<input name="name" placeholder="Spring 2027" required></label>
        <label>Regions (comma-separated)<input name="regions" placeholder="Charlotte, Decorah" required></label>
        <label>Season starts<input name="starts" type="date" required></label>
        <label>Season ends<input name="ends" type="date" required></label>
        <label>Registration opens<input name="opens" type="date" required></label>
        <label>Registration closes<input name="closes" type="date" required></label>
        <label>Late registration ends<input name="late" type="date" required></label>
        <label class="row" style="flex-direction:row;align-items:center;margin-top:22px"><input type="checkbox" name="managed" checked style="width:auto"> Move by date automatically</label>
      </div>
      <p class="muted small">Pick the start and the other dates fill in with the usual spacing (registration 30 days before, late registration 7 days after, about 4 months long); change any of them. Registration reminders go out once it opens, so only open it when the doubles update is live.</p>
      <button class="primary" type="submit">Create season</button>
    </form>`;

  // singles
  el.querySelectorAll("[data-ssave]").forEach((b) => (b.onclick = () => act(async () => {
    const id = b.dataset.ssave;
    const nm = el.querySelector(`[data-sname="${id}"]`).value, st = el.querySelector(`[data-sstart="${id}"]`).value, en = el.querySelector(`[data-send="${id}"]`).value;
    if (!(await ask({ title: `Save ${nm}?`, body: `${esc(day(st))} → ${esc(day(en))}. The app's season label, "days left" and the junior-to-adult switch all follow these dates.`, confirm: "Save season" }))) return false;
    await rpc("admin_save_singles_season", { p_id: id, p_name: nm, p_starts_on: st, p_ends_on: en });
    toast("Season saved");
  }, reloadSeasons)));
  el.querySelectorAll("[data-sdel]").forEach((b) => (b.onclick = () => act(async () => {
    if (!(await ask({ title: "Delete this upcoming season?", body: "It hasn't started, so nothing is lost.", confirm: "Delete", danger: true }))) return false;
    await rpc("admin_delete_singles_season", { p_id: b.dataset.sdel });
    toast("Season deleted");
  }, reloadSeasons)));
  $("#new-singles").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    act(async () => {
      if (!(await ask({ title: `Add ${f.get("name")}?`, body: `${esc(day(f.get("start")))} → ${esc(day(f.get("end")))}.`, confirm: "Add season" }))) return false;
      await rpc("admin_save_singles_season", { p_id: null, p_name: f.get("name"), p_starts_on: f.get("start"), p_ends_on: f.get("end") });
      toast("Season added");
    }, reloadSeasons);
  };

  // doubles
  $("#run-tick").onclick = () => act(async () => {
    if (!(await ask({ title: "Run the daily tick now?", body: "Seasons that move by date go to today's stage, and any registration reminders that are due are sent to players.", confirm: "Run it" }))) return false;
    toast("Tick ran: " + JSON.stringify(await rpc("admin_run_season_tick")));
  }, reloadSeasons);
  const nf = $("#new-doubles");
  nf.starts.onchange = () => {
    const s = nf.starts.value; if (!s) return;
    nf.opens.value = addDays(s, -30); nf.closes.value = s; nf.late.value = addDays(s, 7); nf.ends.value = addMonths(s, 4);
  };
  nf.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(nf);
    const regions = String(f.get("regions")).split(",").map((x) => x.trim()).filter(Boolean);
    act(async () => {
      if (!(await ask({ title: `Create ${f.get("name")}?`, body: `Regions: ${esc(regions.join(", "))}. Registration opens ${esc(day(f.get("opens")))}; the season runs ${esc(day(f.get("starts")))} → ${esc(day(f.get("ends")))}.${f.get("managed") === "on" ? " Players get registration reminders once it opens." : ""}`, confirm: "Create season" }))) return false;
      await rpc("admin_create_doubles_season", {
        p_name: f.get("name"), p_bracket: "adult", p_registration_opens_on: f.get("opens"),
        p_registration_closes_on: f.get("closes"), p_late_registration_ends_on: f.get("late"),
        p_starts_on: f.get("starts"), p_ends_on: f.get("ends"), p_regions: regions, p_managed: f.get("managed") === "on" });
      toast("Season created");
    }, reloadSeasons);
  };
  el.querySelectorAll("[data-state]").forEach((sel) => (sel.onchange = () => act(async () => {
    if (!(await ask({ title: `Move this season to "${sel.value.replaceAll("_", " ")}"?`, body: "Players see the change straight away. Closing a season ends open challenges.", confirm: "Move it", danger: ["closed", "archived"].includes(sel.value) }))) return false;
    await rpc("admin_set_season_state", { p_season: sel.dataset.state, p_state: sel.value });
    toast("Season moved to " + sel.value.replaceAll("_", " "));
  }, reloadSeasons, () => { sel.value = [...sel.options].find((o) => o.defaultSelected).value; })));
  el.querySelectorAll("[data-managed]").forEach((cb) => (cb.onchange = () => act(async () => {
    if (!(await ask({ title: cb.checked ? "Move this season by date automatically?" : "Stop moving this season automatically?",
        body: cb.checked ? "The daily tick will move it through registration, active and closed on its dates, and send registration reminders." : "It will stay at its current stage until you move it.", confirm: "Yes" }))) return false;
    await rpc("admin_set_season_managed", { p_season: cb.dataset.managed, p_managed: cb.checked });
    toast(cb.checked ? "Now moves by date automatically" : "Now only moves when you move it");
  }, reloadSeasons, () => { cb.checked = cb.defaultChecked; })));
  el.querySelectorAll("[data-savedates]").forEach((b) => (b.onclick = () => act(async () => {
    const id = b.dataset.savedates;
    const now = Object.fromEntries(["name", "opens", "closes", "late", "starts", "ends"].map((k) => [k, el.querySelector(`[data-d="${id}-${k}"]`).value]));
    const v = (k) => now[k]; // what the box shows is what is saved
    if (!(await ask({ title: `Save ${v("name")}?`, body: `Registration ${esc(day(v("opens")))} → ${esc(day(v("closes")))} (late until ${esc(day(v("late")))}); season ${esc(day(v("starts")))} → ${esc(day(v("ends")))}.`, confirm: "Save season" }))) return false;
    await rpc("admin_update_doubles_season", { p_id: id, p_name: v("name"), p_registration_opens_on: v("opens"),
      p_registration_closes_on: v("closes"), p_late_registration_ends_on: v("late"), p_starts_on: v("starts"), p_ends_on: v("ends") });
    toast("Season updated");
  }, reloadSeasons)));
  el.querySelectorAll("[data-addladder]").forEach((b) => (b.onclick = () => act(async () => {
    const region = await ask({ title: "Add a region", body: "Creates Men's and Women's ladders there for this season.", input: "e.g. Atlanta", confirm: "Add region" });
    if (!region) return false;
    await rpc("admin_add_ladder", { p_season: b.dataset.addladder, p_region: region });
    toast("Ladders added for " + region);
  }, reloadSeasons)));
  el.querySelectorAll("[data-teams]").forEach((b) => (b.onclick = () => reloadTeams(b.dataset.teams)));
}

function seasonCard(s) {
  const tone = { active: "good", registration_open: "good", late_registration: "warn", closed: "bad", archived: "" }[s.state] ?? "";
  const d = (k, v) => `<input type="date" value="${v}" data-d="${s.id}-${k}" aria-label="${k}">`;
  return `<div class="card">
    <div class="season-head">
      <div><input value="${esc(s.name)}" data-d="${s.id}-name" aria-label="Season name" style="font-weight:700;font-size:16px;width:auto"> <span class="pill ${tone}">${esc(s.state.replaceAll("_", " "))}</span>
        <div class="muted small" style="margin-top:4px">${esc(s.bracket)} · ${esc(s.ladders)} ladders · ${esc(s.teams)} teams · ${esc(s.open_challenges)} open challenges</div></div>
      <label class="row small" style="flex-direction:row"><input type="checkbox" data-managed="${s.id}" ${s.lifecycle_managed ? "checked" : ""} style="width:auto"> Move by date automatically</label>
    </div>
    <div class="dates">
      <div><b>Registration opens</b>${d("opens", s.registration_opens_on)}</div>
      <div><b>Registration closes</b>${d("closes", s.registration_closes_on)}</div>
      <div><b>Late registration ends</b>${d("late", s.late_registration_ends_on)}</div>
      <div><b>Starts</b>${d("starts", s.starts_on)}</div>
      <div><b>Ends</b>${d("ends", s.ends_on)}</div>
    </div>
    <div class="row">
      <button class="btn" data-savedates="${s.id}">Save name & dates</button>
      <label class="row small" style="flex-direction:row">Stage
        <select data-state="${s.id}" style="width:auto">${STATES.map((x) => `<option value="${x}" ${x === s.state ? "selected" : ""}>${x.replaceAll("_", " ")}</option>`).join("")}</select></label>
      <button class="btn" data-addladder="${s.id}">Add a region</button>
      <button class="btn" data-teams="${s.id}">Teams</button>
    </div>
    <div id="teams-${s.id}"></div>
  </div>`;
}

const reloadTeams = (id) => guarded(() => $("#teams-" + id), () => loadTeams(id));
async function loadTeams(seasonId) {
  const box = $("#teams-" + seasonId);
  box.innerHTML = `<p class="muted">Loading teams…</p>`;
  const teams = await rpc("admin_doubles_teams", { p_season: seasonId });
  const states = ["pending", "confirmed", "withdrawn", "disqualified", "dissolved"];
  box.innerHTML = teams.length ? `<table style="margin-top:10px"><tr><th>Team</th><th>Ladder</th><th>Roster</th><th>State</th><th></th></tr>${teams.map((t) => `<tr>
      <td><input value="${esc(t.name ?? "")}" data-tname="${t.id}" aria-label="Team name" placeholder="Unnamed"></td>
      <td>${esc(t.ladder)}</td>
      <td>${t.roster.map((m) => `<div>${esc(m.name)} <span class="muted small">${esc(m.role)} · ${esc(m.status)}</span> <button class="link small" data-rm="${m.member_id}" data-rmname="${esc(m.name)}">remove</button></div>`).join("")}</td>
      <td><select data-tstate="${t.id}" aria-label="Team state" style="width:auto">${states.map((x) => `<option ${x === t.state ? "selected" : ""}>${x}</option>`).join("")}</select></td>
      <td><button class="btn" data-tsave="${t.id}">Save</button></td></tr>`).join("")}</table>` : `<p class="muted">No teams in this season.</p>`;
  box.querySelectorAll("[data-tsave]").forEach((b) => (b.onclick = () => act(async () => {
    const id = b.dataset.tsave, nm = box.querySelector(`[data-tname="${id}"]`).value, st = box.querySelector(`[data-tstate="${id}"]`).value;
    if (!(await ask({ title: "Save this team?", body: `Status: ${esc(st)}.${["withdrawn", "disqualified", "dissolved"].includes(st) ? " The team drops off the ladder." : ""}`, confirm: "Save team", danger: ["disqualified", "dissolved"].includes(st) }))) return false;
    await rpc("admin_update_team", { p_id: id, p_name: nm, p_state: st });
    toast("Team saved");
  }, () => reloadTeams(seasonId))));
  box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => act(async () => {
    if (!(await ask({ title: `Remove ${b.dataset.rmname} from this team?`, body: "Admins can do this even after rosters lock. A team left with fewer than two players can't play.", confirm: "Remove", danger: true }))) return false;
    await rpc("admin_remove_team_member", { p_member: b.dataset.rm });
    toast("Removed");
  }, () => reloadTeams(seasonId))));
}

// Run an action, then reload the section it belongs to. If it was cancelled
// (fn returns false) or failed, leave the page alone so nothing typed is lost;
// `undo` puts back a control that already shows the new value.
async function act(fn, reload, undo) {
  try { if ((await fn()) === false) return undo?.(); }
  catch (e) { toast(e.message, true); return undo?.(); }
  reload?.();
}

// ---------------------------------------------------------------- players

let searchTimer, searchRun = 0;
$("#player-q").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = e.target.value.trim(), run = ++searchRun;
    $("#player-detail").innerHTML = "";
    if (q.length < 2) return ($("#player-results").innerHTML = "");
    try {
      const rows = await rpc("admin_find_players", { p_q: q });
      if (run !== searchRun) return; // a newer search is on its way
      $("#player-results").innerHTML = rows.length
        ? `<div class="card"><table><tr><th>Name</th><th>Username</th><th>Email</th><th>City</th><th>Level</th><th>Joined</th><th>Last sign-in</th></tr>${rows
            .map((r) => `<tr class="click" data-player="${r.id}"><td><button class="link">${esc(r.display_name)}</button> ${r.minor ? '<span class="pill warn">U18</span>' : ""}${r.test_account ? ' <span class="pill">test</span>' : ""}${r.hidden ? ' <span class="pill">hidden</span>' : ""}</td><td>${esc(r.username ?? "")}</td><td>${esc(r.email)}</td><td>${esc(r.city ?? "")}</td><td>${r.ntrp ? "NTRP " + esc(r.ntrp) : r.tier ? "Tier " + esc(r.tier) : r.managing ? "Manager" : "—"}</td><td>${day(r.joined_at)}</td><td>${when(r.last_sign_in_at)}</td></tr>`)
            .join("")}</table></div>`
        : `<p class="muted">No players match.</p>`;
      document.querySelectorAll("[data-player]").forEach((tr) => (tr.onclick = () => reloadPlayer(tr.dataset.player)));
    } catch (err) { toast(err.message, true); }
  }, 250);
});

const reloadPlayer = (id) => guarded(() => $("#player-detail"), () => loadPlayer(id));
async function loadPlayer(id) {
  const el = $("#player-detail");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const [d, flags] = await Promise.all([rpc("admin_player", { p_id: id }), rpc("admin_player_flags", { p_id: id })]);
  const p = d.profile;
  const sus = flags.suspension;
  el.innerHTML = `
    <div class="card">
      <div class="season-head">
        <div><b style="font-size:18px">${esc(p.display_name)}</b> ${p.minor ? '<span class="pill warn">Under 18</span>' : '<span class="pill">Adult</span>'}
          ${sus ? '<span class="pill bad">Suspended</span>' : ""}${flags.is_admin ? ' <span class="pill good">Admin</span>' : ""}
          <div class="muted small">${[p.username ? "@" + esc(p.username) : "", esc(p.email), esc(p.city ?? "")].filter(Boolean).join(" · ")}</div></div>
        <div class="row">
          ${sus ? `<button class="btn" id="unsuspend">Lift suspension</button>` : `<button class="btn danger" id="suspend">Suspend</button>`}
          <button class="btn" id="toggle-admin">${flags.is_admin ? "Remove admin" : "Make admin"}</button>
        </div>
      </div>
      ${sus ? `<p class="small" style="color:var(--bad)">Suspended ${when(sus.created_at)}${sus.reason ? " — " + esc(sus.reason) : ""}. They can't sign in and nobody can see them.</p>` : ""}
      <div class="dates">
        <div><b>Record</b>${esc(d.record.wins)}–${esc(d.record.losses)}</div>
        <div><b>Last ranked match</b>${day(p.last_ranked_match_at)}</div>
        <div><b>Joined</b>${day(p.joined_at)}</div>
        <div><b>Last sign-in</b>${when(p.last_sign_in_at)}</div>
        <div><b>Push</b>${p.has_push ? "On" : "Off"}</div>
        <div><b>Blocked by</b>${esc(d.blocked_by)} player(s)</div>
        <div><b>Family</b>${d.family ? esc(d.family.role) + " · " + esc(d.family.subscription_status) : "—"}</div>
      </div>
    </div>
    <h2>Edit</h2>
    <form class="card" id="edit-player">
      <div class="grid2">
        <label>Name<input name="display_name" value="${esc(p.display_name)}"></label>
        <label>City<input name="city" value="${esc(p.city ?? "")}"></label>
        <label>Ladder<select name="gender">${p.gender ? "" : `<option value="" selected>Not set</option>`}${["Mens", "Womens", "Boys", "Girls"].map((g) => `<option ${g === p.gender ? "selected" : ""}>${g}</option>`).join("")}</select></label>
        <label>Birthday<input name="date_of_birth" type="date" value="${p.date_of_birth ?? ""}"></label>
        <label>Level type<select name="level_type">${p.ntrp || p.tier ? "" : `<option value="" selected>${p.managing ? "None (manages a family)" : "Not set"}</option>`}<option value="ntrp" ${p.ntrp ? "selected" : ""}>Adult (NTRP)</option><option value="tier" ${p.tier ? "selected" : ""}>Junior (tier)</option></select></label>
        <label>NTRP<select name="ntrp">${["", "1.5", "2.0", "2.5", "3.0", "3.5", "4.0", "4.5", "5.0", "5.5", "6.0", "6.5", "7.0"].map((x) => `<option ${p.ntrp && Number(p.ntrp) === Number(x) ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Tier (1–6)<select name="tier">${["", 1, 2, 3, 4, 5, 6].map((x) => `<option ${p.tier === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <label>Rating<input name="rating" type="number" value="${esc(p.rating)}"></label>
        <label>No-shows<input name="no_show_count" type="number" min="0" value="${esc(p.no_show_count ?? 0)}"></label>
        <label class="row" style="flex-direction:row;align-items:center;margin-top:22px"><input type="checkbox" name="is_hidden" ${p.hidden ? "checked" : ""} style="width:auto"> Hidden from other players</label>
      </div>
      <button class="primary" type="submit" style="margin-top:10px">Save changes</button>
    </form>
    <h2>Recent challenges</h2><div class="card">${table(d.recent_challenges, ["opponent", "status", "challenge_type", "scheduled_for", "created_at"])}</div>
    <h2>Reports against them</h2><div class="card">${table(d.reports_against, ["reporter", "reason", "note", "created_at", "resolved"])}</div>
    <h2>Doubles</h2><div class="card">${table(d.doubles_teams, ["name", "state", "member_status"])}</div>`;

  const reload = () => reloadPlayer(id);
  const levelType = $("#edit-player").level_type.value;
  $("#edit-player").onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    // Only what was changed is sent, so a rating that moved while this page
    // was open isn't put back.
    const form = {
      display_name: f.get("display_name"), city: f.get("city"), gender: f.get("gender") || null,
      date_of_birth: f.get("date_of_birth") || null,
      // A cleared number box means "leave it", not zero.
      rating: f.get("rating") === "" ? p.rating : Number(f.get("rating")),
      no_show_count: Number(f.get("no_show_count") || p.no_show_count), is_hidden: f.get("is_hidden") === "on",
    };
    if (f.get("level_type") === "ntrp") { if (!f.get("ntrp")) return toast("Pick an NTRP level", true); form.ntrp = Number(f.get("ntrp")); }
    if (f.get("level_type") === "tier") { if (!f.get("tier")) return toast("Pick a tier", true); form.tier = Number(f.get("tier")); }
    const was = { ...p, is_hidden: Boolean(p.hidden), no_show_count: p.no_show_count ?? 0 };
    const patch = Object.fromEntries(Object.entries(form).filter(([k, v]) => String(v ?? "") !== String(was[k] ?? "")));
    // Some players have both an NTRP and a tier; switching which one counts is
    // a change even when its number isn't.
    const type = f.get("level_type");
    if (type && type !== levelType) patch[type] = form[type];
    const changed = Object.entries(patch).map(([k, v]) => `${k.replaceAll("_", " ")}: ${v ?? "none"}`);
    if (!changed.length) return toast("Nothing changed");
    act(async () => {
      if (!(await ask({ title: `Save changes to ${p.display_name}?`, body: changed.map(esc).join("<br>"), confirm: "Save changes" }))) return false;
      await rpc("admin_update_player", { p_id: id, p_patch: patch }); toast("Saved");
    }, reload);
  };
  if ($("#suspend")) $("#suspend").onclick = () => act(async () => {
    const reason = await ask({ title: `Suspend ${p.display_name}?`, body: "They're signed out everywhere, can't sign back in, and nobody can see them. You can lift it later.", input: "Reason (optional)", confirm: "Suspend", danger: true });
    if (reason === null) return false;
    await rpc("admin_suspend_player", { p_id: id, p_reason: reason });
    toast("Suspended");
  }, reload);
  if ($("#unsuspend")) $("#unsuspend").onclick = () => act(async () => {
    if (!(await ask({ title: `Lift ${p.display_name}'s suspension?`, body: "They can sign in again and are visible as before.", confirm: "Lift suspension" }))) return false;
    await rpc("admin_unsuspend_player", { p_id: id });
    toast("Suspension lifted");
  }, reload);
  $("#toggle-admin").onclick = () => act(async () => {
    const on = !flags.is_admin;
    if (!(await ask({ title: on ? `Give ${p.display_name} full admin access?` : `Remove ${p.display_name}'s admin access?`,
        body: on ? "They'll be able to do everything on this site: edit and suspend players, run seasons, and message everyone." : "They lose access to this site and the app's Admin screen.", confirm: on ? "Make admin" : "Remove admin", danger: true }))) return false;
    await rpc("admin_set_admin", { p_id: id, p_on: on });
    toast(on ? "Admin access granted" : "Admin access removed");
  }, reload);
}

// ---------------------------------------------------------------- matches

const reloadMatches = () => reloadTab("matches");
async function loadMatches() {
  const el = $("#tab-matches");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const [challenges, matches, dmatches, flex] = await Promise.all([
    rpc("admin_singles_challenges"), rpc("admin_singles_matches"), rpc("admin_doubles_matches"), rpc("admin_flex_requests")]);
  const open = (challenges ?? []).filter((c) => !["completed", "declined", "cancelled"].includes(c.status));
  el.innerHTML = `
    <h2>Open singles challenges</h2>
    <div class="card">${open.length ? `<table><tr><th>From</th><th>To</th><th>Status</th><th>When</th><th>Reported score</th><th></th></tr>${open.map((c) => `<tr>
      <td>${esc(c.from_player)}</td><td>${esc(c.to_player ?? "open")}</td>
      <td>${esc(c.status)}${c.disputed ? ' <span class="pill bad">disputed</span>' : ""}</td><td>${when(c.scheduled_for)}</td>
      <td>${c.proposed_score ? esc(c.proposed_score) + " · " + esc(c.proposed_winner) + " won" : "—"}</td>
      <td class="row">${c.proposed_score ? `<button class="btn" data-accept="${c.id}">Accept score</button>` : ""}<button class="btn danger" data-cancel="${c.id}">Cancel</button></td></tr>`).join("")}</table>` : `<p class="muted">None.</p>`}</div>
    <h2>Singles matches</h2>
    <div class="card">${(matches ?? []).length ? `<table><tr><th>Played</th><th>Players</th><th>Winner</th><th>Score</th><th>Ranked</th><th>Status</th><th></th></tr>${matches.map((m) => `<tr>
      <td>${when(m.played_at)}</td><td>${esc(m.player_1)} vs ${esc(m.player_2)}</td><td>${esc(m.winner ?? "—")}</td><td>${esc(m.score ?? "")}</td>
      <td>${m.is_ranked === false ? "no" : "yes"}</td><td>${esc(m.status)}</td>
      <td>${m.status !== "void" ? `<button class="btn danger" data-void="${m.id}">Void</button>` : ""}</td></tr>`).join("")}</table>` : `<p class="muted">None.</p>`}
      <p class="muted small">Voiding marks a match as void here. The app still counts it in both players' records, and the rating changes it caused stay.</p></div>
    <h2>Doubles matches</h2>
    <div class="card">${(dmatches ?? []).length ? `<table><tr><th>When</th><th>Teams</th><th>Winner</th><th>Score</th><th>Status</th><th></th></tr>${dmatches.map((m) => `<tr>
      <td>${when(m.created_at)}</td><td>${esc(m.challenger)} vs ${esc(m.challenged)}</td><td>${esc(m.winner ?? "—")}</td><td>${esc(m.score ?? m.default_reason ?? "")}</td><td>${esc(m.status)}</td>
      <td>${m.status !== "void" ? `<button class="btn danger" data-dvoid="${m.id}">Void</button>` : ""}</td></tr>`).join("")}</table>` : `<p class="muted">None.</p>`}</div>
    <h2>Flex requests</h2>
    <div class="card">${(flex ?? []).length ? `<table><tr><th>When</th><th>Posted by</th><th>Where</th><th>State</th><th></th></tr>${flex.map((r) => `<tr>
      <td>${when(r.scheduled_for)}</td><td>${esc(r.posted_by)}</td><td>${esc(r.location_name ?? r.city ?? "")}</td><td>${esc(r.state)}${r.is_mixed ? " · mixed" : ""}</td>
      <td>${r.state === "open" ? `<button class="btn danger" data-fcancel="${r.id}">Cancel</button>` : ""}</td></tr>`).join("")}</table>` : `<p class="muted">None.</p>`}</div>`;

  el.querySelectorAll("[data-accept]").forEach((b) => (b.onclick = () => act(async () => {
    if (!(await ask({ title: "Accept the reported score?", body: "Ratings and the ladder update as if both players had confirmed it.", confirm: "Accept score" }))) return false;
    await rpc("admin_accept_proposed_score", { p_id: b.dataset.accept }); toast("Score accepted");
  }, reloadMatches)));
  el.querySelectorAll("[data-cancel]").forEach((b) => (b.onclick = () => act(async () => {
    const reason = await ask({ title: "Cancel this challenge?", body: "Both players see it as cancelled.", input: "Reason (optional)", confirm: "Cancel challenge", danger: true }); if (reason === null) return false;
    await rpc("admin_cancel_challenge", { p_id: b.dataset.cancel, p_reason: reason }); toast("Challenge cancelled");
  }, reloadMatches)));
  el.querySelectorAll("[data-void]").forEach((b) => (b.onclick = () => act(async () => {
    const reason = await ask({ title: "Void this match?", body: "It's marked void here. The app still counts it in both players' records, and the rating changes it caused stay.", input: "Reason (optional)", confirm: "Void match", danger: true }); if (reason === null) return false;
    await rpc("admin_void_match", { p_id: b.dataset.void, p_reason: reason }); toast("Match voided");
  }, reloadMatches)));
  el.querySelectorAll("[data-dvoid]").forEach((b) => (b.onclick = () => act(async () => {
    const reason = await ask({ title: "Void this doubles match?", body: "It comes off the standings for both teams.", input: "Reason (optional)", confirm: "Void match", danger: true }); if (reason === null) return false;
    await rpc("admin_void_doubles_match", { p_id: b.dataset.dvoid, p_reason: reason }); toast("Match voided");
  }, reloadMatches)));
  el.querySelectorAll("[data-fcancel]").forEach((b) => (b.onclick = () => act(async () => {
    if (!(await ask({ title: "Cancel this Flex request?", body: "Anyone who joined sees it as cancelled.", confirm: "Cancel request", danger: true }))) return false;
    await rpc("admin_cancel_flex", { p_id: b.dataset.fcancel }); toast("Flex request cancelled");
  }, reloadMatches)));
}

// ---------------------------------------------------------------- announce

async function loadAnnounce() {
  const el = $("#tab-announce");
  el.innerHTML = `
    <h2>Send an announcement</h2>
    <form class="card" id="announce">
      <div class="grid2">
        <label>Who gets it<select name="audience">
          <option value="everyone">Everyone</option><option value="adults">Adult players</option>
          <option value="juniors">Junior players</option><option value="families">Family managers (parents)</option>
          <option value="city">Players in a city</option><option value="player">One player</option></select></label>
        <label id="a-city" class="hidden">City<input name="city" placeholder="Charlotte"></label>
        <label id="a-player" class="hidden">Player (search)<input name="playerq" placeholder="Name or email" autocomplete="off"><select name="player"></select></label>
      </div>
      <label style="margin-top:10px">Title <span class="muted small" id="t-count"></span><input name="title" maxlength="60" required></label>
      <label style="margin-top:10px">Message <span class="muted small" id="b-count"></span><textarea name="body" rows="3" maxlength="300" required></textarea></label>
      <p class="muted small">Arrives as a push notification and in the app. Test accounts and suspended players are skipped.</p>
      <div class="row"><button class="btn" type="button" id="a-preview">How many people?</button><span id="a-n" class="muted"></span>
        <button class="primary" type="submit">Send</button></div>
    </form>`;
  const f = $("#announce");
  const sync = () => {
    $("#a-city").classList.toggle("hidden", f.audience.value !== "city");
    $("#a-player").classList.toggle("hidden", f.audience.value !== "player");
    $("#t-count").textContent = `${f.title.value.length}/60`; $("#b-count").textContent = `${f.body.value.length}/300`;
  };
  f.audience.onchange = sync; f.title.oninput = sync; f.body.oninput = sync; sync();
  let t;
  f.playerq.oninput = () => { clearTimeout(t); f.player.innerHTML = ""; t = setTimeout(async () => {
    const q = f.playerq.value.trim();
    let rows = [];
    try { rows = q.length < 2 ? [] : await rpc("admin_find_players", { p_q: q }); } catch (e) { return toast(e.message, true); }
    if (q !== f.playerq.value.trim()) return;
    f.player.innerHTML = rows.map((r) => `<option value="${r.id}">${esc(r.display_name)} — ${esc(r.email)}</option>`).join("");
  }, 250); };
  const read = () => {
    const to = f.audience.value;
    if (to === "player" && !f.player.value) throw new Error("Search for the player and pick them first.");
    if (to === "city" && !f.city.value.trim()) throw new Error("Type a city first.");
    return { p_audience: to, p_city: to === "city" ? f.city.value.trim() : null, p_player: to === "player" ? f.player.value : null,
             p_title: f.title.value.trim(), p_body: f.body.value.trim() };
  };
  const people = (n) => (n === 1 ? "1 person" : `${n} people`);
  $("#a-preview").onclick = async () => {
    try { $("#a-n").textContent = `Goes to ${people(await rpc("admin_announce", { ...read(), p_send: false }))}`; } catch (e) { toast(e.message, true); }
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.dataset.busy) return;
    f.dataset.busy = "1"; // one send per confirmation, however often Send is pressed
    try {
      const msg = read(); // what the box shows is what goes out, even if the form changes meanwhile
      const who = msg.p_player ? f.player.selectedOptions[0].textContent : null;
      const n = await rpc("admin_announce", { ...msg, p_send: false });
      if (!n) return toast("Nobody matches that audience.", true);
      if (!(await ask({ title: `Send to ${who ?? people(n)}?`, body: `<b>${esc(msg.p_title)}</b><br>${esc(msg.p_body)}<br><br>It goes out as a push notification now and can't be unsent.`, confirm: who ? "Send" : `Send to ${n}`, danger: true }))) return false;
      const sent = await rpc("admin_announce", { ...msg, p_send: true });
      toast(`Sent to ${people(sent)}`);
      f.reset(); f.player.innerHTML = ""; sync(); $("#a-n").textContent = "";
    } catch (err) { toast(err.message, true); }
    finally { delete f.dataset.busy; }
  };
}

// ---------------------------------------------------------------- activity

async function loadActivity() {
  const el = $("#tab-activity");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const rows = await rpc("admin_activity");
  el.innerHTML = `<h2>Admin activity</h2><div class="card">${table(rows, ["created_at", "admin", "action", "target", "detail"])}</div>`;
}

// ---------------------------------------------------------------- safety

async function loadSafety() {
  const el = $("#tab-safety");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const [reports, alerts, sandbag, kids, feedback] = await Promise.all([
    rpc("admin_reports"), rpc("admin_alerts"), rpc("admin_sandbag_summary"), rpc("admin_kids_turning_18"), rpc("admin_feedback"),
  ]);
  el.innerHTML = `
    <h2>Player reports</h2>
    <div class="card">${(reports ?? []).length ? `<table><tr><th>Reported</th><th>By</th><th>Reason</th><th>Note</th><th>When</th><th></th></tr>${reports
      .map((r) => `<tr><td>${esc(r.reported)}</td><td>${esc(r.reporter)}</td><td>${esc(r.reason)}</td><td>${esc(r.note)}${r.resolution_note ? `<div class="muted small">Resolved: ${esc(r.resolution_note)}</div>` : ""}</td><td>${when(r.created_at)}</td><td>${r.resolved ? '<span class="pill good">Resolved</span>' : `<button class="btn" data-resolve="${r.id}">Resolve</button>`}</td></tr>`)
      .join("")}</table>` : `<p class="muted">No reports.</p>`}</div>
    <h2>Doubles alerts</h2><div class="card">${(alerts ?? []).length ? `<table><tr><th>Alert</th><th>When</th><th></th></tr>${alerts
      .map((a) => `<tr><td>${esc((a.kind ?? "").replaceAll("_", " "))}<div class="muted small">${esc(typeof a.detail === "object" && a.detail !== null ? JSON.stringify(a.detail) : a.detail ?? "")}</div></td><td>${when(a.created_at)}</td><td>${a.acknowledged_at ? '<span class="pill good">Seen</span>' : `<button class="btn" data-ack="${a.id}">Mark seen</button>`}</td></tr>`)
      .join("")}</table>` : `<p class="muted">No alerts.</p>`}</div>
    <h2>Sandbagger flags</h2><div class="card">${table(sandbag)}</div>
    <h2>Kids turning 18 soon</h2><div class="card">${table(kids)}</div>
    <h2>Feedback</h2><div class="card">${table(feedback, ["player", "message", "app_version", "created_at"])}</div>`;
  el.querySelectorAll("[data-resolve]").forEach((b) => (b.onclick = async () => {
    const note = await ask({ title: "Resolve this report?", input: "Resolution note (optional)", confirm: "Resolve" });
    if (note === null) return;
    try { await rpc("admin_resolve_report", { p_id: b.dataset.resolve, p_note: note }); toast("Report resolved"); loadSafety(); }
    catch (e) { toast(e.message, true); }
  }));
  el.querySelectorAll("[data-ack]").forEach((b) => (b.onclick = async () => {
    try { await rpc("admin_ack_alert", { p_alert: b.dataset.ack }); toast("Marked seen"); loadSafety(); }
    catch (e) { toast(e.message, true); }
  }));
}

// ---------------------------------------------------------------- settings

async function loadSettings() {
  const el = $("#tab-settings");
  el.innerHTML = `<p class="muted">Loading…</p>`;
  const [kidAlerts, storeUrl, ml] = await Promise.all([
    rpc("admin_get_setting", { p_key: "kid_age_alerts" }), rpc("admin_get_setting", { p_key: "app_store_url" }), rpc("admin_ml_scoreboard"),
  ]);
  el.innerHTML = `
    <h2>App settings</h2>
    <div class="card">
      <label class="row" style="flex-direction:row;font-size:15px;color:var(--text)"><input type="checkbox" id="kid-alerts" ${kidAlerts === "on" ? "checked" : ""} style="width:auto">
        Tell parents when a family member is about to turn 18</label>
      <p class="muted small">Daily at 9:30 UTC. Parents get a reminder to hand the account over.</p>
    </div>
    <div class="card">
      <label>App Store link used in invite texts<input id="store-url" value="${esc(storeUrl)}"></label>
      <div class="row" style="margin-top:8px"><button class="btn" id="save-url">Save link</button></div>
    </div>
    <h2>ML win-chance forecasts (shadow mode)</h2>
    <div class="card"><p class="muted small">Hidden from players. Scored on real adult singles matches as results come in; lower log loss is better, 0.693 is a coin flip.</p><pre>${esc(JSON.stringify(ml, null, 2))}</pre></div>`;
  $("#kid-alerts").onchange = async (e) => {
    const on = e.target.checked;
    if (!(await ask({ title: on ? "Turn on parent alerts?" : "Turn off parent alerts?",
        body: on ? "Every morning, parents of family members about to turn 18 get a reminder to hand the account over." : "Parents stop getting the turning-18 reminder.", confirm: on ? "Turn on" : "Turn off" }))) { e.target.checked = !on; return; }
    try { await rpc("admin_set_setting", { p_key: "kid_age_alerts", p_value: e.target.checked ? "on" : "off" }); toast(e.target.checked ? "Parent alerts on" : "Parent alerts off"); }
    catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
  };
  $("#save-url").onclick = async () => {
    if (!(await ask({ title: "Save the App Store link?", body: `Invite texts will link to ${esc($("#store-url").value.trim())}.`, confirm: "Save link" }))) return false;
    try { await rpc("admin_set_setting", { p_key: "app_store_url", p_value: $("#store-url").value.trim() }); toast("Saved"); }
    catch (err) { toast(err.message, true); }
  };
}

sb.auth.onAuthStateChange((event) => { if (event === "SIGNED_OUT") showSignIn(); });
boot();
