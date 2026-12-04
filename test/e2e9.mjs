// Removing staff from RSS: upcoming shifts go back to cover requests; staff with history are archived, others deleted.
import { execSync } from "node:child_process";
const B = "http://localhost:8788", OWNER = "ruth@resourcefulruth.co.uk";
const OLD = "olga9@student.test", NEW = "nina9@student.test";
let fails = 0;
const call = async (who, path, method = "GET", body) => { const r = await fetch(B + path, { method, headers: { "x-dev-email": who, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); const ct = r.headers.get("content-type") || ""; return [r.status, ct.includes("json") ? await r.json() : await r.text()]; };
const ok = (c, l, x) => { console.log((c ? "PASS " : "FAIL ") + l + (c ? "" : " " + JSON.stringify(x)?.slice(0, 300))); if (!c) fails++; };
const sql = q => JSON.parse(execSync(`npx wrangler d1 execute rss-hub --local --json --command ${JSON.stringify(q)}`, { cwd: new URL("..", import.meta.url).pathname, stdio: ["ignore", "pipe", "ignore"] }).toString())[0].results;
const addDays = (d, n) => { const t = new Date(d + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
let s, r;
const today = new Date().toISOString().slice(0, 10);
[s, r] = await call(OWNER, "/api/clients", "PUT", { name: "Remove Nursery", charge_rate: "18.00" }); const cid = r.id;
for (const [e, n] of [[OLD, "Olga Old"], [NEW, "Nina New"]]) await call(OWNER, "/api/users", "PUT", { email: e, name: n, role: "staff", pay_rate: "13.00" });
const mk = async date => { const [, x] = await call(OWNER, "/api/shifts", "POST", { client_id: cid, date, start: "08:00", finish: "16:00", break_min: 30 }); return x.ids[0]; };
const past = await mk(addDays(today, 4)), future = await mk(addDays(today, 5));
sql(`UPDATE shifts SET date='${addDays(today, -3)}' WHERE id=${past}`);
sql(`UPDATE shifts SET status='filled', worker_email='${OLD}' WHERE id IN (${past},${future})`);

[s, r] = await call(OLD, "/api/users/" + encodeURIComponent(NEW) + "/remove"); ok(s === 403, "staff can't remove anyone", s);
[s, r] = await call(OWNER, "/api/users/" + encodeURIComponent(OWNER) + "/remove"); ok(s === 400, "can't remove yourself", r);

[s, r] = await call(OWNER, "/api/users/" + encodeURIComponent(OLD) + "/remove");
ok(s === 200 && r.mode === "archive" && r.upcoming === 1 && r.history === 1, "preview: one upcoming shift, history kept", r);
[s, r] = await call(OWNER, "/api/users/" + encodeURIComponent(OLD) + "/remove", "POST", { reason: "Left RSS" }); ok(s === 200 && r.mode === "archive", "staff with history removed (archived)", r);
const sh = sql(`SELECT id,status,worker_email FROM shifts WHERE id IN (${past},${future}) ORDER BY id`);
ok(sh[0].worker_email === OLD && sh[0].status === "filled", "past shift kept for payslips and invoices", sh);
ok(sh[1].worker_email === null && sh[1].status === "requested", "upcoming shift back to cover requests", sh);
[s, r] = await call(OWNER, "/api/staff"); const o = r.find(x => x.email === OLD);
ok(o && !o.active, "archived staff now inactive", o);
[s, r] = await call(OWNER, "/api/availability/team"); ok(!r.staff.some(x => x.email === OLD), "archived staff gone from availability view", r.staff.map(x => x.email));

[s, r] = await call(OWNER, "/api/users/" + encodeURIComponent(NEW) + "/remove"); ok(r.mode === "delete" && r.upcoming === 0, "preview: no history means full delete", r);
[s, r] = await call(OWNER, "/api/users/" + encodeURIComponent(NEW) + "/remove", "POST", {}); ok(s === 200, "staff with no history deleted", r);
ok(sql(`SELECT COUNT(*) n FROM users WHERE email='${NEW}'`)[0].n === 0, "record gone");
const aud = sql(`SELECT action FROM audit WHERE target IN ('${OLD}','${NEW}') AND action IN ('user_remove_archived','user_delete')`).map(x => x.action);
ok(aud.includes("user_remove_archived") && aud.includes("user_delete"), "both removals in the audit log", aud);

console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);
