// Reports published online. Staff publish a report from the planner (the same page that goes into the PDF); the business's portal
// users read it in the portal and can comment on a section or on the whole report; staff reply from the planner.
//
// Who sees what: the report and its comments are for the practice and that business's portal users who may see all its documents
// (administrators and standard users; not restricted users or signatories). Comments never change the report. A withdrawn report
// disappears from the portal, and its comments stay for the practice.
//
// The page itself is kept as a file (it can hold pictures), read through the server each time. The portal shows it in a sandboxed
// frame with no scripts, and any script in it is removed here first. Emails and notifications say a report or a comment is waiting,
// never what it says.
//
// Storage: one collection, `reports`: report records (kind "report") and comment records (kind "comment", with reportId).

const { newId } = require("./store.js");
const { canSee } = require("./rules.js");

class ReportError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const iso = (ms) => new Date(ms).toISOString();
const text = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, max);
const HTML_MAX = 25 * 1024 * 1024;
const ACTION = "documents.view";

/** The page as the portal may show it: no scripts, no inline event handlers, no links that run code. */
function cleanHtml(html) {
  return String(html || "")
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

function createReports({ audit, mailer, notices, files, now = () => Date.now(), practiceName = "Your accountant", notifyEmail = "", portalUrl = "" }) {
  const link = () => { const u = String((typeof portalUrl === "function" ? portalUrl() : portalUrl) || ""); return u ? `: ${u}` : "."; };
  const ev = (store, e) => audit.record(store, e);
  const safeSend = async (m) => { try { await mailer.send(m); return true; } catch { return false; } };

  const reports = (store, clientKey) => store.find("reports", (r) => r.kind === "report" && (!clientKey || r.clientKey === clientKey));
  const commentsOf = async (store, id) => (await store.find("reports", (c) => c.kind === "comment" && c.reportId === id)).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const unreadForClient = (r, userId) => r.lastBy !== userId && (r.count || 0) > (r.readBy?.[userId] || 0);
  const unreadForStaff = (r) => r.lastFrom === "client" && (r.count || 0) > (r.staffRead || 0);
  const view = (r, extra = {}) => ({ id: r.id, title: r.title, period: r.period, publishedAt: r.publishedAt, version: r.version, sections: r.sections || [], comments: r.count || 0, lastAt: r.lastAt || "", ...extra });
  const commentView = (c) => ({ id: c.id, at: c.at, from: c.from, name: c.name, sectionId: c.sectionId || "", text: c.text });
  const sectionsOf = (v) => (Array.isArray(v) ? v.slice(0, 60) : []).map((s) => ({ id: text(s && s.id, 60), title: text(s && s.title, 120) || "Untitled" })).filter((s) => s.id);

  async function recipients(store, clientKey) {
    const access = await store.find("access", (a) => a.clientKey === clientKey && a.status === "active");
    const users = new Map((await store.list("users")).map((u) => [u.id, u]));
    return access.filter((a) => canSee(a, ACTION, a.userId, { assignedTo: [] })).map((a) => users.get(a.userId)).filter((u) => u && u.status === "active" && u.email);
  }

  async function mine(store, access, user, id) {
    const r = await store.get("reports", text(id, 80));
    if (!r || r.kind !== "report" || r.status !== "published" || r.clientKey !== access.clientKey || !canSee(access, ACTION, user.id, { assignedTo: [] })) throw new ReportError(404, "not-found", "Not found");
    return r;
  }

  async function addComment(store, r, { from, userId = "", name, sectionId, words }) {
    const at = iso(now());
    const c = await store.insert("reports", { id: newId("rc-"), kind: "comment", reportId: r.id, clientKey: r.clientKey, at, from, userId, name, sectionId, text: words });
    const count = (r.count || 0) + 1;
    const patch = { lastAt: at, lastFrom: from, lastBy: userId, count };
    if (from === "client") patch.readBy = { ...(r.readBy || {}), [userId]: count };
    else patch.staffRead = count;
    return { report: await store.update("reports", r.id, patch, r.rev), comment: c };
  }
  const checkWords = (r, { sectionId, text: body }) => {
    const words = text(body, 2000);
    if (!words) throw new ReportError(400, "empty", "Write a comment first");
    const sec = text(sectionId, 60);
    if (sec && !(r.sections || []).some((s) => s.id === sec)) throw new ReportError(400, "bad-section", "That part of the report wasn't found");
    return { words, sec };
  };

  // ---------------------------------------------------------------- the client side
  async function listForClient(store, access, user) {
    if (!canSee(access, ACTION, user.id, { assignedTo: [] })) return { reports: [], unread: 0 };
    const all = (await reports(store, access.clientKey)).filter((r) => r.status === "published").sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1));
    return { reports: all.map((r) => view(r, { unread: unreadForClient(r, user.id) })), unread: all.filter((r) => unreadForClient(r, user.id)).length };
  }

  /** Opening a report marks its comments read for this person. */
  async function open(store, access, user, id) {
    let r = await mine(store, access, user, id);
    const bytes = await files.get(r.path);
    if (!bytes) throw new ReportError(404, "not-found", "This report isn't available any more. Please ask the practice.");
    if (unreadForClient(r, user.id)) r = await store.update("reports", r.id, { readBy: { ...(r.readBy || {}), [user.id]: r.count } }, r.rev);
    await ev(store, { type: "report.viewed", source: "portal", userId: user.id, actor: user.email, clientKey: r.clientKey, recordId: r.id, meta: { version: r.version } });
    return { report: view(r, { unread: false }), html: cleanHtml(Buffer.from(bytes).toString("utf8")), comments: (await commentsOf(store, r.id)).map(commentView) };
  }

  async function comment(store, access, user, id, body) {
    const r = await mine(store, access, user, id);
    const { words, sec } = checkWords(r, body || {});
    const out = await addComment(store, r, { from: "client", userId: user.id, name: user.name || user.email, sectionId: sec, words });
    await ev(store, { type: "report.comment", source: "portal", userId: user.id, actor: user.email, clientKey: r.clientKey, recordId: r.id, meta: { chars: words.length } });
    if (notifyEmail) await safeSend({ to: notifyEmail, subject: "Portal: a client commented on a report", text: `${user.name || user.email} commented on a report.\n\nRead and reply in xproflow, under the client's Reporting › Reports.` });
    for (const u of await recipients(store, r.clientKey)) if (u.id !== user.id) await notices.create(store, { userId: u.id, clientKey: r.clientKey, text: "A colleague commented on a report", link: "reports" });
    return { report: view(out.report, { unread: false }), comments: (await commentsOf(store, r.id)).map(commentView) };
  }

  // ---------------------------------------------------------------- the practice side
  async function tellClients(store, clientKey, words, subject) {
    let told = 0;
    for (const u of await recipients(store, clientKey)) {
      await notices.create(store, { userId: u.id, clientKey, text: words, link: "reports" });
      if (await safeSend({ to: u.email, subject: `${practiceName}: ${subject}`, text: `Hello ${u.name || ""},\n\n${words} in your secure portal${link()}\n\nFor your security the report itself isn't in this email.\n\n${practiceName}` })) told++;
    }
    return told;
  }

  /** Publish (or publish again) a report: the same planner report for the same business is one record, with a new version each time. */
  async function publish(store, staff, b) {
    const clientKey = text(b.clientKey, 60), plannerId = text(b.reportId, 80), title = text(b.title, 160);
    if (!/^[A-Za-z0-9_-]{1,60}$/.test(clientKey) || !plannerId) throw new ReportError(400, "bad-report", "Choose a client and a report");
    if (!title) throw new ReportError(400, "bad-title", "The report needs a name");
    const html = String(b.html || "");
    if (!html.trim()) throw new ReportError(400, "empty", "The report has nothing in it");
    if (Buffer.byteLength(html) > HTML_MAX) throw new ReportError(413, "too-big", "The report is too big to publish online (25 MB at most). Use smaller pictures.");
    const at = iso(now());
    const have = (await store.find("reports", (r) => r.kind === "report" && r.clientKey === clientKey && r.plannerId === plannerId))[0];
    const version = (have?.version || 0) + 1;
    const id = have?.id || newId("rp-");
    const path = `${store.practiceId}/${clientKey}/reports/${id}/v${version}.html`;
    await files.put(path, Buffer.from(cleanHtml(html), "utf8"), "text/html");
    const rec = { title, period: text(b.period, 60), sections: sectionsOf(b.sections), path, version, publishedAt: at, by: staff.name, status: "published" };
    const r = have ? await store.update("reports", have.id, rec, have.rev) : await store.insert("reports", { id, kind: "report", clientKey, plannerId, count: 0, staffRead: 0, readBy: {}, ...rec });
    await ev(store, { type: have ? "report.republished" : "report.published", source: "staff", actor: staff.name, clientKey, recordId: r.id, meta: { version } });
    const told = b.notify === false ? 0 : await tellClients(store, clientKey, have ? "An updated report is ready" : "A new report is ready", have ? "an updated report is ready" : "a new report is ready");
    return { report: view(r), told };
  }

  async function staffGet(store, id) {
    const r = await store.get("reports", text(id, 80));
    if (!r || r.kind !== "report") throw new ReportError(404, "not-found", "Not found");
    return r;
  }

  async function withdraw(store, staff, id) {
    const r = await staffGet(store, id);
    const u = await store.update("reports", r.id, { status: "withdrawn", withdrawnAt: iso(now()), withdrawnBy: staff.name }, r.rev);
    await ev(store, { type: "report.withdrawn", source: "staff", actor: staff.name, clientKey: r.clientKey, recordId: r.id });
    return { report: view(u, { status: u.status }) };
  }

  async function staffList(store, { clientKey = "" } = {}) {
    return (await reports(store, clientKey)).sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1))
      .map((r) => ({ ...view(r, { unread: unreadForStaff(r) }), clientKey: r.clientKey, plannerId: r.plannerId, status: r.status }));
  }

  async function staffOpen(store, id) {
    let r = await staffGet(store, id);
    if (unreadForStaff(r)) r = await store.update("reports", r.id, { staffRead: r.count }, r.rev);
    return { report: { ...view(r, { unread: false }), clientKey: r.clientKey, plannerId: r.plannerId, status: r.status }, comments: (await commentsOf(store, r.id)).map(commentView) };
  }

  async function staffReply(store, staff, id, body) {
    const r = await staffGet(store, id);
    const { words, sec } = checkWords(r, body || {});
    const out = await addComment(store, r, { from: "staff", name: staff.name, sectionId: sec, words });
    await ev(store, { type: "report.comment", source: "staff", actor: staff.name, clientKey: r.clientKey, recordId: r.id, meta: { chars: words.length } });
    const told = body.notify === false || r.status !== "published" ? 0 : await tellClients(store, r.clientKey, `${practiceName} replied to a comment on a report`, "a reply on your report");
    return { report: { ...view(out.report, { unread: false }), clientKey: r.clientKey, status: r.status }, comments: (await commentsOf(store, r.id)).map(commentView), told };
  }

  /** Reports with comments waiting for the practice, for the Portal overview. */
  async function attention(store, reader) {
    const clients = new Map((await reader.clients()).map((c) => [c.Key, c]));
    return (await reports(store)).filter(unreadForStaff).map((r) => ({ kind: "report", at: r.lastAt, text: `New comment from ${clients.get(r.clientKey)?.Title || r.clientKey} on "${r.title}".`, link: `#/reporting/${encodeURIComponent(r.clientKey)}/reports` }));
  }

  return { listForClient, open, comment, publish, withdraw, staffList, staffOpen, staffReply, attention, cleanHtml };
}

module.exports = { createReports, ReportError, cleanHtml };
