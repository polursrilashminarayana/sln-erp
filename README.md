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
