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

## Phase 3 · Billing (POS) (built 18 Dec 2026)
- Scan (USB scanner or phone camera) or type SKU/name; staff "served by" required on every bill; customer mobile optional.
- GST per piece and totals are recalculated by the database (`create_sale`), which also numbers the bill and moves stock.
- Bill discount (₹ or %), cashier discount limit (setting), round-off to the rupee.
- Payments: cash (with change), UPI (QR from the shop UPI ID), card, credit, staff credit, credit note; split payments.
- Exchange only: returned items come off the bill; if returns are worth more, a credit note is issued (CN/A/26-27/0001).
- Works offline: bills are kept on the device with the counter's next number and sent when online (renumbered if the number was taken).
- Print on A4, 80 mm or 58 mm; WhatsApp bill; Sales list with reprint and owner-only cancel (stock goes back).

## Phase 4 · Stock and purchases (built 18 Dec 2026, owner only)
- Suppliers with GSTIN, state (IGST for other states), opening balance, statement and payments.
- Purchase orders → Receive (part or full) → purchase entry; status open / part received / received / closed.
- Purchase entry: cost before GST (or tick "rate includes GST"), GST %, freight spread into landed cost, running average cost, duplicate supplier-bill check, print price tags for what arrived.
- Return to supplier (debit note), cancel with reason (stock reversed).
- Stock: value at cost and at selling price, low / out / old (90+ days) stock, item history, corrections with reason, stock count by scanning, reorder list → purchase order.

## Phase 5 · Accounts and GST (built 18 Dec 2026, owner only)
- Books are derived automatically from bills, purchases, returns and supplier payments (view `ledger_entry`); only expenses, money received and journals are typed.
- Tally-style ledger groups and ledgers (sales/purchase by GST rate, input/output CGST/SGST/IGST, cash, bank, customers, staff advances, credit notes, expenses; one ledger per supplier).
- Expenses, customer dues (credit sales) and receipts, staff dues and advances.
- Day Book, any ledger with running balance (cash book, bank book), trial balance, trading and P&L (stock at average cost).
- GSTR-1 tables 7 (B2C by rate), 12 (HSN) and 13 (documents) and GSTR-3B summary, Excel download.
- Tally XML export (ledger masters + vouchers, one sales voucher per day), bank statement CSV import and matching.
- Every list now loads past the database's 1,000-row page limit.

## Phase 6 · Attendance and salary (built 18 Dec 2026)
- **Attendance** (all users): mark Present / Half day / Absent / Leave / Week off for each staff member, with a Late tick. Cashiers mark today only; the owner can change past days. Days not marked count as present. Month grid for the salary month.
- **Staff & salary** (owner only): monthly salary, joining and leaving dates, paid leaves per month, cut per late (after the free lates), weekly off, and what each person owes the shop.
- **Salary** (owner only): salary month is the 16th to the 15th. Salary for days = monthly salary × days paid ÷ days in the month, from the joining date. Leaves over the allowance and absences are unpaid; half day is half. Add a bonus, take back advances and staff credit, pay from cash or bank.
- Paying posts one payment voucher per person to the books (Salary Dr, Staff advances Cr, Cash/Bank Cr), locks that month's attendance, and gives a WhatsApp payslip. Cancelling a salary run reverses all of it.
- Advances are recorded as cash or other advances under Expenses & money in; dress taken by staff is the "staff credit" payment on bills.

## Phase 7 · Customers, points and WhatsApp offers (built 18 Dec 2026)
- **Loyalty points**: every final bill with a mobile number earns points (default 1 point per ₹100, × tier: Silver 1×, Gold 1.25× from ₹25,000 a year, Platinum 1.5× from ₹50,000). At billing the customer's tier, points and visits show under the mobile number; **Use points** pays part of the bill (₹1 per point, at least 100 points, online only). Cancelled bills take their points back. Used points are booked to "Loyalty points redeemed". All of this is set in Customers → Points setup.
- **Customer 360** (owner): visits, spend, average bill, points history (owner can add/take with a reason), what they buy and their sizes, bills, birthday, anniversary, area, tags, notes, WhatsApp opt-out.
- **Groups**: filter by tier, birthday/anniversary month, not visited 90+ days, visited in 30 days, points, spend, visits, area or tag; save a filter as a group; download CSV.
- **WhatsApp offers**: write a message with {name} {points} {value} {tier} {shop}, choose a group, then send one by one through WhatsApp links (free, no Business API). Progress is kept; opted-out customers are skipped.
- **Reminders**: birthdays and anniversaries in the next 7 days, regulars not seen for 3–12 months, credit dues, unhappy feedback — each with a ready WhatsApp message.
- **Feedback**: WhatsApp bills end with a "Rate your visit" link (`#/f/<bill key>`, no login, one answer per bill, 60 days). Ratings by staff member; follow up on low ratings.

