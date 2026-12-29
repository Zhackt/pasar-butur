# Pasar Butur — versi Vercel (publik, mandiri)

Aplikasi satu halaman + satu serverless function. Data asli multi-user di
**Vercel Blob (private)** — satu JSON per toko/ojek/pesanan. Tanpa Blob token,
kode jatuh ke folder lokal `.data/` (hanya untuk uji lokal, jangan dipakai produksi).

## Kenapa belum ter-deploy dari Muse
Konektor Vercel Muse hanya punya scope identitas/sesi: `create_project`
ditolak **403 forbidden** (29 Des 2026, tim `zhackt-bfef782b`, plan Hobby).
Neon/Blob provisioning butuh dashboard Vercel atau CLI yang login sebagai Bang.

## Langkah deploy termurah (gratis, tanpa kartu)
1. Push folder ini ke repo GitHub baru `pasar-butur`.
2. Buka https://vercel.com/new → Import repo `pasar-butur` → Deploy
   (framework: Other, root directory: `./`).
3. Di proyek Vercel → tab **Storage** → **Create Database** → **Blob** →
   nama `pasar-butur-data`, access **Private**, region Singapore (sin1) →
   Connect ke proyek (semua environment). Ini otomatis mengisi
   `BLOB_READ_WRITE_TOKEN`. Cek layar konfirmasi: harus tertulis gratis/Hobby,
   tanpa kartu. Kalau diminta kartu, berhenti.
4. Settings → Environment Variables → tambah `ADMIN_KEY` = kunci admin
   pilihan Bang (panjang, jangan sama dengan PIN toko).
5. Deployments → Redeploy. Buka URL `pasar-butur-*.vercel.app`.
6. Tab Admin → masuk pakai `ADMIN_KEY` → lapak **CJ Kreasi** sudah ada
   (terverifikasi, 3 produk) → **Reset PIN** → Bang tentukan PIN 6 digitnya
   sendiri (PIN lama dari space Muse tidak dibawa).

Alternatif CLI (kalau Bang login di komputer): `vercel link`,
`vercel blob create-store pasar-butur-data --access private --yes`,
`vercel env add ADMIN_KEY`, `vercel --prod`.

## Uji setelah live
Daftar toko tes → kode PASAR-XXXXXX → Admin verifikasi dari kode →
tambah produk → pesan sebagai pembeli (ojek) → toko Terima → daftar ojek →
verifikasi → ojek klaim → Selesai Antar → Cek Pesanan pakai kode.
Hapus pesanan tes dari Admin.

## Catatan
- Verifikasi WA tetap manual/monitor: kode dikirim ke 081256296337,
  admin cocokkan nomor pengirim + kode di tab Admin.
- Blob cocok untuk pilot (~10 toko). Kalau transaksi ramai, pindah ke
  Neon Postgres lewat Vercel Marketplace (install integrasi + terima syarat,
  perlu akun/dashboard Bang).
- Space Muse `pasar-butur` tidak diubah; ini salinan mandiri.
