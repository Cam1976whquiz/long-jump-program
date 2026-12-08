// Sends Coach's announcement to every phone that turned on notifications.
// Only a signed-in coach can call it: the app passes the coach's login, and Supabase checks it.
// Needs two Vercel environment variables: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.
const webpush = require("web-push");

const SUPABASE_URL = "https://iezgnjhpegstffzqvksd.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_1rbCqEK3ZUqDQIITF5ppAg_rFdS9PLt";

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return res.status(500).json({ error: "setup", message: "Notification keys are not set in Vercel yet." });
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in as coach first." });

  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: auth, "Content-Type": "application/json" };
  try {
    const check = await fetch(`${SUPABASE_URL}/rest/v1/rpc/jl_is_coach`, { method: "POST", headers, body: "{}" });
    if (!check.ok || (await check.json()) !== true) return res.status(403).json({ error: "Only the coach can send notifications." });

    const r = await fetch(`${SUPABASE_URL}/rest/v1/jl_push_subs?select=id,endpoint,p256dh,auth`, { headers });
    if (!r.ok) return res.status(500).json({ error: "setup", message: "Couldn't read the phone list. Run the notifications update in Supabase." });
    const subs = await r.json();

    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch (x) { body = {}; } }
    const payload = JSON.stringify({
      title: String((body && body.title) || "Duncan Jumps").slice(0, 60),
      body: String((body && body.body) || "New announcement from Coach").slice(0, 300),
      url: "./"
    });

    webpush.setVapidDetails("https://duncanjumpsprogram.vercel.app", VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const results = await Promise.allSettled(subs.map(s =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: "high" })));

    // Phones that turned notifications off (or deleted the app) are removed from the list
    const gone = subs.filter((s, i) => results[i].status === "rejected" && [404, 410].includes(results[i].reason && results[i].reason.statusCode)).map(s => s.id);
    if (gone.length) await fetch(`${SUPABASE_URL}/rest/v1/jl_push_subs?id=in.(${gone.join(",")})`, { method: "DELETE", headers });

    const sent = results.filter(x => x.status === "fulfilled").length;
    return res.status(200).json({ sent, failed: results.length - sent - gone.length, removed: gone.length, total: subs.length });
  } catch (e) {
    return res.status(500).json({ error: "send", message: String(e && e.message || e) });
  }
};
