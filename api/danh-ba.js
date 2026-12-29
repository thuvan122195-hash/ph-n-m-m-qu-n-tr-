// Nhận danh sách khách hàng, nhà cung cấp, vệ tinh từ Google Sheet: ai mới thì thêm, ô nào Sheet đổi thì sửa, không xoá ai.
// GET (chỉ Giám đốc): lấy đoạn mã dán vào Apps Script một lần, lo luôn cả bảng giá gia công. Địa chỉ Sheet nằm trong bảng danh_ba_nguon.
const crypto = require("crypto");
const { db } = require("./_db");
const { DOC, BANG, ghep } = require("./_danh-ba");
const { napKho } = require("./_kho-link");
const KHOA_CONG_KHAI = "sb_publishable_ov_B2wedxoZymZQ-j7DKxA_LOkRqXxl", WEB = "https://ph-n-m-m-qu-n-tr-van-db91.vercel.app";
const ma = (ten) => crypto.createHash("sha256").update(ten + ":" + process.env.SUPABASE_SECRET_KEY).digest("hex").slice(0, 48);

const doanMa = (nguon) => `var NGUON = ${JSON.stringify(nguon.map((n) => ({ loai: n.loai, id: n.sheet_id, tab: n.tab })), null, 2)};
function capNhatApp() {
  NGUON.forEach(function (n) {
    try {
      var tep = SpreadsheetApp.openById(n.id), url = "${WEB}/api/danh-ba", ma = "${ma("vansilk-danh-ba")}", gui;
      if (n.loai === "gia") {
        url = "${WEB}/api/bang-gia"; ma = "${ma("vansilk-bang-gia")}"; gui = { tabs: {} };
        tep.getSheets().forEach(function (s) { gui.tabs[s.getName()] = s.getDataRange().getValues(); });
      } else if (n.loai === "kho") {
        gui = { loai: "kho", tabs: {} };
        tep.getSheets().forEach(function (s) { gui.tabs[s.getName()] = s.getDataRange().getValues(); });
      } else {
        var t = tep.getSheets().filter(function (s) { return s.getName().trim() === n.tab.trim(); })[0];
        if (!t) throw new Error("Không thấy trang " + n.tab);
        gui = { loai: n.loai, dong: t.getDataRange().getValues() };
      }
      var r = UrlFetchApp.fetch(url, { method: "post", contentType: "application/json", headers: { "x-ma-gui": ma }, payload: JSON.stringify(gui), muteHttpExceptions: true });
      Logger.log(n.loai + ": " + r.getContentText());
    } catch (e) { Logger.log(n.loai + " LỖI: " + e.message); }
  });
}
function batTuDong() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("capNhatApp").timeBased().everyHours(1).create();
  capNhatApp();
}`;

async function nap(loai, dong) {
  const bang = BANG[loai], doc = DOC[loai](dong);
  if (!doc.ds.length) throw new Error("Danh sách trống, không đụng gì tới app.");
  const { them, sua, bao } = ghep(loai, doc, await db(bang + "?select=*"));
  if (them.length) { // gửi một lượt thì mọi dòng phải đủ cột như nhau
    const cot = [...new Set(them.flatMap(Object.keys))];
    await db(bang, { method: "POST", body: them.map((r) => Object.fromEntries(cot.map((c) => [c, r[c] === undefined ? (c === "ten_khac" ? [] : null) : r[c]]))), headers: { Prefer: "return=minimal" } });
  }
  for (const s of sua) await db(`${bang}?id=eq.${s.id}`, { method: "PATCH", body: s.p, headers: { Prefer: "return=minimal" } });
  await db(`danh_ba_nguon?loai=eq.${loai}`, { method: "PATCH", body: { so_dong: doc.ds.length, lan_cuoi: new Date().toISOString(), bao: bao.slice(0, 40) }, headers: { Prefer: "return=minimal" } });
  return { loai, tong: doc.ds.length, them: them.length, sua: sua.filter((s) => Object.keys(s.p).some((k) => k !== "nguon_sheet")).length, bao: bao.length };
}

module.exports = async (req, res) => {
  try {
    if (req.method === "GET") {
      const r = await fetch("https://vulszpepubwjgjfxqbed.supabase.co/rest/v1/rpc/quyen_hop_dong", { method: "POST", headers: { apikey: KHOA_CONG_KHAI, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/json" }, body: "{}" });
      if (!r.ok || (await r.json()) !== "duyet") return res.status(403).json({ loi: "Chỉ Giám đốc lấy được đoạn mã này." });
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({ ma: doanMa(await db("danh_ba_nguon?select=loai,sheet_id,tab&order=loai")) });
    }
    if (req.method !== "POST") return res.status(405).json({ loi: "Không nhận" });
    const a = Buffer.from(String(req.headers["x-ma-gui"] || "")), b = Buffer.from(ma("vansilk-danh-ba"));
    if (!process.env.SUPABASE_SECRET_KEY || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(403).json({ loi: "Sai mã gửi." });
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (body.loai === "kho" && body.tabs && Object.values(body.tabs).every((t) => Array.isArray(t) && t.every(Array.isArray))) return res.status(200).json(await napKho(body.tabs));
    if (!Object.prototype.hasOwnProperty.call(DOC, body.loai) || !Array.isArray(body.dong) || !body.dong.every(Array.isArray)) return res.status(400).json({ loi: "Không có dữ liệu bảng." });
    res.status(200).json(await nap(body.loai, body.dong));
  } catch (err) { console.error("DANH BA LOI", err.message); res.status(500).json({ loi: "Chưa nạp được: " + err.message.slice(0, 200) }); }
};
module.exports.nap = nap;
