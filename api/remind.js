// Sends a "meet tomorrow" notification the evening before each meet on the schedule.
// Vercel runs this once a day (see vercel.json) and signs the request with CRON_SECRET.
// Needs three Vercel environment variables: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and CRON_SECRET
// (CRON_SECRET must match the reminder password in meet-reminders-update.sql).
const webpush = require("web-push");

const SUPABASE_URL = "https://iezgnjhpegstffzqvksd.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_1rbCqEK3ZUqDQIITF5ppAg_rFdS9PLt";

module.exports = async (req, res) => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, CRON_SECRET } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !CRON_SECRET) return res.status(500).json({ error: "setup", message: "Add VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and CRON_SECRET in Vercel." });
  if ((req.headers.authorization || "") !== `Bearer ${CRON_SECRET}`) return res.status(401).json({ error: "Not allowed" });

  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`, "Content-Type": "application/json" };
  const rpc = (fn, args) => fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(args) });
  try {
    const r = await rpc("jl_reminder_due", { token: CRON_SECRET });
    if (!r.ok) return res.status(500).json({ error: "setup", message: "Run meet-reminders-update.sql in Supabase, and check CRON_SECRET matches it.", detail: await r.text() });
    const due = await r.json();
    if (!due.meets.length) return res.status(200).json({ sent: 0, message: "No meet tomorrow (or reminders are off or already sent)." });

    const m = due.meets;
    const names = m.map(x => x.name + (x.location ? " in " + x.location : "")).join(" and ");
    const payload = JSON.stringify({
      title: (m.some(x => x.champ) ? "Championship meet tomorrow" : "Meet tomorrow").slice(0, 60),
      body: `${names} is tomorrow. Pack your bag tonight: spikes, uniform, water. Your meet-day warm-up will be in the app.`.slice(0, 300),
      url: "./"
    });

    webpush.setVapidDetails("https://duncanjumpsprogram.vercel.app", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const subs = due.subs;
    const results = await Promise.allSettled(subs.map(s =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 12, urgency: "normal" })));
    const gone = subs.filter((s, i) => results[i].status === "rejected" && [404, 410].includes(results[i].reason && results[i].reason.statusCode)).map(s => s.id);
    await rpc("jl_reminder_done", { token: CRON_SECRET, sent_for: due.date, gone });

    const sent = results.filter(x => x.status === "fulfilled").length;
    return res.status(200).json({ sent, failed: results.length - sent - gone.length, removed: gone.length, total: subs.length, meets: m.map(x => x.name) });
  } catch (e) {
    return res.status(500).json({ error: "send", message: String(e && e.message || e) });
  }
};