## Phase 8 · Owner dashboard and reports (built 18 Dec 2026, owner only)
- **Dashboard** (owner's home screen, works on the phone): today's sales vs the same day last week, bills, average bill, profit and margin, expected cash in the drawer, month so far vs the same days last month, profit after expenses; alerts for reorder, dead stock, dues, unused credit notes and attendance; 30-day and hourly charts, payment split, staff today, best sellers this week, stock value. Refreshes every minute; any past day can be opened.
- **Daily summary**: one tap sends today's numbers to the owner's WhatsApp (free WhatsApp link; the number is asked once).
- **39 reports** in 8 groups — sales (day, month, hour, weekday, payment, counter, bill register, discounts, returns, cancelled bills, credit notes, HSN/GST), what sells (category / brand / product profit, sizes, colours, sell-through), stock (value by category, reorder list, dead stock, stock age, adjustments), purchases (by supplier, register, supplier balances), customers (top, by month, dues, points, feedback), money (profit by month, expenses, cash by day), staff (performance, daily incentive sheet, attendance, salary) and price-change audit. Date presets, sort, filter, totals, charts, Excel download and Print/PDF.
- One server function `report(name, from, to)` builds every report; `dashboard(day)` builds the home screen. Profit uses each item's average cost.

## Phase 9 · Online shop website (built 18 Dec 2026)
- **Website**: https://polursrilashminarayana.github.io/sln-erp/shop.html — a separate light page (no login) that reads products, prices, photos and stock live from the ERP. Temple maroon design, full shop name always in English, English / Tamil, moving announcement strip, banners, sale countdown, categories, search and filters (size, colour, price, in stock), **one card per colour with its sizes**, photos always shown whole, wishlist, product page with colour swatches and size picker, similar items, cart, checkout (deliver or pick up; UPI or cash on delivery), UPI QR with the exact amount, "Send order on WhatsApp", order tracking page, policies, install as app, Google-friendly title, description and shop details.
- **Online orders** (owner): new → confirmed → packed → shipped → delivered, with UPI "mark paid", courier and tracking number, a ready WhatsApp message to the customer at each step, and **Make bill**, which turns the order into a normal GST bill (stock goes out; UPI → bank, COD → customer due until the courier pays). Delivery charges are booked as income. Orders reserve stock until billed or cancelled.
- **Website** (owner): show/hide each product, mark "our pick", write a description, upload photos per colour (shrunk automatically, never cropped); settings for the strip, banners, WhatsApp number, delivery areas and charges (Tamil Nadu by pincode; add all-India later), pickup, UPI/COD, COD limit, auto-confirm when in stock, sale countdown, and all policy texts — changes show on the website at once.
- Public database functions: `site_public`, `shop_catalogue`, `place_order` (prices and stock checked on the server, 5 orders per mobile per hour), `track_order`. Photos in the public `shop` storage bucket; only the owner can upload.

## Phase 10 · Apps (built 18 Dec 2026)
All apps open the same live ERP, so they update by themselves and every device sees the same bills and stock.
- **Install from Chrome / Edge** (Windows, Android, Chromebook, Mac): the ERP and the shop website are installable apps (manifest with icons and shortcuts) and a service worker (`web/public/sw.js`) keeps the app files so they open without internet after the first visit; billing works offline as before.
- **Windows app** (`desktop/`, Tauri 2): a Windows program with its own window, Start-menu entry and desktop shortcut that opens the ERP. Installer: `SLN-ERP-Windows-Setup.exe` (or `.msi`).
- **Android app** (`mobile/`, Capacitor 7): an APK that opens the ERP, with camera permission for barcode scanning. `SLN-ERP-Android.apk`.
- `.github/workflows/apps.yml` builds both on GitHub (free) and puts them on the **apps** release: https://github.com/polursrilashminarayana/sln-erp/releases/tag/apps — the ERP's **Apps** page links to them.
- The installers are not paid code-signed, so Windows shows "protected your PC" (More info → Run anyway) and Android asks to allow installing from Chrome.

## Phase 11 · Smart helpers (built 18 Dec 2026, owner only)
- **Ask your shop** ✨: ask in Tamil or English ("இந்த மாதம் எந்த ஊழியர் அதிகம் விற்றார்?"). Google Gemini 3.5 Flash-Lite or 3.6 Flash (free tier, the owner's own key) chooses which ready-made reports to run (`run_report`, `dashboard`, `reorder_forecast` — read-only, it cannot write SQL or change anything), reads the numbers and answers, showing which reports it used. Runs in the owner's browser; the key is an owner-only setting.
- **Write with AI** ✨: one tap writes a website description (English or Tamil) from the product's name, category, colours and sizes (Website → Products and photos).
- **Smart reorder** (no AI key needed): `reorder_forecast(cover, lead)` — sales speed (30 days counted double + 90 days), last year's season factor for the coming weeks, stock and pieces already on order → suggested quantity, days left and urgency; tick items and make a purchase order per supplier.
- **Watch list** (no AI key needed): `watch_list(from, to)` flags very big discounts, sales below cost, cancelled bills (late cancellations in red), bills outside 7 am–10 pm, returns without the original bill, stock taken out by hand, price cuts and staff credit; "Explain with AI" summarises what to check first.

## Phase 12 · Growth: branches, marketplaces, courier (built 18 Dec 2026)
- **Branches**: add a branch (2–4 letter code, address, phone, GSTIN). Each new branch gets its own Counter A with its own bill numbers (`SLN/ARN-A/26-27/0001`). The owner picks "I am working at"; purchases, stock counts and stock corrections go to that branch (cashiers always use their counter's branch). Stock page has a branch filter; each branch card shows its pieces and stock value. Reports: *Sales by branch*.
- **Stock transfers** (`send_transfer`, `receive_transfer`, `cancel_transfer`): stock leaves the sending branch on Send (cannot send more than is there) and joins the other branch when it is received; pieces that do not arrive show as short. Numbers `TR/26-27/0001`, printable slip, *Stock transfers* report. Cashiers can send from and receive at their own branch.
- **Marketplaces** (Meesho, Amazon, Flipkart; owner): switch each on, set a price markup (ends in 9, never above MRP), stock kept back for the shop, and the marketplace's GSTIN.
  - *Listing & stock*: Excel listing sheet (SKU, title, brand, colour, size, MRP, selling price, GST %, HSN, stock, description, photo links) and stock-update sheet per marketplace, to copy into their bulk-upload templates.
  - *Orders*: bring in the order file downloaded from the seller panel (CSV, Amazon .txt or Excel; columns found automatically and can be changed). Each order becomes one GST bill; the marketplace owes the money (ledgers *Meesho / Amazon / Flipkart receivable*). Buyers in other states get **IGST** (state from the file, or from the pincode; can be changed before billing). Unknown SKUs can be matched by hand. Returns put stock back and reduce what the marketplace owes.
  - *Payments*: record each payout — bank amount, their fees, GST on fees, GST TCS and income-tax TDS — and the receivable clears.
  - GST page: IGST shown everywhere; GSTR-1 B2CS by place of supply with type E and the marketplace GSTIN; Table 14 (sales through marketplaces); GSTR-3B set-off IGST → CGST → SGST. *Marketplace sales* report.
- **Courier (Shiprocket)**: Online orders → *Courier setup*: the Shiprocket API user email and password (kept on the server, never shown again), pickup address name, parcel weight and size. On a courier order: *See courier rates* → choose → *Book* (Shiprocket order, AWB, pickup request, label) → *Print label* → *Track* (moves the order to shipped / delivered). The Supabase Edge Function `courier` does the talking to Shiprocket; only the owner can call it. Shiprocket charges per parcel (free plan); the shop email in Shop details is needed.
- Online card payments (Razorpay) were left out on purpose; the free UPI QR stays.

## Staff attendance by QR (added 18 Dec 2026)
- Attendance → **QR attendance** on the counter screen shows a QR that changes every 30 seconds (works for 3 minutes, so it cannot be used from home). Staff scan it with their own phone camera, choose their name, type their 4-digit PIN: first scan = **IN**, a later scan = **OUT**. Times are saved; IN after opening time + grace minutes is marked **Late** (salary late-cuts apply as before). The day view shows IN/OUT times; the owner can still correct any day by hand.
- Owner sets each staff PIN (stored hashed), opening time and grace minutes on the same tab. 5 wrong PINs lock that name for 15 minutes.
- Public functions `att_staff_list`, `att_punch` (need a fresh signed QR token); `att_qr_token` for logged-in counters.

## Fingerprint, shop location and automatic salary rules (added 18 Dec 2026)
- **Phone fingerprint**: after one PIN mark, the staff phone offers "Use fingerprint"; from then the phone's own fingerprint / face lock marks IN/OUT (WebAuthn passkey, checked by the `attendance` Edge Function). PIN stays as a fallback unless the owner turns it off. Owner can remove a person's fingerprint phones (lost phone).
- **Shop location**: owner stands in the shop and taps *Set shop location*; with *Check shop location* on, a mark is accepted only within the allowed distance (default 150 m). Location is saved with each IN/OUT.
- **Salary rules** (Salary → Salary rules): closing time; free lates per month and either ₹ per extra late or half a day per N extra lates; very late (more than N minutes after opening) = half day; free permission minutes per month, with permission minutes (Attendance → Day) plus early leaving (from the QR OUT time) beyond that cut at the per-minute pay; incentive = % of sales above the monthly target, or % of all sales once the target is reached (target and % per person on Staff & salary). Joining / leaving mid-month pays only those days. The salary page shows each cut and the incentive (tick to include) and the payslip lists them.

## Stock limits (added 18 Dec 2026)
- Each item (size / colour) has a **min stock** (= reorder level: low-stock alert and reorder list) and an optional **max stock**. Set both in *Add / edit product* (applies to all its sizes and colours), in *Bulk import* (columns `Reorder at` and `Max stock`), or per row on the Stock page (Min – Max boxes).
- Max stock: purchase orders made from the reorder list fill up to the max; Smart reorder never suggests buying above it; Stock page filter *Over max*. Max can't be below min.

## Advanced AI (added 19 Dec 2026)
All AI uses the owner's free Gemini key (Smart helpers → AI setup). ERP features call Gemini from the owner's browser; website features go through the `shop-ai` Edge Function so the key never reaches customers.
- **Scan supplier bill** (New purchase): photo or PDF → supplier (by GSTIN or name), bill no., date, freight and lines; lines are matched to your items by SKU / name / size / colour (`lib/aiMatch.ts`), unsure lines are listed to choose or skip.
- **Fill from photo** (Add product): name, brand, category, colours and description from a garment photo, plus the typical price of similar items.
- **Voice billing & search** (Billing and every item search box): 🎤 in Tamil or English ("கருப்பு லெக்கின்ஸ் எக்ஸ் எல் இரண்டு" / "leggings XL black two"); words → item, size, colour, quantity (`lib/voice.ts`, no AI needed); a sure match is added straight away.
- **Today's brief** (owner dashboard): yesterday and the month, things to do today, what sold in the same weeks last year, and offers for slow stock with ready WhatsApp messages in English and Tamil.
- **Website** (both shop.html and the boutique preview): *Ask us* shopping assistant (answers from live stock and policies, shows products), smart search (Tamil, Tanglish, spelling mistakes, sentences like "red saree under 2000"), search by photo, *Complete the look*, and better *Similar items*. Limits: 10 questions a minute per visitor, 120 a day per visitor, 1,200 a day in total; results cached. Owner can switch website AI off in AI setup.

## Backups (automatic)
1. **Inside the database** — every night at 10:45 PM a full copy is saved; the last 14 days are kept. Download any day from the app: *Backup* screen.
2. **Off-site on GitHub** — every night at 11:15 PM the *Nightly off-site backup* workflow collects a copy, locks it with your backup key (AES-256) and keeps it 90 days under *Actions → run → Artifacts*.
   - Set the key once in the app (*Backup → Backup key*), then add the same key in GitHub: *Settings → Secrets and variables → Actions → New secret*, name `BACKUP_KEY`.
   - To open a copy on a computer: `gpg -d sln-erp-backup-DATE.json.gz.gpg | gunzip > backup.json` and type the backup key.
   - GitHub pauses scheduled workflows after 60 days without any change to the repository; it re-enables with one click on the Actions page. The nightly database copy (1) is not affected.

## Online order alerts + shop / online sale (added 19 Dec 2026, owner)
- **Order alerts**: the ERP checks for new website orders every 30 seconds on any screen. A new order rings a bell sound, vibrates the phone, shows a phone/computer notification (tap → Online orders), a yellow banner, a red count on the menu and the app icon, and the count in the tab title. Turn on once with *Turn on order alerts*; *Order sound* (Dashboard / Online orders) switches the ring off or on. Works while the ERP is open (also in the background tab / installed app).
- **Dashboard → Shop sale · Online sale · Total**, for the day and the month: shop bills, online bills (website orders after *Make bill* + Meesho / Amazon / Flipkart, each shown), total, a shop/online bar, new orders and orders not billed yet (with value). The WhatsApp daily summary includes the split. Server function `sales_split(day)` (migration 0021).

## Stock hub (added 19 Dec 2026)
- Menu → Products & stock → **Stock hub**: every product as a card with a **colour × size grid** of pieces (like the stock notebook), row/column totals, colours green (in stock) / yellow (low, at or below reorder) / red (out) / blue (over max). Tap a number: SKU, price, cost (owner), reorder level, sold in 30 days, last stock in.
- Top: pieces in stock, value at cost and at selling price (owner), sold in the last 30 days and days of stock left, low / out / over-max counts (tap to filter); category chips with pieces and value; search by SKU (cell highlighted), product, brand or colour; filters *Needs reorder*, *Out of stock*, *Not selling (30 days)*; sort by name, most sold, needs stock first, most value; branch filter (owner, more than one branch); quick links to reorder/count, purchases, purchase orders, transfers, price tags, products.
- Cashiers see the hub without cost or value.

## New boutique website — preview (added 19 Dec 2026)
Preview: https://polursrilashminarayana.github.io/sln-erp/shop-preview.html (not indexed by Google; the live `shop.html` is unchanged until the owner says OK). Orders placed on the preview are real.
- **Marketplace design (22 Dec 2026)**: `boutique/market.css` over `boutique.css`; purple header with search, pincode and language; category bar with sub-categories; banners from the ERP (festival banner and photo banners first, drawn ones when there are none); categories, biggest savings, department panels, shop by budget (`#/under/<paise>`), category pages (`#/k/<category>`). Items without a photo show a drawing in their own colour (`boutique/art.tsx`) marked *Photo coming soon*. This replaces the scroll-driven festival hero.
- **Designs (22 Dec 2026)**: ERP → Website → product → *Photos for each price and design*. Each photo added with *New design* is a numbered design, linked to items (`product_photo.variant_ids`, `design`, migration 0033), so it stays right when a price changes. The preview website shows one card per design; link `#/p/<product>/<colour>/<paise>/<design>`. The bag keeps designs apart and the order line stores and shows the design number (photo in Online orders). Stock is still counted per item (size + price), not per design.
- **Price-wise items (22 Dec 2026)**: a product sold at several prices (e.g. Open Tops) shows one card per price with only that price's sizes (`cardsByPrice` in `shop/cart.ts`); link `#/p/<product>/<colour>/<paise>`; the product page has *More prices* buttons. Only on the preview website; `shop.html` still shows one card.
- **First look (19 Dec 2026)**: luxury silk boutique — ivory, royal purple and gold, Cormorant Garamond + Jost, full-width hero slider (banners from the ERP; without banners a purple hero with arched product photos), story-style category circles, occasion tiles, lookbook, new-arrival and bestseller carousels, trust badges, review wall, visit-the-store block, WhatsApp join. Phone: bottom tab bar (Home, Categories, Wishlist, Account, Bag), sticky add-to-bag bar.
- **Shopping**: search overlay with live results and recent searches; listing filters (category, size, colour, price, in stock, 4★+) in a bottom sheet on phones; sort by featured/new/bestseller/price/discount; quick view; badges NEW / Bestseller / % OFF / "Only N left".
- **Product page**: swipe gallery + thumbnails, hover zoom (desktop), full-screen zoom, YouTube/video slide, offers box, colour photos, sizes with "N left", sold-out size → **Notify me**, **size chart** per category, pincode delivery check (area, days, fee, COD), share, ask on WhatsApp, details / delivery / care, **reviews** (verified buyers), complete the look, similar, recently viewed.
- **Bag & checkout**: free-delivery progress bar, automatic best offer, coupon box + available codes, savings line, steps Bag › Details › Payment, logged-in customers get name/mobile/address filled; order confirmation with UPI QR and a little celebration.
- **Customer account**: mobile + 4–6 digit PIN (no OTP, 5 wrong PINs lock 15 min), my orders (only orders placed while logged in), saved address, write reviews. Forgot PIN: the owner deletes the account and the customer signs up again.
- **ERP → Online selling → Offers, reviews & more**: coupons and automatic offers (percent / flat / free delivery, minimum order, minimum pieces for combos, max discount, dates, total uses, uses per mobile, show/hide); occasions (with photos) and lookbook; occasion ticks and video link per product; size charts per category; hide/show reviews; back-in-stock requests with one-tap WhatsApp. Online orders show the coupon discount; **Make bill** puts it on the GST bill as a bill discount.
- Database: migration `0022_boutique.sql` (needs `0019_abroad.sql`): `shop_coupon`, `shop_account`/`shop_session`, `product_review`, `stock_notify`, `product.web_tags/web_video`, `online_order.coupon_code/discount/account`; public functions `shop_offers`, `quote_coupon`, `place_order_v2`, `shop_signup/login/logout/me`, `add_review`, `shop_reviews`, `shop_top_reviews`, `shop_extra`, `site_extra_public`, `notify_me`; `bill_online_order` and `track_order` updated. Until it is applied the preview still works (no coupons/login/reviews).

## Bulk stock by photo and voice

Bulk import has a **Quick stock entry** grid above the preview:

- **📷 From photos**: photograph a handwritten or printed stock list, a supplier bill, price tags or labels (several at once). Gemini reads each item line into a row. You need the free Gemini key.
- **🎤 Speak a line**: say for example "Fly Feel leggings black XL 10 pieces MRP 280 cost 130", in Tamil (த) or English. It works without a key, and works better with one.
- **+ Row**: type a row yourself. Every cell can be edited.
- **SKU is your own number**: type it, write it on the paper, or say it ("SKU 1045 …", "code 1045 …", "கோடு 1045 …"). Nothing is made up. **Number the empty SKUs from** fills the empty SKUs in order (1001, 1002 …) only when you ask. A new item without a SKU, or one SKU used on two different rows, is marked ⚠.
- **Check rows**:
  - Duplicate lines are added together.
  - Rows that match an item you already have (by SKU, or by name, size and colour) go to **Already in your items — add stock**, which adds the pieces as a stock correction at your branch.
  - Everything else goes through the normal import checks, then **Import**.
  - New sizes of an existing product take that product's category.
- Goods bought from a supplier should still go through Purchases (or Scan supplier bill), so that cost and GST are recorded.

## Colour names set their own colour

`web/src/lib/colourNames.ts` holds about 200 colour names that Indian textile shops use, each with a matching colour. Examples: Rama Green, Bottle Green, Mehendi, Parrot Green, Pista, Onion Pink, Rani Pink, Peacock Blue, Arakku, Kavi, Mango Yellow, Wine, Chikku, Sandal and Ash Grey.

- **Where it applies.** When you add a new colour, its colour dot is filled in for you. This works in Add product (as you type, with suggestions), in Brands, sizes & GST → Colours, and in Bulk import.
- **Spelling and shades.**
  - Different spellings are understood (Mehandi/Mehndi, Ramar, Firozi, Gray).
  - "Light …" and "Dark …" give lighter or darker shades.
  - A name like "Kanchi Green" uses the colour word it ends with.
- **Fill from photo.** It can now add a new shop colour name that isn't in your list yet. The colour is created with its colour dot.
- **Voice.** Tamil colour words are understood, e.g. ராமா கிரீன், கிளி பச்சை, மயில் நீலம், அரக்கு, காவி, மெஹந்தி.
- **Changing a colour.** You can still change any colour dot by hand.

## Bulk add with the camera and your command

In Quick stock entry (Bulk import):

**📸 Camera**
- Opens the live back camera (on a phone or a laptop).
- Take as many photos as you need: one page, bill or tag per photo. You can turn on the 🔦 torch where the phone allows it.
- Press **Read photos** when you're done.
- If the browser blocks the camera, **Phone camera / gallery** opens the phone's own camera app instead.

**🗣 Your command**
- Type or speak instructions, for example: "All are Kurtis, brand Fly Feel, MRP 599, selling 499, cost 260, sizes M L XL XXL 2 each".
- The command is used for every photo and voice line. It is remembered on this device.
- **Apply command to rows** changes the rows you already have.

**Accuracy**
- **Read every photo twice** (on by default): a second Gemini pass checks the first reading against the photo, line by line.
- If the paper has a total written on it, the total is compared with the rows.
- Rows are always tidied and arranged without AI:
  - sizes (2xl → XXL, free size → FREE, 5 yrs → 5Y)
  - colour names, categories, ₹ and commas in numbers
  - sorted by product → colour → size
- Every row is checked, and rows with a problem are marked ⚠:
  - no category or MRP
  - selling price above MRP
  - cost not below selling price
  - no quantity
  - unknown colour
  - the same item read twice

## Bulk add: chat assistant, colour cards and SKU rule, product photos

**Chat (free, uses Gemini)**

Quick stock entry is now a conversation:
- Type, speak (🎤 Tamil or English), or attach photos (📸 camera, 🖼 gallery).
- The assistant fills or changes the rows and tells you what it did. When something is unclear it asks you.
- It follows **📌 Your command** (standing instructions). Photos are read twice.
- You can ask for changes like "make cost 130 for all" or "remove card 31".

**🎨 Colour cards & SKU rule (owner)**
- Save each brand's shade-card numbers with their colour, typed in or read from a photo of the card. Leave the brand empty for a chart used by all brands.
- Turn on the SKU rule and set a size prefix for each size (L = 0, XL = 00, XXL = 000).
- A card number in a note, photo or voice line then fills the colour and the SKU **by fixed rule, with no AI guessing**. For example, card 54 → L 054, XL 0054, XXL 00054.
- Add product uses the same prefixes and card numbers.

**🖼 Product photos (owner)**
- After an import, take photos of the garments (one per photo).
- The AI puts each photo on the right product and colour. A card number visible on the tag decides the colour by your cards.
- Green = sure, orange = please check. Then press **Save photos**: they go to the website and marketplace photos.

## Website: 360° spin, fabric zoom, live colour, sets, festival hero, shop-the-look

These are on the new boutique site (`shop-preview.html`) and set up from the ERP. Migration `0024_shop_spin` adds `product_photo.kind` ('photo' | 'spin'), and `shop_catalogue` now returns each colour's `spin` frames.

**360° spin + fabric zoom**
- Set up in ERP → Website → product → colour row → **360°**:
  - Upload 12–36 photos taken while turning the garment on a mannequin, or
  - Upload one slow full-turn video. The browser takes 24 frames from it.
- On the website the 360° appears as the first slide:
  - Drag or swipe to turn, or use the slider or ⟳.
  - Pinch, mouse wheel or double-tap zooms up to 4× to show fabric, zari and border.
  - Full screen works for both the 360° slide and the normal photos.

**Live colour**
- Hovering over a colour shows its photos (and its 360°) straight away. Clicking switches colour without jumping the page.
- Colours that are out of stock are crossed out.

**Build your set**
- Set up in ERP → Offers, reviews & more → Festival hero, lookbook & sets → **Sets**. Example: saree + blouse, or kurti + leggings + dupatta.
- On each of those products the shopper chooses colour and size for every piece, sees the set total, and adds the exact items to the bag at once.

**Festival scroll hero**
- On the same tab. Themes: Deepavali, Pongal, Wedding or Plain.
- Add a title, line, button and link, plus a tall saree photo and an optional background.
- On the home page only, scrolling unfolds the saree and settles the scene. Everything else on the site stays normal.
- People who have reduced motion turned on see it without the animation.
- Turn it off to go back to the banners.

**Shop the look**
- On each lookbook photo, **Tap-points**: choose a product, then click on it in the photo.
- `#/look/N` is a dark editorial page with pulsing points. Tapping a point lets the shopper pick colour and size and add to bag. **Add the look to bag** adds every piece at once.

## Website: features from big textile sites (Nalli, RmKV, Kankatala, Taneira style)

Migration `0025_shop_textile` adds `product.web_attrs` (returned by `shop_catalogue` as `attrs`), the `shop_appointment` table and `book_appointment()`, which anyone can call and which is rate-limited.

**Product details table**
- Set up in ERP → Website → product → 📋. Fields: fabric, weave, work/zari, length, blouse, fit, occasion, care, made in, Silk Mark.
- ✨ AI fills these from the name and description. Check them before saving.
- Fabric also becomes a filter on the listing page, and the website AI uses these details when answering.

**Video call shopping & store visits**
- Customers book at `#/book` (or `#/book/<product>`): pick video call or store visit, a day, a time slot and say what they are looking for.
- Set up in ERP → Offers, reviews & more → Festival hero, lookbook & sets: time slots, days off and a note.
- New bookings appear in the **Video call & visit bookings** tab. **Confirm on WhatsApp** sends the customer a message in their language.

**Finishing & stitching services**
- Examples: fall & pico, blouse stitching (with measurements), pallu tassels. Each has a price per category; ₹0 means free.
- The customer ticks them on the product page. They go into the order note with the price; the shop adds the charge when confirming the order.

**Gift wrap and gift message** at checkout.

**Prices for customers abroad**
- The owner sets currency rates. Customers who pick a currency see "≈ $125"; they are still charged in rupees.

**AI features (shop-ai function)**
- **Ask about this**: quick questions on each product. The chat knows which product the customer is looking at.
- **Find my size**: from height, weight, bust, usual size and fit, using the size chart.
- **What buyers say**: a summary of reviews, shown when a product has 3 or more written reviews, cached for 7 days.

**Other**
- 🎤 voice search (Tamil or English).
- **Picked for you**: based on what the customer viewed and saved; no AI call.
- Share your wishlist on WhatsApp (`#/wish/<items>`).

## AI stock report and product search (19 Dec 2026, owner only)
- **Smart helpers → Ask your shop** can now answer stock questions from the live stock: "Product-wise stock", "Palazzo XL stock?", "Fly Feel full length 019", "0054", "which leggings colours are out of stock?". Search by brand, product, size, colour, colour card number or SKU (sizes match exactly, so L never finds XL).
- **Reports → Stock** has two new reports: *Product-wise stock* (items, pieces by size, low / out of stock, value at cost and selling price) and *Stock of every item* (size, colour, card number, SKU, stock, status). Both download to Excel like every report.
- Database: `report()` gained `stock_product` and `stock_items` (migration 0031).
- **Show all / only designs (22 Dec 2026)**: at each price the owner picks *Show all* (designs plus one common item with its own photos) or *Only designs with photo* (`product_variant.web_designs_only`, migration 0034). Common photos are `product_photo` rows with `design` below 0. Applied by `forWebsite` on the preview website; the live page is unchanged.

## Loyalty card (added 26 Dec 2026)
- Visit card on top of points: one stamp per day for a bill of ₹500 or more; the 4th stamp adds 100 points (₹100) and a new card starts. Change it in Customers → Points setup.
- Customers open their card from the link in the WhatsApp bill (`#/card/<key>`, no login; Tamil + English), or the owner sends it from Customers. Shows first name, points, tier and stamps only.

## Advanced billing (26 Dec 2026)
- **Exchange from the original bill**: Billing → Return → type the bill number (or just `12`). Shows each item, the price really paid after discount, and how many can still come back. The database refuses more pieces or a higher price. A bill whose items were exchanged cannot be cancelled.
- **Bookings and estimates**: *Save as booking* (needed-on date, cash / UPI / card advance, booking slip) or *Save as estimate*. Booked pieces show 📌 at billing. *Make bill* brings the items back and uses the advance. Only the owner can give an advance back. Advances are in the ledger *Customer advances (bookings)*.
- **GST bill for a business**: GSTIN (check character verified), name and address on the bill; GSTR-1 tables 4A and 9B, HSN split into B2B and B2C. Goods are handed over in the shop, so CGST + SGST apply.
- **Day close**: count notes; short / excess, cash taken out, cash left. A cashier sees the expected cash only after closing. Differences are recorded, not posted to the books. Cash–bank contra entries are left out of the drawer (use *Taken out*).
- **Sales**: find a bill by number or customer mobile, any date. A bill the server refuses can be corrected at the counter.
- Database: migration `0036_advanced_billing.sql` (apply before publishing the app); tests in `supabase/tests/`.

## Offers, tailoring, credit limit (26 Dec 2026)
- **Offers** (owner): % off, ₹ off above an amount, buy N get M free (cheapest free), any N pieces for one price; by category and dates. Applied by themselves at billing, best one wins, shared over the pieces so GST and returns use the price really paid. Rules are in `web/src/lib/offers.ts` and `offer_amount()`; the database checks every bill.
- **Tailoring**: jobs with measurements (remembered per customer), ready date, tailor, status and WhatsApp message. The charge is a note; take the money on a bill.
- **Credit**: billing shows what a customer owes; credit limit in Shop details (cashiers only; 0 = no limit).
- **Payment correction** (owner): Sales → change cash / UPI / card on a bill; kept in the activity log.
- Database: migration `0038_offers_tailoring_credit.sql` (apply before publishing the app).

## Website: marketplace extras (added 26 Dec 2026)
- Compare up to 4 items, save for later, delivery dates by pincode, brand and discount filters, saved addresses, help centre, buy again, price-drop note on the wishlist, order many colours at once, order slip.
- The bag is checked against live prices and stock when the site opens; sold-out items stop checkout.
- Languages: English, Tamil, and everyday shopping words in Hindi, Telugu, Kannada and Malayalam (`web/src/boutique/langs.ts`).
- Cancel (before dispatch) and exchange (within 7 days of delivery) requests: `order_request`, shown to the owner under Online orders → Requests, closed with `close_order_request`.

## New look, salary months, speed (26 Dec 2026)
- **Look**: `web/src/trend.css` (over `styles.css`): pill tabs, gradient main button, line icons, sticky top bar, phone bar at the bottom (Dashboard, Billing, Sales, Stock hub, Menu), 40 px+ buttons on phones, tables scroll inside their card.
- **Salary month**: from each person's own joining date (joined on the 17th = 17th to 16th), pay day a week after it ends. `payroll_due(back)`, `run_payroll`; a paid salary locks only that person's attendance. Replaces the 16th–15th month.
- **Speed**: each page is its own file (first load 1,048 KB → 293 KB of app code); owner / staff checks in the database rules run once per request, not per row; indexes for books, dues and reports.
- **Offline**: all pages are kept on the device (`erp-files.json`, made by `vite.config.ts`); the ERP opens and bills after a restart without internet.
- A page that fails shows a message instead of a blank screen.
- Database: migration `0039_salary_month_speed.sql` (apply together with publishing).
