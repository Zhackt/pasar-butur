// Storage: Vercel Blob (private) in production, local fs for dev/test.
// One JSON blob per entity: stalls/<id>.json, riders/<id>.json, orders/<id>.json, settings.json
const fs = require('fs');
const path = require('path');

const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
const localDir = process.env.PASAR_DATA_DIR || path.join(__dirname, '..', '.data');

async function blobApi() { return import('@vercel/blob'); }

async function putJson(key, obj) {
  const body = JSON.stringify(obj);
  if (useBlob) {
    const { put } = await blobApi();
    await put(key, body, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
  } else {
    const file = path.join(localDir, key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
}

async function getJson(key) {
  if (useBlob) {
    const { get } = await blobApi();
    try {
      const res = await get(key, { access: 'private' });
      if (!res || !res.stream) return null;
      const text = await new Response(res.stream).text();
      return JSON.parse(text);
    } catch { return null; }
  }
  try { return JSON.parse(fs.readFileSync(path.join(localDir, key), 'utf8')); } catch { return null; }
}

async function listJson(prefix) {
  if (useBlob) {
    const { list, get } = await blobApi();
    const out = [];
    let cursor;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      for (const b of page.blobs) {
        try {
          const res = await get(b.pathname, { access: 'private' });
          if (res && res.stream) out.push(JSON.parse(await new Response(res.stream).text()));
        } catch { /* skip unreadable */ }
      }
      cursor = page.cursor;
    } while (cursor);
    return out;
  }
  const dir = path.join(localDir, prefix);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json'))
    .map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } })
    .filter(Boolean);
}

async function delJson(key) {
  if (useBlob) {
    const { del, head } = await blobApi();
    try { const h = await head(key); await del(h.url); } catch { /* already gone */ }
  } else {
    try { fs.unlinkSync(path.join(localDir, key)); } catch { /* gone */ }
  }
}

module.exports = { putJson, getJson, listJson, delJson, useBlob };
