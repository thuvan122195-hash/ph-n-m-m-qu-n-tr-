// Gọi Supabase từ máy chủ bằng khoá bí mật (SUPABASE_SECRET_KEY trong Vercel, không bao giờ ở code).
const URL = "https://vulszpepubwjgjfxqbed.supabase.co/rest/v1/";

async function db(path, opt = {}) {
  const k = String(process.env.SUPABASE_SECRET_KEY || "").trim();
  const r = await fetch(URL + path, {
    method: opt.method || "GET",
    headers: Object.assign({ apikey: k, Authorization: "Bearer " + k, "Content-Type": "application/json" }, opt.headers || {}),
    body: opt.body ? JSON.stringify(opt.body) : undefined,
  });
  const txt = await r.text();
  let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) throw new Error("Supabase " + r.status + ": " + (data && data.message || txt).toString().slice(0, 200));
  return data;
}

module.exports = { db };
