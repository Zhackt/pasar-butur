// Pasar Butur API — single serverless function, action-based JSON.
const crypto = require('crypto');
const { putJson, getJson, listJson, delJson } = require('../lib/store');

const ADMIN_WA = '081256296337';
const SECRET = process.env.ADMIN_KEY || 'dev-admin-key-change-me';

const id = () => crypto.randomBytes(8).toString('hex');
const code6 = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join('');
const normWa = w => String(w || '').replace(/\D/g, '').replace(/^62/, '0');
const hashPin = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');
function setPin(ent, pin) { ent.pinSalt = crypto.randomBytes(8).toString('hex'); ent.pinHash = hashPin(pin, ent.pinSalt); }
function checkPin(ent, pin) {
  if (!ent.pinHash) return false;
  return crypto.timingSafeEqual(Buffer.from(hashPin(pin, ent.pinSalt)), Buffer.from(ent.pinHash));
}
function token(kind, entId) {
  const payload = Buffer.from(JSON.stringify({ kind, id: entId, exp: Date.now() + 30 * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function auth(req, kind) {
  const t = (req.headers.authorization || '').replace('Bearer ', '');
  const [payload, sig] = t.split('.');
  if (!payload || !sig) return null;
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  if (sig !== expect) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp < Date.now()) return null;
    if (kind && data.kind !== kind) return null;
    return data;
  } catch { return null; }
}
const isAdmin = req => auth(req, 'admin') !== null;

async function settings() {
  return (await getJson('settings.json')) || { appFee: 0 };
}
async function seedIfEmpty() {
  const stalls = await listJson('stalls/');
  if (stalls.length) return;
  const cj = {
    id: id(), name: 'CJ Kreasi', owner: 'Bang', wa: ADMIN_WA, area: 'Ereke', category: 'Lainnya',
    open: true, verified: true, hidden: false, verifyCode: null, pinHash: null, pinSalt: null,
    fails: 0, lockUntil: 0, createdAt: Date.now(),
    products: [
      { id: id(), name: 'Jasa CV', price: 50000, photo: null },
      { id: id(), name: 'Desain Poster', price: 25000, photo: null },
      { id: id(), name: 'Website Landing Page', price: 300000, photo: null },
    ],
  };
  await putJson(`stalls/${cj.id}.json`, cj);
}
const publicStall = s => ({
  id: s.id, name: s.name, area: s.area, category: s.category, open: s.open, wa: s.wa,
  products: s.products || [],
});
const maskOrder = (o, full) => full ? o : {
  id: o.id, code: o.code, stallName: o.stallName, items: o.items, subtotal: o.subtotal,
  appFee: o.appFee, total: o.total, method: o.method, status: o.status, createdAt: o.createdAt,
  area: o.area || '',
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const send = (status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
  try {
    await seedIfEmpty();
    if (req.method === 'GET') {
      const stalls = (await listJson('stalls/')).filter(s => s.verified && !s.hidden).map(publicStall);
      const set = await settings();
      return send(200, { stalls, appFee: set.appFee, adminWa: ADMIN_WA });
    }
    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body || '{}');
    body = body || {};
    const a = body.action;

    // ---------- registration ----------
    if (a === 'register_stall' || a === 'register_rider') {
      const kind = a === 'register_stall' ? 'stalls' : 'riders';
      const wa = normWa(body.wa);
      if (!/^08\d{8,12}$/.test(wa)) return send(400, { error: 'Nomor WA tidak valid' });
      if (!/^\d{6}$/.test(String(body.pin || ''))) return send(400, { error: 'PIN harus 6 digit angka' });
      const all = await listJson(kind + '/');
      if (all.some(e => e.wa === wa)) return send(409, { error: 'Nomor ini sudah terdaftar. Satu nomor satu akun.' });
      const ent = {
        id: id(), wa, area: String(body.area || 'Ereke').slice(0, 60), verified: false, hidden: false,
        verifyCode: 'PASAR-' + code6(), fails: 0, lockUntil: 0, createdAt: Date.now(),
      };
      setPin(ent, body.pin);
      if (kind === 'stalls') Object.assign(ent, {
        name: String(body.name || '').slice(0, 60), owner: String(body.owner || '').slice(0, 60),
        category: String(body.category || 'Lainnya').slice(0, 40), open: true, products: [],
      });
      else ent.name = String(body.name || '').slice(0, 60);
      if (!ent.name) return send(400, { error: 'Nama wajib diisi' });
      await putJson(`${kind}/${ent.id}.json`, ent);
      return send(200, { verifyCode: ent.verifyCode, adminWa: ADMIN_WA });
    }

    // ---------- login ----------
    if (a === 'login_stall' || a === 'login_rider' || a === 'login_admin') {
      if (a === 'login_admin') {
        if (body.key !== SECRET) return send(401, { error: 'Kunci admin salah' });
        return send(200, { token: token('admin', 'admin') });
      }
      const kind = a === 'login_stall' ? 'stalls' : 'riders';
      const wa = normWa(body.wa);
      const ent = (await listJson(kind + '/')).find(e => e.wa === wa);
      if (!ent) return send(404, { error: 'Nomor belum terdaftar' });
      if (ent.lockUntil > Date.now()) return send(429, { error: 'Terlalu banyak salah PIN. Coba lagi 15 menit.' });
      if (!ent.pinHash) return send(403, { error: 'PIN belum diatur. Hubungi admin Pasar Butur.' });
      if (!checkPin(ent, body.pin)) {
        ent.fails = (ent.fails || 0) + 1;
        if (ent.fails >= 5) { ent.lockUntil = Date.now() + 15 * 60e3; ent.fails = 0; }
        await putJson(`${kind}/${ent.id}.json`, ent);
        return send(401, { error: 'PIN salah' });
      }
      ent.fails = 0;
      await putJson(`${kind}/${ent.id}.json`, ent);
      const { pinHash, pinSalt, ...safe } = ent;
      return send(200, { token: token(kind === 'stalls' ? 'stall' : 'rider', ent.id), account: safe });
    }

    // ---------- buyer ----------
    if (a === 'order_create') {
      const stall = await getJson(`stalls/${body.stallId}.json`);
      if (!stall || !stall.verified || stall.hidden) return send(404, { error: 'Lapak tidak ditemukan' });
      if (!stall.open) return send(409, { error: 'Lapak sedang tutup' });
      const name = String(body.name || '').trim().slice(0, 60);
      const wa = normWa(body.wa);
      if (!name || !/^08\d{8,12}$/.test(wa)) return send(400, { error: 'Isi nama dan nomor WA yang benar' });
      const items = [];
      let subtotal = 0;
      for (const it of body.items || []) {
        const p = (stall.products || []).find(x => x.id === it.productId);
        const qty = Math.max(1, Math.min(99, parseInt(it.qty) || 1));
        if (!p) return send(400, { error: 'Produk tidak ditemukan' });
        items.push({ name: p.name, price: p.price, qty });
        subtotal += p.price * qty;
      }
      if (!items.length) return send(400, { error: 'Keranjang kosong' });
      const set = await settings();
      const order = {
        id: id(), code: code6(), stallId: stall.id, stallName: stall.name, stallWa: stall.wa,
        buyerName: name, buyerWa: wa, address: String(body.address || '').slice(0, 200),
        note: String(body.note || '').slice(0, 200), area: stall.area,
        method: body.method === 'ojek' ? 'ojek' : 'ambil', items, subtotal,
        appFee: set.appFee, total: subtotal + set.appFee,
        status: 'menunggu_lapak', riderId: null, riderName: null, createdAt: Date.now(),
      };
      await putJson(`orders/${order.id}.json`, order);
      return send(200, { order: maskOrder(order, true) });
    }
    if (a === 'track') {
      const code = String(body.code || '').trim().toUpperCase();
      const order = (await listJson('orders/')).find(o => o.code === code);
      if (!order) return send(404, { error: 'Kode pesanan tidak ditemukan' });
      return send(200, { order: { ...maskOrder(order, false), riderName: order.riderName, stallWa: order.stallWa } });
    }

    // ---------- stall ----------
    const stallAuth = auth(req, 'stall');
    if (a && a.startsWith('stall_')) {
      if (!stallAuth) return send(401, { error: 'Login dulu' });
      const stall = await getJson(`stalls/${stallAuth.id}.json`);
      if (!stall) return send(404, { error: 'Lapak tidak ditemukan' });
      if (a === 'stall_me') {
        const orders = (await listJson('orders/')).filter(o => o.stallId === stall.id)
          .sort((x, y) => y.createdAt - x.createdAt);
        const { pinHash, pinSalt, ...safe } = stall;
        return send(200, { account: safe, orders });
      }
      if (a === 'stall_toggle') stall.open = !!body.open;
      else if (a === 'stall_product_add') {
        const name = String(body.name || '').trim().slice(0, 80);
        const price = parseInt(body.price);
        if (!name || !(price >= 0)) return send(400, { error: 'Nama dan harga wajib benar' });
        const photo = typeof body.photo === 'string' && body.photo.startsWith('data:image/') && body.photo.length < 400000 ? body.photo : null;
        stall.products = stall.products || [];
        stall.products.push({ id: id(), name, price, photo });
      } else if (a === 'stall_product_del') {
        stall.products = (stall.products || []).filter(p => p.id !== body.productId);
      } else if (a === 'stall_order_status') {
        const order = await getJson(`orders/${body.orderId}.json`);
        if (!order || order.stallId !== stall.id) return send(404, { error: 'Pesanan tidak ditemukan' });
        const flow = { diterima: ['menunggu_lapak'], disiapkan: ['diterima'], siap: ['disiapkan', 'diterima'], selesai: ['siap', 'diantar', 'diterima', 'disiapkan'], batal: ['menunggu_lapak', 'diterima'] };
        if (!flow[body.status] || !flow[body.status].includes(order.status)) return send(409, { error: 'Status tidak bisa diubah begitu' });
        order.status = body.status;
        await putJson(`orders/${order.id}.json`, order);
        return send(200, { order });
      } else return send(400, { error: 'Aksi tidak dikenal' });
      await putJson(`stalls/${stall.id}.json`, stall);
      const { pinHash, pinSalt, ...safe } = stall;
      return send(200, { account: safe });
    }

    // ---------- rider ----------
    const riderAuth = auth(req, 'rider');
    if (a && a.startsWith('rider_')) {
      if (!riderAuth) return send(401, { error: 'Login dulu' });
      const rider = await getJson(`riders/${riderAuth.id}.json`);
      if (!rider) return send(404, { error: 'Akun ojek tidak ditemukan' });
      const orders = await listJson('orders/');
      if (a === 'rider_me') {
        const available = orders.filter(o => o.method === 'ojek' && ['diterima', 'disiapkan', 'siap'].includes(o.status) && !o.riderId)
          .sort((x, y) => y.createdAt - x.createdAt).map(o => maskOrder(o, false));
        const mine = orders.filter(o => o.riderId === rider.id).sort((x, y) => y.createdAt - x.createdAt);
        const { pinHash, pinSalt, ...safe } = rider;
        return send(200, { account: safe, available, mine });
      }
      if (a === 'rider_claim') {
        if (!rider.verified || rider.hidden) return send(403, { error: 'Akun belum terverifikasi' });
        const order = await getJson(`orders/${body.orderId}.json`);
        if (!order || order.riderId || !['diterima', 'disiapkan', 'siap'].includes(order.status)) return send(409, { error: 'Pesanan sudah diambil ojek lain' });
        order.riderId = rider.id; order.riderName = rider.name; order.status = 'diantar';
        await putJson(`orders/${order.id}.json`, order);
        return send(200, { order });
      }
      if (a === 'rider_complete') {
        const order = await getJson(`orders/${body.orderId}.json`);
        if (!order || order.riderId !== rider.id) return send(404, { error: 'Pesanan tidak ditemukan' });
        order.status = 'selesai';
        await putJson(`orders/${order.id}.json`, order);
        return send(200, { order });
      }
      return send(400, { error: 'Aksi tidak dikenal' });
    }

    // ---------- admin ----------
    if (a && a.startsWith('admin_')) {
      if (!isAdmin(req)) return send(401, { error: 'Login admin dulu' });
      if (a === 'admin_all') {
        const strip = list => list.map(({ pinHash, pinSalt, ...e }) => e);
        return send(200, {
          stalls: strip(await listJson('stalls/')), riders: strip(await listJson('riders/')),
          orders: (await listJson('orders/')).sort((x, y) => y.createdAt - x.createdAt),
          settings: await settings(),
        });
      }
      if (a === 'admin_verify_by_code') {
        const wa = normWa(body.senderWa);
        const code = String(body.code || '').trim().toUpperCase();
        for (const kind of ['stalls', 'riders']) {
          const ent = (await listJson(kind + '/')).find(e => e.wa === wa && e.verifyCode === code);
          if (ent) {
            ent.verified = true; ent.verifyCode = null;
            await putJson(`${kind}/${ent.id}.json`, ent);
            return send(200, { ok: true, kind, name: ent.name });
          }
        }
        return send(404, { error: 'Kode dan nomor tidak cocok' });
      }
      if (a === 'admin_set') {
        const kind = body.kind === 'riders' ? 'riders' : 'stalls';
        const ent = await getJson(`${kind}/${body.id}.json`);
        if (!ent) return send(404, { error: 'Tidak ditemukan' });
        if (body.verified !== undefined) { ent.verified = !!body.verified; if (ent.verified) ent.verifyCode = null; }
        if (body.hidden !== undefined) ent.hidden = !!body.hidden;
        if (body.newPin) {
          if (!/^\d{6}$/.test(String(body.newPin))) return send(400, { error: 'PIN harus 6 digit' });
          setPin(ent, body.newPin); ent.fails = 0; ent.lockUntil = 0;
        }
        await putJson(`${kind}/${ent.id}.json`, ent);
        return send(200, { ok: true });
      }
      if (a === 'admin_fee') {
        const fee = Math.max(0, Math.min(5000, parseInt(body.fee) || 0));
        await putJson('settings.json', { appFee: fee });
        return send(200, { appFee: fee });
      }
      if (a === 'admin_order_del') {
        await delJson(`orders/${body.orderId}.json`);
        return send(200, { ok: true });
      }
      return send(400, { error: 'Aksi tidak dikenal' });
    }

    return send(400, { error: 'Aksi tidak dikenal' });
  } catch (e) {
    return send(500, { error: 'Server bermasalah, coba lagi' });
  }
};
