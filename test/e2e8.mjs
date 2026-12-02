// Worked shifts added after the event, full invoice preview, and the invoice lock. Run after e2e.mjs.
const B = process.env.BASE || "http://localhost:8788", OWNER = "ruth@resourcefulruth.co.uk", MGR = "carley@nursery.test", ADA = "ada@student.test", BEN = "ben@student.test";
let fails = 0;
const call = async (who, path, method = "GET", body) => { const r = await fetch(B + path, { method, headers: { "x-dev-email": who, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); const ct = r.headers.get("content-type") || ""; return [r.status, ct.includes("json") ? await r.json() : await r.text()]; };
const ok = (c, l, x) => { console.log((c ? "PASS " : "FAIL ") + l + (c ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const d = n => { const t = new Date(); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
let [s, r] = await call(OWNER, "/api/clients"); const cid = r[0].id;
const base = { client_id: cid, start: "08:00", finish: "16:00", break_min: 30, reason: "Worked before the RSS Hub went live" };
[s, r] = await call(MGR, "/api/shifts/worked", "POST", { ...base, worker_email: ADA, date: d(-20) }); ok(s === 403, "manager can't add worked shifts", r);
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: ADA, date: d(3) }); ok(s === 400, "no future dates", r);
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: ADA, date: d(-20), reason: "" }); ok(s === 400, "reason required", r);
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: ADA, date: d(-20), act_finish: "17:00" }); ok(s === 200 && r.approved, "Ada's worked shift added, approved", r); const w1 = r.id;
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: ADA, date: d(-20), start: "12:00", finish: "18:00" }); ok(s === 400 && /already has a shift/.test(r.error), "overlap (duplicate) blocked", r);
[s, r] = await call(OWNER, `/api/shifts/${w1}`); ok(r.status === "filled" && r.ts_status === "approved" && r.act_finish === "17:00" && r.pay_rate === 1250 && r.charge_rate === 1850 && /^Added after the event/.test(r.ts_comment), "stored as booked with approved hours and current rates", r);
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: BEN, date: d(-19) }); ok(s === 409 && r.blockers?.length, "not-cleared worker flagged", r);
[s, r] = await call(OWNER, "/api/shifts/worked", "POST", { ...base, worker_email: BEN, date: d(-19), acknowledge: true, pay_rate: "11.00", charge_rate: "17.00", approved: false }); ok(s === 200 && !r.approved, "recorded anyway, sent to nursery", r); const w2 = r.id;
[s, r] = await call(OWNER, `/api/shifts/${w2}`); ok(r.ts_status === "submitted" && r.pay_rate === 1100 && r.charge_rate === 1700 && r.override_by === OWNER, "custom rates kept, override logged", r);
[s, r] = await call(MGR, `/api/shifts/${w2}/approve`, "POST", {}); ok(s === 200, "manager approves the added hours", r);
[s, r] = await call(OWNER, `/api/pay?from=${d(-21)}&to=${d(-18)}`); ok(r.workers.length === 2 && r.totals.basic === Math.round(8.5 * 1250) + Math.round(7.5 * 1100), "both appear in payroll", r.totals);
// preview: full invoice, nothing saved
const [, before] = await call(OWNER, "/api/invoices"), [, st0] = await call(OWNER, "/api/settings");
[s, r] = await call(OWNER, `/api/invoices/preview?client=${cid}&from=${d(-21)}&to=${d(-18)}`);
const net = Math.round(8.5 * 1850) + Math.round(7.5 * 1700);
ok(s === 200 && r.draft && r.lines.length === 2 && r.net === net && r.number === `RSS-${String(st0.next_invoice).padStart(4, "0")}` && r.settings && r.client_name, "preview has full invoice", r);
const total = r.total;
const [, after] = await call(OWNER, "/api/invoices"), [, st1] = await call(OWNER, "/api/settings");
ok(after.length === before.length && st1.next_invoice === st0.next_invoice, "preview creates nothing", { a: after.length, b: before.length });
[s, r] = await call(MGR, `/api/invoices/preview?client=${cid}&from=${d(-21)}&to=${d(-18)}`); ok(s === 403, "manager can't preview invoices", r);
// correct hours after preview, then the old preview total is refused
[s, r] = await call(OWNER, `/api/shifts/${w1}/correct`, "POST", { start: "08:00", finish: "16:30", break_min: 30, reason: "Manager confirmed 16:30" }); ok(s === 200, "approved hours still correctable before invoicing", r);
[s, r] = await call(OWNER, "/api/invoices", "POST", { client_id: cid, from: d(-21), to: d(-18), expect_total: total }); ok(s === 400 && /changed since you previewed/.test(r.error), "stale preview refused", r);
[s, r] = await call(OWNER, `/api/invoices/preview?client=${cid}&from=${d(-21)}&to=${d(-18)}`);
[s, r] = await call(OWNER, "/api/invoices", "POST", { client_id: cid, from: d(-21), to: d(-18), expect_total: r.total }); ok(s === 200, "invoice created from fresh preview", r); const inv = r;
[s, r] = await call(OWNER, `/api/shifts/${w1}`); ok(r.invoice_number === inv.number, "shift shows its invoice number", r.invoice_number);
[s, r] = await call(OWNER, `/api/shifts/${w1}/correct`, "POST", { start: "08:00", finish: "16:00", break_min: 30, reason: "x" }); ok(s === 400, "hours locked once invoiced", r);
[s, r] = await call(OWNER, `/api/invoices/${inv.id}`); ok(r.lines.length === 2 && r.net === Math.round(8 * 1850) + Math.round(7.5 * 1700), "invoice matches corrected hours", r.net);
console.log(fails ? `${fails} FAILED` : "ALL PASSED (worked shifts & invoice preview)"); process.exitCode = fails ? 1 : 0;
