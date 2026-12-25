// Nhận bảng giá gia công + định mức từ Google Sheet (đoạn mã gắn trong Sheet tự gửi sang mỗi khi Sheet đổi).
// Mã gửi suy ra từ khoá bí mật của máy chủ, chỉ Giám đốc đăng nhập mới lấy được đoạn mã này (GET).
const crypto = require("crypto");
const { db } = require("./_db");
const { docBang } = require("./_bang-gia");
const KHOA_CONG_KHAI = "sb_publishable_ov_B2wedxoZymZQ-j7DKxA_LOkRqXxl";
const maGui = () => crypto.createHash("sha256").update("vansilk-bang-gia:" + process.env.SUPABASE_SECRET_KEY).digest("hex").slice(0, 48);

const doanMa = () => `function guiBangGia() {
  var tabs = {};
  SpreadsheetApp.getActive().getSheets().forEach(function (s) { tabs[s.getName()] = s.getDataRange().getValues(); });
  var r = UrlFetchApp.fetch("https://ph-n-m-m-qu-n-tr-van-db91.vercel.app/api/bang-gia", { method: "post", contentType: "application/json",
    headers: { "x-ma-gui": "${maGui()}" }, payload: JSON.stringify({ tabs: tabs }), muteHttpExceptions: true });
  Logger.log(r.getContentText());
}
function batTuDong() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("guiBangGia").timeBased().everyHours(1).create();
  guiBangGia();
}`;

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const r = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/rest/v1/rpc/quyen_hop_dong", { method: "POST", headers: { apikey: KHOA_CONG_KHAI, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/json" }, body: "{}" });
      if (!r.ok || (await r.json()) !== "duyet") return res.status(403).json({ loi: "Chỉ Giám đốc lấy được đoạn mã này." });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ ma: doanMa() });
    }
    if (req.method !== "POST") return res.status(405).json({ loi: "Không nhận" });
    const a = Buffer.from(String(req.headers["x-ma-gui"] || "")), b = Buffer.from(maGui());
    if (!process.env.SUPABASE_SECRET_KEY || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).json({ loi: "Sai mã gửi." });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (!body.tabs || !Object.values(body.tabs).every((t) => Array.isArray(t) && t.every(Array.isArray))) return res.status(400).json({ loi: "Không có dữ liệu bảng." });
    const { gia, dm, bao } = docBang(body.tabs, await db("ve_tinh?select=ma,ten,ghi_chu"));
    const kq = await db("rpc/nap_bang_gia", { method: "POST", body: { p_gia: gia, p_dm: dm } });
    res.status(200).json({ ...kq, bao: bao.slice(0, 20) });
  } catch (err) { console.error("BANG GIA LOI", err.message); res.status(500).json({ loi: "Chưa nạp được: " + err.message.slice(0, 200) }); }
};
