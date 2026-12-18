# SLN ERP

Retail ERP + POS + CRM + website for **Sri Lashmi Narayana Silks & Readymades**, Polur.

Built phase by phase (see the build-procedure document). This repository holds:

| Folder | What |
| --- | --- |
| `web/` | The app (React + TypeScript + Vite). Runs in any browser; Windows/Android apps come in Phase 10. |
| `supabase/migrations/` | Database tables, rules and security, in order. |
| `.github/workflows/` | Tests, build and publish to GitHub Pages on every change to `main`. |

## Phase 1 · Foundation (done 18 Dec 2026)
- Owner + Cashier logins. The first login becomes Owner; later logins wait until the Owner switches them on.
- Shop details, branch Polur (POL), Counter A and Counter B.
- Financial year 26-27 (Apr–Mar) with books lock date.
- Bill numbers per counter, restarting each year: `SLN/A/26-27/0001`, `SLN/B/26-27/0001`.
- Settings: average costing, short bill, A4/WhatsApp printing now, prices include GST, exchange-only returns.
- Activity log of every change (who, when, old → new).
- Owner backup download (JSON).
- English / தமிழ் switch; shop name always in English.

## Run on a computer
```
cd web
cp .env.example .env   # fill in URL and publishable key
npm install
npm run dev
```

## Phase 2 · Products, sizes, colours, price tags (done 18 Dec 2026)
- Brands, categories (with HSN and GST rule), size sets, colours, GST rules — all editable under *Brands, sizes & GST*.
- GST: garments 5% up to ₹2,500 per piece (value before GST), 18% above; fabric/sarees 5%. Prices ₹2,626–₹2,950 are flagged as a grey zone.
- Discount % or ₹ on MRP works out the selling price (rounded to the rupee); shown on the product list and price tags. Bulk import has Discount % and Discount ₹ columns.
- Products with a size × colour grid; SKU typed by the owner (leading zeros kept) with an optional SKU filler (size prefix + colour card number).
- Cost is owner-only (separate table, hidden from cashiers by the database).
- Opening stock goes into an append-only stock ledger.
- Bulk import from Excel/CSV with a template, row-by-row checks, new colours added automatically.
- Price tags on A4 sticker sheets (12/24/40/65 per sheet), CODE128 barcode = SKU, start at any sticker.

## Backups (automatic)
1. **Inside the database** — every night at 10:45 PM a full copy is saved; the last 14 days are kept. Download any day from the app: *Backup* screen.
2. **Off-site on GitHub** — every night at 11:15 PM the *Nightly off-site backup* workflow collects a copy, locks it with your backup key (AES-256) and keeps it 90 days under *Actions → run → Artifacts*.
   - Set the key once in the app (*Backup → Backup key*), then add the same key in GitHub: *Settings → Secrets and variables → Actions → New secret*, name `BACKUP_KEY`.
   - To open a copy on a computer: `gpg -d sln-erp-backup-DATE.json.gz.gpg | gunzip > backup.json` and type the backup key.
   - GitHub pauses scheduled workflows after 60 days without any change to the repository; it re-enables with one click on the Actions page. The nightly database copy (1) is not affected.
