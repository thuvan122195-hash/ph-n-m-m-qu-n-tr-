// Nhận tên vải: đơn và sổ cắt ghi số màu quen miệng ("kem 34"), kho ghi mã bảng màu (G1179-34 · VẢI TÔ CHÂU KEM 34).
// 30/12/2026 kho đổi mã 18501 sang G1179: mã và số màu cũ nằm ở ghi_chu ("Mã cũ:", "Gọi khác:") để đơn ghi kiểu cũ vẫn ra đúng cuộn.
// Tìm theo loại vải + chữ màu + số màu. Không ra đúng MỘT mã thì trả danh sách để hỏi, không đoán.
const boDau = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const chu = (s) => boDau(s).toLowerCase();
const gon = (s) => boDau(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
const MAU = ["den", "trang", "kem", "do", "xanh", "nau", "tim", "hong", "vang", "xam", "be", "da", "gold", "reu", "navy", "cam", "bac"];
const DONG_NGHIA = { silver: "xam", ghi: "xam", nude: "da", choco: "nau" };
// Ánh kim nằm chung cuộn mã 6213 với tráng gương nên coi là một nhóm.
const LOAI = [["phuoc thinh", /phuoc thinh/], ["phi thun", /phi thun/], ["lot", /\blot\b/], ["voan", /voan/], ["trang guong", /trang guong|anh kim/], ["to chau", /to chau/], ["mango", /mango/], ["gam", /\bgam\b/]];
const MA = /[A-Z]{0,4}\d{3,6}-\d+(?:[A-Z]\b)?/i; // 18501-12, G1179-76, G1179-26B

const loaiVai = (s) => { const c = chu(s); return LOAI.filter(([, r]) => r.test(c)).map(([t]) => t); };
function boLoai(s) { return chu(s).replace(/trang guong|anh kim|to chau|phi thun|phuoc thinh|voan|mango/g, " "); }
function chuMau(s) {
  const t = boLoai(s).replace(/\d+/g, " ").split(/[^a-z]+/).map((x) => DONG_NGHIA[x] || x).filter((x) => MAU.includes(x));
  return new Set(t);
}
const soMau = (s) => new Set((boLoai(s).replace(/\bs0+\d+\b/g, " ").match(/\d+/g) || []).map(Number));
// "xanh navy" với "navy", "vàng gold" với "gold", "rêu" với "xanh rêu" là một họ.
const HO = { gold: "vang", navy: "xanh", bac: "xam" };
const chung = (a, b) => [...a].some((x) => b.has(x) || b.has(HO[x])) || [...b].some((x) => a.has(HO[x])) || (a.size === 1 && a.has("reu") && b.has("xanh")) || (b.size === 1 && b.has("reu") && a.has("xanh"));

// "Be 1 (ren trắng)", "Đen ren đen": chữ sau "ren" là màu ren, không phải màu vải.
const REN = /[\s(]+ren\s+([^()\d,;]+)\)?/i;
const boRen = (s) => String(s || "").normalize("NFC").replace(REN, " ").trim();
const mauRen = (s) => { const m = String(s || "").normalize("NFC").match(REN); return m ? [...chuMau(m[1])].sort().join("+") : ""; };
const tenMau = (s) => gon(boLoai(String(s || "").replace(new RegExp(MA.source, "gi"), " ")));
const goiKhac = (v) => { const m = String(v.ghi_chu || "").match(/Gọi khác: ([^\n]*)/); return m ? m[1].split(";").map((x) => x.trim()).filter(Boolean) : []; };

const maCu = (v) => { const m = String(v.ghi_chu || "").match(/Mã cũ: ([^\n]*)/); return m ? m[1].split(";").map(gon).filter(Boolean) : []; };
const soVai = (v) => new Set([soMau(v.ten), ...goiKhac(v).map(soMau)].flatMap((s) => [...s]));

// ds = vật tư trong kho; mau = chữ màu ghi trên đơn / sổ cắt; goiY = chất liệu hay tên vải trong định mức.
function timVai(ds, mau, goiY) {
  mau = boRen(mau);
  const vai = ds.filter((v) => v.loai === "vai"), ma = String(mau || "").match(MA);
  if (ma) { const k = gon(ma[0]), dung = vai.filter((v) => gon(v.ma_vai + v.ma_mau) === k), r = dung.length ? dung : vai.filter((v) => maCu(v).includes(k)); if (r.length === 1) return { v: r[0], theoMa: true }; return { loi: "kho không có mã " + ma[0].toUpperCase() }; }
  let l = loaiVai(mau); if (!l.length) l = loaiVai(goiY);
  if (l.includes("lot")) l = ["lot"];
  const trongLoai = l.length === 1 ? vai.filter((v) => { const x = loaiVai(v.ten); return l[0] === "lot" ? x.includes("lot") : x.includes(l[0]) && !x.includes("lot"); }) : vai.filter((v) => !loaiVai(v.ten).includes("lot"));
  const nho = trongLoai.filter((v) => goiKhac(v).some((g) => tenMau(g) === tenMau(mau) && (!loaiVai(g).length || l.length !== 1 || loaiVai(g)[0] === l[0])));
  if (nho.length === 1) return { v: nho[0] };
  const c = chuMau(mau), n = [...soMau(mau)].pop();
  if (n === undefined && !c.size) return { loi: "chưa ghi màu" };
  let r;
  if (n !== undefined) {
    const soTen = trongLoai.filter((v) => soVai(v).has(n));
    const coSo = [...new Set([...soTen, ...trongLoai.filter((v) => +v.ma_mau === n)])];
    r = c.size ? coSo.filter((v) => { const m = chuMau(v.ten); return !m.size || chung(c, m); }) : coSo;
    if (!r.length && coSo.length) return { loi: "số " + n + " trong kho là màu khác", ung: coSo };
    // Cùng số, cùng họ màu: ưu tiên đúng y chữ màu ("đỏ 73" ≠ "xám 73"), vẫn còn nhiều thì hỏi.
    if (r.length > 1 && c.size) { const y = r.filter((v) => { const m = chuMau(v.ten); return m.size === c.size && [...c].every((x) => m.has(x)); }); if (y.length) r = y; }
  } else r = trongLoai.filter((v) => { const m = chuMau(v.ten); return m.size === c.size && [...c].every((x) => m.has(x)); });
  if (r.length > 1 && !/anh kim/.test(chu(mau + " " + goiY))) { const y = r.filter((v) => !/anh kim/.test(chu(v.ten))); if (y.length) r = y; }
  if (r.length === 1) return { v: r[0] };
  if (r.length) return { loi: "kho có nhiều mã giống nhau", ung: r };
  const gan = c.size ? trongLoai.filter((v) => { const m = chuMau(v.ten); return m.size && chung(c, m); }) : [];
  return { loi: "chưa thấy trong kho", ung: l.length === 1 && gan.length <= 4 ? gan : [] };
}
// Dây kéo trong kho: "DK25 62-ĐỎ ĐẬM/12/73" = dài 25 cm, sợi số 62, dùng cho vải đỏ 12 và 73.
const DAI = /(?:^|[^\d])(25|40|60)(?!\d)/;
const daiKeo = (v) => (String(v.ma_vai).match(/^DK\s?(25|40|60)/i) || String(v.ten || "").match(/^DK\s?(25|40|60)/i) || [])[1];
function mauKeo(v) {
  const rieng = (String(v.ma_vai).match(/^DK\s?(?:25|40|60)[\s-]*(\d+)/i) || [])[1], t = String(v.ten || "").replace(/^DK\s*[\d\s-]*/i, "");
  const n = soMau(t); n.delete(+rieng); // "TÍM 65" của sợi số 65 không phải vải số 65
  return { n, c: chuMau(t) };
}
// can = chữ trên phiếu ("25 Dây kéo giọt nước"), vai = cuộn vải đã nhận ra (hoặc { ten: "Đỏ 73" } khi vải khách đưa).
// bang = bảng mau_day_keo của kho (30/12/2026): mỗi màu vải một số dây, có mã riêng cho dài 25, 40, 60. Vải có trong bảng thì theo bảng, không dò tên nữa.
const soDay = (v) => +(String(v.ma_vai).match(/^DK\s?(?:25|40|60)[\s-]*(\d+)/i) || [])[1] || 0;
function timKeo(ds, can, vai, bang = []) {
  const dai = (String(can).match(DAI) || [])[1], keo = ds.filter((v) => v.loai === "phu_lieu" && daiKeo(v));
  const b = vai.ma_vai && bang.find((x) => x.so_day && x.ma_vai === vai.ma_vai && x.ma_mau === (vai.ma_mau || ""));
  if (b) {
    const lay = (d) => b["dk" + d] && keo.find((v) => gon(maDu(v)) === gon(b["dk" + d]));
    if (!dai) return { loi: "phiếu chưa ghi dây kéo dài 25, 40 hay 60", ung: ["25", "40", "60"].map(lay).filter(Boolean) };
    if (!lay(dai)) return { loi: "màu này đi dây số " + b.so_day + ", kho chưa có mã dài " + dai };
    const so = (String(b.thay_the || "").match(/(?:KKB\s*)?\d+/g) || []).map((x) => +x.replace(/\D/g, ""));
    return { v: lay(dai), gan: b.gan_mau, thay: keo.filter((v) => daiKeo(v) === dai && so.includes(soDay(v))) };
  }
  if (!dai) return { loi: "phiếu chưa ghi dây kéo dài 25, 40 hay 60" };
  const c = chuMau(vai.ten), n = soMau(vai.ten), cung = keo.filter((v) => daiKeo(v) === dai);
  let r = cung.filter((v) => { const k = mauKeo(v); return chung(c, k.c) && [...k.n].some((x) => n.has(x)); });
  if (!r.length && c.size === 1 && (c.has("den") || c.has("trang"))) r = cung.filter((v) => { const k = mauKeo(v); return !k.n.size && k.c.size === 1 && chung(c, k.c); });
  if (r.length === 1) return { v: r[0] };
  if (r.length) return { loi: "kho có nhiều sợi hợp màu này", ung: r };
  return { loi: "kho chưa có dây kéo " + dai + " ghi cho màu này", ung: cung.filter((v) => { const k = mauKeo(v); return !k.n.size && chung(c, k.c); }) };
}
// "Nút ngọc" ↔ "NÚT HẠT NGỌC": mọi chữ trên phiếu đều có trong tên kho.
function timPhuLieu(ds, ten) {
  const tach = (s) => chu(s).replace(/(\d)([a-z])/g, "$1 $2").split(/[^a-z0-9]+/).filter(Boolean), t = tach(ten); if (!t.length) return []; // "6li" = "6 LI"
  return ds.filter((v) => { const k = tach(v.ten); return t.every((x) => k.includes(x)); });
}
const maDu = (v) => [v.ma_vai, v.ma_mau].filter(Boolean).join("-");
const keRa = (ds) => ds.slice(0, 4).map((v) => maDu(v) + " (" + String(v.ten || "").replace(/^vải\s+/i, "").trim().toLowerCase() + ")").join(" hay ");
module.exports = { boRen, mauRen, maCu, timVai, maDu, keRa, goiKhac, tenMau, loaiVai, chuMau, MA, timKeo, timPhuLieu };
