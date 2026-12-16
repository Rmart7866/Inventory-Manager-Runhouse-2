# The Run House Inventory Manager

A browser tool that turns supplier B2B files into Shopify updates for a dropship
shoe business, plus a Cloudflare Worker that holds the Shopify Admin credential
server side. No build step, no framework, no bundler: `inventory.html` loads a dozen
plain JS files in order and every module is a global object.

    Staff open the tool (GitHub Pages, public, no secrets)
       -> browser calls the Cloudflare Worker (holds CLIENT_ID / CLIENT_SECRET)
           -> Worker calls the Shopify Admin GraphQL API
       -> browser also reads/writes Firestore directly (shared staff state)

House style, everywhere in this repo, code and comments: **no em dashes**. Use
commas, periods, or the word "to". Comments explain WHY, especially why a safety
rule exists. Match that when you edit.

## Layout

| Path | What it is |
|---|---|
| `index.html` | The staff HOME page: links to every tool, plus a live catalog age and open request count when this browser holds what that tool needs. No secrets, no gate |
| `inventory.html` | The inventory manager, the whole UI (it was `index.html` until 2026-11-06): inline CSS (light base + a dark theme override), brand cards, password gate, script tags with `?v=` cache busters |
| `main.js` | `BrandConverter`, the controller. Dropzones, scan, `convertBrand()`, the download buttons, `writeAllInventory()` |
| `*-converter.js` | One per brand: saucony, hoka, brooks, asics, puma, on, newbalance, merrell, altra. Parse the supplier file, emit inventory rows and a new-product CSV |
| `catalog-client.js` | Reads `GET /catalog` from the Worker, builds the known sets, and is the client for every write route |
| `inventory-tracker.js` | `compare()`: new products, new colorways, removed colorways. Also the shared Firestore `Ignore` list |
| `brand-picker.js` | The product checklist per brand and the tracker report (including "Clear all in Shopify") |
| `product-enrichment.js` | The review modal for new products (price, tags, description, SEO) and Stage 4 "Create in Shopify" with image upload |
| `catalog-tags.js` | Bulk width / cw-group / gender tagging and the swatch sibling metafields, plus the post-create swatch queue |
| `product-library.js` | Full screen browser of every carried product, with single and model-wide editing |
| `catalog-ui.js` | Freshness bar, refresh button, fallback and building banners |
| `sales-report.js` | The weekly dropship sales panel. Reads `GET /sales/dropship`, write-secret gated because revenue should not sit behind the public bundle token |
| `b2b-links.js` | Firestore-backed scraper link lists for ASICS and Brooks |
| `orders.html` + `orders.js` | Order lookup for phone calls, by number, email or name. Worker side `worker/src/orders-lookup.js`. The app has read_orders but NOT read_customers, so `order.customer` is refused; the order's own email, phone and address are readable and the search still matches names. The re:do line is left out of items, ships from and shipments; Shopify Collective items are shipped by the brand, whose fulfillment orders this app cannot see, so ships from also reads the shipments |
| `extensions/order-prep/` | Run House Order Draft (renamed from Order Prep 2026-11-10; the folder and code names still say prep), a Chrome extension (load unpacked). **Draft in HOKA** on Late orders fetches `GET /orders/prep?id=` (the order's open Needham lines with UPC and quantity, the PO, the US ship-to address; NO address for an international order, which ships to the store) and hands it to the extension, which on HOKA's cart: refuses unless the cart is EMPTY, uploads an "Excel UPC & Quantity" sheet it builds itself (`xlsx.js`, verified against HOKA 2026-11-09), fills and saves the one-time drop-ship address, picks "as soon as possible" (owner decision), types the PO and STOPS. It never submits: every click goes through `safeClick`, which refuses Submit / Save As Draft / Clear All / Place order, and `test/never-submits.mjs` pins it. **ON (Draft in ON, `on.js` + `common.js`, 2026-11-09):** Start a re-order, tick the order's models, type quantities on the matrix (box `input#product-<EAN13>`, labelled "Colour | Colour size N quantity"; when our barcode is not ON's EAN, the row by ON article code from the SKU and the size label; a size with no box is out of stock), Continue (ON SAVES A DRAFT in My orders at this point), PO into `#order-summary-title-input` behind "Edit order name" (20 characters max), One time address (labels Address name, Street address, City, State picker, Zip, Country), Save the address, stop. ON's own guard also refuses Delete and Discard. **Brooks (Draft in Brooks, `brooks.js`, 2026-11-09):** FastTrack basket must be EMPTY; per colourway search `<style>-<colour>` (an exact Style ID opens its grid), pick the **1005 Needham** ship-to tab (1001 Walpole is the default), type into the colour row / width / size box (`brooksLine` in `common.js` decodes both SKU dialects), Add items; basket Drop ship form (`#recipientName` ... `select#countryState` by code), email `needham@therunhouse.com` so the tracking updater sees Brooks' mail; a PERSON ticks the resale certificate box (`#confirm-text`, never ticked by code), then it presses Apply; PO into `epc-client-reference-number-popup` on the delivery line (20 max, saves on Enter); stop. "Step 2/2: Place basket" PLACES the order, so the shared guard refuses `place`, `validate` and `clear` outright. ON's dropship orders show as order type "Drop Ship" once submitted. The ON scraper's orange Export button sits over ON's Exit button. Plain code, no AI, owner requirement. HOKA field names read off the live cart 2026-11-09. The older Desktop "B2B Shipping Form Filler" extension's floating button sits over HOKA's cart Remove links and is easy to hit by accident |
| `late.html` + `late.js` | Late orders: every dropship line still open at Needham, oldest first, read live by `worker/src/late-orders.js` (`GET /orders/late`, about 3.5 s, no cache). Late is ONE number for every brand, owner decision 2026-11-09, set on the page (5 days by default, per browser). Each row shows the PO with a Copy button, the items, what the shipping email reader knows about the order, and the staff chase notes (`POST /orders/late/chase`, KV `latechase:<order id>`, the only thing it stores). Copy list turns the rows shown into plain text for an email to the rep. Read only against Shopify. ORDERED marker: staff post the PO (`93307_Smith`) as a TIMELINE COMMENT on the order once it is placed with the supplier (the order note is not used); the query reads the newest 20 events and a CommentEvent holding the order's own number then `_` marks it Ordered (`orderedMarker`). The comment AUTHOR needs read_users, so it is never asked for. Not ordered yet is a filter; Prep on an ordered order needs a second press |
| `tracking.html` + `tracking.js` | Supplier shipping emails to Shopify tracking. `tools/tracking-mailbox.gs` runs as an Apps Script INSIDE needham@therunhouse.com (Google Workspace), every 10 min, and sends an email to `POST /tracking/ingest` only if it carries a PO shaped `<order number>_<last name>` and a tracking shape; nothing else leaves the mailbox. `worker/src/tracking.js` matches it: exactly one PO, the last name must match the order's shipping or billing name, only lines still OPEN at Needham and only the SENDING brand's (a HOKA email never ships the Brooks pair), tracking already on the order is a no-op. Anything else waits on this page for a person. `TRACKING_MODE` in wrangler.toml is `dry` (records what it WOULD write and sends NOTHING, not even by hand, owner decision) until the owner switches it to `live`. LIVE FOR HOKA AND BROOKS since 2026-11-09 (`TRACKING_LIVE_BRANDS = "hoka,brooks"`): HOKA's 7 day dry run matched staff on 27 of 27, Brooks on 3 of 3. In-store special orders (a typed custom line at the till, no address) get the tracking on the till fulfillment, name checked by the order email or Shopify's own order search. Only HOKA (deckersb2b.deckers.com) and Brooks send shipping mail to needham@, both as HTML whose plain text part carries no tracking, so the mailbox script reads the HTML too. The dry run is measured by `reconcileTracking` (every 15 min), which compares each item with what staff then did by hand. No AI is built in, by owner decision: it would be a running cost. Writing sends Shopify's shipping email (owner decision) and needs the app scope `write_merchant_managed_fulfillment_orders`, NOT granted as of 2026-11-08. A FedEx number is a bare 12 or 15 digits, the shape of a UPC, so it is only taken from a fedex.com link or right after "tracking" in an email that names FedEx |
| `sizes.html` + `sizes.js` | Shoe size coverage per shop: for each size, how many of the styles that shop carries have it on the shelf, which sizes are thin (under 80% of the shop's usual for its middle sizes), and which styles are missing a size. Built INSIDE the nightly catalog rebuild from the bulk file it already reads (`worker/src/size-coverage.js`, KV `sizecoverage`), written last and in its own try so it cannot disturb the catalogs. Needham is left out (supplier stock, not a shelf); only the Men's Shoes and Women's Shoes types count. Wide and Sell-through views read SALES too: `worker/src/size-sales.js`, a second bulk query (90 days of orders, KV `sizesales`) run after the coverage in the same rebuild and its own try. A sale is placed PER LINE, POS by `retailLocation`, online by the CLOSED fulfillment order holding it, because the re:do line is assigned to Scituate and placing a whole order by its fulfillments threw away 962 orders in 90 days. A bulk query cannot read fulfillments' own line items (a connection inside a list), which is why it reads `fulfillmentOrders`. "Refresh now" on this page and the home page (`refresh-button.js`) is the same cooldown-guarded `?fresh=1` as the inventory tool |
| `team-requests.html` + `team-requests.js` | Staff inbox for Build Your Team Store requests: edit products, drag logo placement, replace logos, build drafts. Worker side is `worker/src/teamreq*.js` |
| `barcode-data.js` | Generated barcode map (ASICS + ON), about 2 MB, committed |
| `apparel.html` + `on-apparel-converter.js` | ON apparel, on its own page. See "Apparel" below |
| `worker/` | The Cloudflare Worker: `src/*.js`, `test/*.mjs`, `wrangler.toml` |
| `tools/` | One-off `.mjs` backfill scripts that write straight to Shopify, and `.py` feed builders |
| `scrapers/` | The Chrome extensions that pull each supplier's B2B portal. See `scrapers/README.md` |
| `test/` | Node tests for front-end modules that decide inventory numbers |

Not loaded by `inventory.html`, effectively dead: `tracking-integration.js`,
`JsBarcode.all.min.js`. The loose `.xlsx`, `.csv` and `*-rollback-*.json` files in
the repo root are gitignored run artifacts and supplier data.

## Commands

```sh
# Worker
cd worker && npx wrangler dev --port 8790     # local worker (.dev.vars unlocks writes)
cd worker && npx wrangler deploy              # deploy, independent of git
cd worker && npm test                         # auth + needham + known-set + category + parity
cd worker && npm run parity                   # tag logic vs the Color Swatch originals

# Frontend
python3 -m http.server 8000                   # serve the tool from the repo root
node test/on-apparel.mjs                      # apparel converter: sizes, joins, guards
node test/newbalance-images.mjs               # NB photo join: colorway key, gallery order
node test/newbalance-create.mjs               # NB new-product CSV feeds Stage 4
node test/auto-tag-queue.mjs                  # post-create auto tagging stays add-only
node test/merrell.mjs                         # merrell converter: picker, CSV
node test/altra.mjs                           # altra converter: the 99+ trap, eight gender spellings
node test/canon-model.mjs                     # picker model matching: gender forms, NB families
node test/apparel-known-set.mjs               # apparel zeroing: Needham scoping, no-SKU guard
node test/picker-tabs.mjs                     # ON picker: shoes and apparel split on the article code
node test/on-supplied-images.mjs              # ON photos reach Stage 4 from the sidecar, no probing
node test/on-title.mjs                        # ON titles: a two-tone color is never the model
node test/on-model-identity.mjs               # a Volt is not an Echo: model, version, family prefix
node test/enrich-csv.mjs                      # applyToCSV round trip: a comma in Tags cannot shift a column
node test/on-apparel-type.mjs                 # ON apparel: garment type, size ladder, never typed as a shoe
node test/brooks-apparel.mjs                  # Brooks apparel: scraper sizes, garment fork, tabs, photo views
node test/remote-images-session.mjs           # Stage 4 photos: every create in a session looks up its own colourways
node test/create-batches.mjs                  # Stage 4: every batch of 20 is created, not just the first
node test/supplier-images.mjs                 # CDN photo keys, URL attach, folder pooling
node test/image-keys.mjs                      # the sku -> colorway key per brand, the Puma trap
node test/inventory-guardrail.mjs             # the pre-write gate, calibrated on 6 weeks of real files
node test/method-wiring.mjs                   # every this.x() call resolves, whole repo
node test/headless-close.mjs                  # headless runners SAVE the login: close, never kill
node test/on-headless.mjs                     # ON night runner: the cut point, shoes AND apparel, Needham by name
node extensions/order-prep/test/xlsx.mjs        # order prep: the upload sheet opens, UPCs stay text
node extensions/order-prep/test/never-submits.mjs # order prep: every click goes through the no-submit guard
node extensions/order-prep/test/on.mjs            # order prep, ON: our line to ON's grid, and the guard
node extensions/order-prep/test/brooks.mjs        # order prep, Brooks: SKU to FastTrack's grid, never places
node extensions/order-prep/test/asics.mjs         # order prep, ASICS: SKU to the basket API, state picker, never submits
node test/alt-text.mjs                        # alt text copy: codes, colours, only shoes get a noun
node test/seo-titles.mjs                      # seo titles: 60 char budget, distinctness beats the noun
node test/scraper-feeds-tool.mjs             # the scraper's CSV still feeds the inventory manager
node test/asics-headless.mjs                  # headless runner: row location, real converter, POD drift
node test/team-request-utils.mjs              # team store drafts: size ladders, logo box, logo fit in pixels
node scrapers/on/test/apparel.mjs             # ON scraper: apparel sizes survive a scrape
node scrapers/asics/test/api.mjs              # ASICS API: real qty not the 30 cap, gendered width
node scrapers/asics/test/location-per-link.mjs # a URL line can send its stock to Warehouse
node scrapers/asics/test/quantity-cap.mjs     # the page caps at 30+, a known limitation
node scrapers/asics/test/color-code-digits.mjs # apparel colour codes are TWO digits, not three
node scrapers/asics/test/readiness-gate.mjs   # the gate must open on a garment, not just a shoe
node scrapers/asics/test/delivery-windows.mjs # one delivery window, not six concatenated
node scrapers/asics/test/singlet-api-only.mjs # singlets read the API and never the capped grid
node scrapers/asics/test/rate-lockout.mjs     # a 429 asking for hours stops the sweep, no retry grind
node scrapers/on/test/reorder-filter.mjs      # ON: only stock the re-order catalog says you can buy
node scrapers/on/test/sku-size.mjs            # ON SKUs: apparel sizes cannot put a space in a SKU
node scrapers/on/test/images.mjs              # ON photos: lookup only, gallery rows in the product CSV
node scrapers/on/test/csv-quoting.mjs         # ON CSV: an inch mark in a name must not break the row

# Check a scraper CSV before writing it. Exit 0 means safe. Writes nothing.
node tools/inventory-guardrail.mjs <csv>
node tools/inventory-guardrail.mjs <csv> --accept   # record it as the baseline

# Capture the whole ASICS link list with no human driving Chrome. Writes a CSV
# and a verdict, never to Shopify. Needs the dedicated profile logged in once.
node tools/asics-headless-run.mjs --setup     # log the profile in, once
node tools/asics-headless-run.mjs             # capture, check, write a CSV
node tools/asics-headless-run.mjs --limit 3   # the first 3 links, for a smoke test

# ASICS FULL CATALOG, overnight (2026-11-12). Every style, shoes and apparel,
# from the stock feed, one file in Downloads, refused if any style fails after
# a retry. HOURS, not minutes: measured that day a stock call took 8 to 60s
# and there is no multi style call for a retailer. Judged against its OWN
# baseline (inventory-guardrail-baseline-fullcatalog.json, gitignored).
node tools/asics-headless-run.mjs --full-catalog --smoke 3   # whole path, 3 styles, always blocked
node tools/asics-headless-run.mjs --full-catalog             # the real sweep
node tools/asics-headless-run.mjs --full-catalog --accept-file <csv>  # record a checked night as the baseline
# nightly at 1 AM: tools/asics-fullcatalog-nightly.sh via
# tools/launchd/com.therunhouse.asics-fullcatalog.plist (install steps inside)
# THE ASICS SESSION DIES 2 HOURS AFTER ITS LAST USE (measured 2026-11-12: the
# b2b_sap_session cookie is reissued on every request with expiry +2h). A
# scheduled run after an idle evening lands on the login page and refuses,
# correctly. A run in progress keeps itself alive. Smoke test passed that day
# from a cold headless start: 3 styles, 85 rows, about a minute.
# So a KEEP-ALIVE visits the dashboard every hour at :30 (never :00, to miss
# the 1 AM run), logs in nothing, and raises a macOS notification when the
# session is already gone. It steps aside while a run holds the profile.
# A HARD KILL WAS LOGGING BOTH PROFILES OUT (found 2026-11-13). Chrome writes
# cookies in batches, and every runner ended Chrome with kill(), so the cookie
# ASICS reissues per request and the refresh token FastTrack rotates were never
# saved: the profile kept the previous login, already retired. ASICS died 2h
# after the smoke test, Brooks within the hour. tools/headless-close.mjs closes
# through the browser instead. Reproduced and pinned by test/headless-close.mjs.
# ASICS KEEPS TWO LOGINS, ONE FOR THE WEB PAGE AND ONE FOR ITS DATA (2026-11-14).
# The page login lapsed overnight while the data login was alive, so every
# product page loaded with an EMPTY grid and no redirect: the page scrape failed
# all 47 links over 76 minutes. The 1 AM job now runs --link-api: the same 47
# styles straight from the data (about 48 calls, 5 minutes, real numbers). The
# page grid also draws size columns ASICS does not list for a colourway, at 0;
# the feed leaves those out (716 of them, 492 on the store, NONE with Needham
# stock, checked 2026-11-14), and fills 0 for any size the catalog does list. Every run and keep-alive
# asks ASICS itself (basket 200, stock 429 = lockout) instead of the address
# bar, and the keep-alive always makes that data call because it renews it.
# Own baseline: inventory-guardrail-baseline-asics-linkapi.json (gitignored).
node tools/asics-headless-run.mjs --link-api        # the nightly ASICS run
node test/asics-link-api.mjs                        # session check + zero fill

# ASICS HAS A REQUEST QUOTA, AND ONE NIGHT OF THE FULL CATALOG EXCEEDS IT
# (2026-11-13). About 1,000 styles in, around 3 to 4 AM, every stock call
# answered 429 "Too Many Attempts." with Retry-After 17954, five hours. The
# retry pass then ground on until past 8 AM. The sweep now stops at the first
# long Retry-After and refuses with the time it lifts (rate-lockout.mjs). The
# quota itself is unsolved: the run needs splitting or slowing, an owner call.
# If the quota is per account it also blocks staff scrapes until it lifts.
node tools/asics-headless-run.mjs --keepalive   # one visit; log ~/Library/Logs/runhouse-asics-keepalive.log
# launchd: tools/launchd/com.therunhouse.asics-keepalive.plist. Installed
# 2026-11-12 pointing at the builder-hero-mockup worktree until merged.

# BROOKS FULL CATALOG, scheduled (2026-11-12). The same brooksFullCatalogSweep
# the scraper's Full catalog button runs, driven headless on its own profile
# (~/.runhouse-brooks-profile), about 90 seconds. 6 AM, noon, 6 PM, plus a
# keep-alive at :45. Own baseline, gitignored. Writes nothing to Shopify.
node tools/brooks-headless-run.mjs --setup       # log the profile into FastTrack, once
node tools/brooks-headless-run.mjs --smoke 3     # whole path, 3 styles, always blocked
node tools/brooks-headless-run.mjs               # the real sweep
node tools/brooks-headless-run.mjs --accept-file <csv>   # record a checked file as the baseline

# SAUCONY + MERRELL, every morning (2026-11-13). Both Wolverine brands, one
# shared login (orderwwwbrands.com, "Envoy"). The At-Once "CatalogUPCs" Excel
# staff download by hand is ONE form POST per brand (/api/b2b/products/excel,
# formJSON with includeInventory ON), about 20 seconds each, no per-style
# sweep. Verified against the hand downloads through the real converters.
# Writes nothing to Shopify. Own baselines per brand, gitignored.
node tools/wolverine-headless-run.mjs --setup       # log the profile in, once
node tools/wolverine-headless-run.mjs               # both brands: download, convert, judge
node tools/wolverine-headless-run.mjs --accept-file <xlsx> --brand saucony|merrell

# PUMA, every morning (2026-11-13). The "Master ATS" file is ONE request,
# /api/catalogs/<Master / ATS>.csv?csv[data]=availability (an Excel despite
# the .csv), all of Puma with Quantity Available per size, about a minute. The
# customer number and catalog are read from the portal each run, never written
# here (public repo). Replaces the page scraper for overnight use.
node tools/puma-headless-run.mjs --setup            # log the profile in, once
node tools/puma-headless-run.mjs                    # download, convert, judge
node tools/puma-headless-run.mjs --accept-file <xlsx>

# ALTRA, every morning (2026-11-13). Same platform as Puma, so Puma and Altra
# are now two configs for ONE shared runner, tools/b2b-ats-run.mjs. Altra's
# file comes from a SEASONAL catalog: the "<Season> <YY> (US)" one classified
# ATS ("Fall 26 (US)" today; the next season turns ATS by itself). Verified
# against the 6 Nov hand file: the same 6,632 sizes. New Balance is the likely
# third config (its export is described as identical).
node tools/altra-headless-run.mjs --setup          # log the profile in, once
node tools/altra-headless-run.mjs                  # download, convert, judge
node tools/altra-headless-run.mjs --accept-file <xlsx>

# NEW BALANCE, every morning (2026-11-13). The third config on the shared
# runner (newbalanceus.elasticsuite.com). Two traps: (1) the LOGIN is
# NBlogin, newbalance.my.site.com/NBlogin/s/login/, then the staff's normal
# route into Elastic Suite; logging into the /B2B portal and pressing
# Elastic's "External login" never signed Elastic in. (2) The drop ship
# catalog (CDS ASAP) is NOT in /api/catalogs, yet answers BY ID, so the rule
# is the id. 22 MB, about 4 minutes, 21,175 sizes; matched the 30 Oct hand file.
node tools/newbalance-headless-run.mjs --setup     # opens NBlogin; then go into Elastic Suite as usual
node tools/newbalance-headless-run.mjs             # download, convert, judge
node tools/newbalance-headless-run.mjs --accept-file <xlsx>

# HOKA, every morning (2026-11-13). HOKA EMAILS its ATS report instead of
# handing it over: GET .../draftOrders/report/atsReport (token from the
# portal, sent as authorization Bearer AND _t) queues it, DeckersB2B mails a
# link to needham@ (about a minute), the needham@ Apps Script posts the link
# to the Worker (/feeds/link, allowlisted to Deckers' report bucket) and this
# runner downloads it. A real link opens without a login and the file has
# wholesale prices: NEVER commit one, tests use a made up link.
node tools/hoka-headless-run.mjs --setup            # log the profile in, once
node tools/hoka-headless-run.mjs                    # ask, wait for the link, download, judge
node tools/hoka-headless-run.mjs --accept-file <xlsx>
# FIRST LIVE RUN 2026-11-16 found three things, all fixed. (1) The portal's
# "default" season is just the one somebody last picked; it had been left on
# "Fall 2026 Bondi 9" and the run got a one-model report. (2) Bondi 9 is a
# SEASON OF ITS OWN, so the Fall 2026 report alone would have zeroed about
# 73,000 Needham units of it. The runner now asks for EVERY In-Season season
# (seasonType), waits for each "<season> ATS Report" email, refuses a partial
# set, and joins them (mergeReports) before judging. (3) HOKA dates rows by
# its own clock, so after 7 PM Eastern every row read as tomorrow and the
# file came out at 0 units; hoka-converter.js now allows one day. About 25
# Bondi 9 colourways (11,670 units) are on the store but in NO season HOKA
# offers, so the tracker zeroes them, as for any brand.
# CORRECTION 2026-11-17: the report is of the WORKING ORDER's season (the
# HOKA cart), whatever seasonId is sent, and the runner now switches the cart
# the way HOKA's site does: an EMPTY cart only (else refused, untouched), POST
# /draftOrders {seasonId} per other season, report, two minutes, then the
# same switch back to the cart's own season, checked empty. Nothing added,
# submitted or deleted. HOKA DISCARDS an empty working draft when another is
# opened, so going back by the old draft id (workOn) found nothing and left
# no valid cart until a page load made one; never do that. Verified live
# 9:19 AM: both reports, 12,609 sizes, 726,076 units, PASS, cart back empty.

# ON, every morning (2026-11-13). The scraper already reads ON's API, so this
# loads scrapers/on/content.js (cut at "// Bootstrapping") in a logged-in
# Backstage page and runs its own fetchInventoryFromApi: about seven requests,
# ten seconds. Shoes AND apparel, as staff run it (a footwear-only file would
# zero every garment), the Needham account pinned BY NAME (the login holds
# four), the images file written too, and no page fallback.
node tools/on-headless-run.mjs --setup              # log the profile in, once
node tools/on-headless-run.mjs                      # capture, save, judge
node tools/on-headless-run.mjs --accept-file <csv>

# Scheduled files reach the inventory tool by themselves: each runner uploads
# its CSV and verdict (tools/feed-upload.mjs -> worker/src/feeds.js, write
# secret from ~/.runhouse-write-secret) and feeds-client.js loads the newest
# into the ASICS / Brooks card. Write skips a BLOCKED scheduled file.

# AND THEN THEY WRITE TO NEEDHAM BY THEMSELVES (owner decision 2026-11-14, "just
# have it write so I dont have to work on weekend"). After a PASS, every runner
# calls tools/auto-write.mjs, which loads inventory.html's own scripts in a vm
# and does what a person pressing the buttons does: picker default ticks (on
# Shopify), convert, align, low stock floor, zero removed colourways holding
# Needham stock, Needham rows only, Worker dry run, write. It REFUSES and
# writes nothing (macOS notification + log) when 40%+ of live colourways would
# be zeroed, 25%+ of stocked variants would go to 0, or Needham units would
# halve. ASICS writes the link list only, never the full catalog sweep. First
# live write 2026-11-14, Brooks: 385 of 385, then in sync, restore checked.
# Log ~/Library/Logs/runhouse-autowrite.log, rollbacks in
# ~/Library/Logs/runhouse-autowrite/. NEEDS ~/node_modules xlsx 0.18.5 AND
# papaparse 5.4.1; neither is in ~/package.json, so ANY `npm install` in the
# home folder prunes them (it did, once, 2026-11-14).
touch ~/.runhouse-autowrite-off                       # the off switch: runners still capture, nothing writes
node tools/auto-write.mjs <brand> <file> [<images.json>]          # dry run by hand
node tools/auto-write.mjs <brand> <file> --apply                 # write by hand
node tools/auto-write.mjs --restore <rollback.json> [--apply]    # undo a run
node test/auto-write.mjs                                          # the refusals and the wiring

# KEEP-ALIVES RUN THREE TIMES AN HOUR, EACH WITH A HARD LIMIT (2026-11-24).
# The night of 2026-11-23 the HOKA keep-alive HUNG for 19 hours holding the
# HOKA profile: every HOKA run after it skipped and the session expired under
# it. Every <brand>-keepalive job now runs through tools/keepalive-guard.mjs
# (--profile <dir> --limit 240 -- <runner> --keepalive): past 4 minutes it
# closes that profile's Chrome THROUGH THE BROWSER, then ends the process.
# Minutes per brand avoid the brand's own nightly start (puma :02/:22/:42
# because its run is :40). Tested on a deliberately hung job, then on Brooks.
# A JOB THE MAC SLEPT THROUGH RERUNS ON WAKE (2026-11-16). launchd does run a
# missed calendar job on wake, but lid shut that wake is a DARK WAKE: seconds
# long, no network. Every job fired then, failed, and counted as run, so
# opening the lid started nothing; a run the Mac slept under also HUNG (ON,
# two hours), and launchd will not restart a running job. tools/catchup.mjs,
# every 15 min (com.therunhouse.catchup): with a network, a job whose newest
# Downloads file predates its last slot is kickstarted (the installed job,
# same log, same auto write), a run far past its normal length has its Chrome
# closed THROUGH THE BROWSER first, a failed try waits 30 min, and caffeinate
# holds the Mac awake while it runs. Log ~/Library/Logs/runhouse-catchup.log.
node tools/catchup.mjs --dry                                      # what it would start now
node test/catchup.mjs

# NEW PRODUCTS FINISH THEMSELVES, nightly 3:30 AM, WRITING (owner decision
# 2026-11-12). Shoes created in the last 14 days: donor tags + description +
# SEO, group tags, registry stats, swatch rows (drafts included). Add only,
# rollback file per run. Brand new models with nothing to copy are LISTED in
# ~/Library/Logs/runhouse-finish-new-products.log, never invented.
node tools/finish-new-products.mjs            # dry run
node tools/finish-new-products.mjs --apply    # write

# Barcodes (after dropping new supplier files into the gitignored barcodes/)
# ON BARCODES FIXED 2026-11-17: 2,954 ON variants had an EMPTY barcode (2,304)
# or a 10 digit placeholder "19125..." (650, all Needham only, no store
# stock), not ON's EAN-13. A bad barcode sent "Draft in ON" to its fallback,
# which typed #90267-EXC (2) into the wrong colour. Valid but different codes
# are reported, never written. 1,711 have no entry in barcode-data.js and 209
# have a SKU size that disagrees with the Size option; both were left alone.
node tools/fix-on-barcodes.mjs                 # dry run; --apply; --restore <file>
python3 tools/build-barcodes.py               # writes barcode-data.js, barcodes only

# SEO backfills, dry run by default, --apply to write, rollback + --restore
node tools/backfill-alt-text.mjs             # lead image alt text, DONE 2026-10-30
node tools/backfill-seo-titles.mjs           # product seo titles, started, not finished
node tools/apply-collection-seo.mjs          # collection titles + meta from seo-drafts/

# Draft products carrying stock. Dry run by default, rollback + --restore.
node tools/attach-draft-images.mjs           # supplier CDN photos onto draft shoes
node tools/tag-recent-products.mjs --handles <file>   # cw-group/width/gender for a named list

# Backfills, dry run by default, --apply to write, each writes a rollback file
node tools/backfill-brooks-barcodes.mjs
node tools/tag-recent-products.mjs            # cw-group/width/gender on a new drop
node tools/clear-bogus-specs.mjs              # specs.* written from a blank registry cell

# ON apparel, after a create batch. Dry run by default, --apply writes.
node tools/prune-thin-drafts.mjs --since 2026-10-20 --min-units 10
node tools/tag-apparel-collections.mjs --since 2026-10-20   # collection tags, add-only
node tools/apparel-content.mjs --since 2026-10-20   # SEO copy + shopify.* category metafields
node tools/apparel-collections.mjs            # apparel:<group> tags + the apparel collections
node tools/brooks-apparel-content.mjs         # Brooks garment descriptions + Fit & sizing, from the DAM tech sheets
                                              # (tools/brooks-apparel-facts.json, facts only, add only)
node tools/reorder-on-apparel-media.mjs      # lead with the on-model shot, not ON's flat render
node tools/fix-on-blurry-images.mjs          # replace images uploaded at thumbnail size

# LA 2027 print on demand singlets. ASICS availability -> Warehouse.
node tools/audit-pod-pools.mjs --csv pod-audit.csv   # read only, the whole picture
node tools/set-inventory-policy.mjs --handles <a,b>  # turn OFF continue selling
node tools/push-asics-availability.mjs               # write ASICS stock to the LA listings
# and the capture that feeds it, pasted into the B2B console, not run by node:
#   tools/capture-asics-availability.js
node tools/tag-apparel-groups.mjs             # cw-group: tags so colourways collapse to one card
node tools/fix-la-singlet-listings.mjs       # category, SEO, vendor and type on the four LA listings
node tools/enable-file-upload.mjs            # logo upload on, by handle, in the LIVE theme
node tools/read-theme-asset.mjs <key>        # print a LIVE theme asset, read only
node tools/read-theme-asset.mjs x --list <sub>  # list live theme asset keys matching
node tools/backfill-singlet-skus.mjs         # SKUs so a scraped singlet row can join
node tools/clear-singlet-needham.mjs         # repair: singlets must have NO Needham level

# Redo, the returns app's cart line item
node tools/move-redo-location.mjs            # which store orders carrying it route to

# PHYSICAL STORE stock, not dropship. Owner directed, nothing calls it.
node tools/zero-falmouth-feetures.mjs        # dry run, --apply, --restore <file>

# Collective, the dropship marketplace: 2,728 products across 40+ vendors.
node tools/tag-collective-apparel.mjs         # the apparel tags, by VENDOR verdict
node tools/group-collective-colorways.mjs     # cw-group + swatches for one-product-per-colour

# Storefront navigation, 2026-10-21 restructure
node tools/split-trail-by-gender.mjs          # trail:mens / trail:womens + the 2 collections
node tools/build-nav-menu.mjs                 # writes main-menu-v2, never touches main-menu
node tools/wire-apparel-swatches.mjs          # swatch metafields, ACTIVE products only
node tools/delete-apparel-typed-as-shoes.mjs  # repair for the 2026-10-20 mistyping

# New Balance photos: Widen TIFs to a Stage 4 gallery folder (macOS sips)
node tools/convert-nb-images.mjs

# Brooks photos: Stage 4 pulls these from the supplier CDN by itself, so this
# is only for building a local archive or feeding another tool.
node tools/fetch-brooks-images.mjs --dry-run
```

To point the local UI at the local Worker, in the browser console:

```js
localStorage.setItem('rhWorkerUrl','http://localhost:8790');
localStorage.setItem('rhCatalogToken','dev-catalog-token-not-real');
location.reload();
```

Test status as of 2026-09-08: the whole worker suite passes, `npm test` exits 0.
The known-set fixture failures noted here previously were fixed in 937068f.

`worker/test/bulk-fields.mjs` guards a specific trap: `makeBulkAssembler` in
`catalog.js` is a WHITELIST. Adding a field to the bulk query and to
`buildCatalog`'s output is not enough, it must also be copied in the assembler,
or it arrives empty on every product in production while looking fine on the
paged dev path. That is how `createdAt` was lost for a month.

## Deploying

- The frontend is served by **GitHub Pages from `origin/api-integration`**, not
  `main` (`main` is about 110 commits behind). A change is live only once pushed
  to that branch.
- **Bump the `?v=N` on any JS file you edit, in the page that loads it**
  (`inventory.html`, `team-requests.html`, ...). Returning browsers hold the
  old file otherwise. Pages also caches the HTML for about
  10 minutes; open the site with any extra query (`?fresh=25`) to bypass it.
- The Worker deploys separately with wrangler and does not care about git.

## The rules that must not be broken

**This repo is public.** Supplier files carry wholesale pricing, so `.gitignore`
blocks `*.xlsx`, `*.csv`, `*.local`, `.dev.vars`, and the per-run rollback files.
Never commit those. `barcode-data.js` is committed on purpose because it is
barcodes only, no pricing.

**TWO THINGS WRITE TO A PHYSICAL STORE: `zero-falmouth-feetures.mjs` (one
owner directed run) and the INVENTORY RESET page (`inventory-reset.html`,
`worker/src/inventory-reset.js`, built 2026-11-06 on owner request).**
Everything else in `tools/` is Needham scoped for the reason directly below.
The reset page sets on hand to 0 for a slice of ONE location, picked by
brand, product type, tag or collection, or one of eight buttons, each a FIXED
search in the store's own types (`PRESETS` in inventory-reset.js, counts
2026-11-06): All men's shoes 2,728 and All women's shoes 2,791 (the "Men's
Shoes" / "Women's Shoes" types), All unisex shoes 147 (the "Unisex Shoes"
type) and Spikes 121 (the "Spikes" type plus the 4 spikes typed Unisex
Shoes; NOT the Track Spikes collection's rule, whose "track and field" tag
also catches team store apparel), both added 2026-11-09; Kids' shoes are
left out,
Socks 410 (the type plus the sock/socks TAGS the Socks collection uses, minus
two garments mis-tagged sock), Insoles 50, Apparel 6,896 (clothing types
only; socks, headwear, gloves and the Compression type, which holds socks
and sleeves, are not apparel) and Nutrition 76. A button ignores every other
filter, on the server too. Locations are an ALLOWLIST by owner decision:
Needham, Warehouse, Walpole, Falmouth. Scituate, the Run Bus and the event
locations are never offered, and a location added to Shopify later is not
resettable until it is added here. Three checks before a write: a "checked
the list" tick, the location name typed, and Reset pressed twice. It carries the three guards below, enforced again in the
Worker rather than trusted from the page, except that committed stock is
SKIPPED and listed rather than aborting the run, so one promised order
does not block a whole brand. A filter is required, so it can never be
"everything at a location". Every reset is stored under `invreset:` and can
be undone from the page, comparing against the 0 it wrote. It reads through
product SEARCH, not the location's levels: every location holds 20,000+
levels, almost all zero, while all men's shoes is 2,728 products, about a
minute. Measured 2026-11-06 at Walpole: 918 men's shoe items, 228 of them
BELOW zero, so the page reports shelf units and below zero items apart.

The Falmouth script, for the record: it sets the FALMOUTH on-hand to 0 on all 25
Feetures products, which is real counted sock stock in a shop, so it is not
part of any routine and nothing calls it. Run 2026-11-04 on owner request: 114
levels written, 64 carrying 300 units cleared and 50 sitting NEGATIVE at -127
brought up to 0, with Needham (248u), Walpole (119u) and every other location
untouched and verified by re-reading the store.

Three guards are worth keeping if this is ever copied for another brand or
store. COMMITTED stock aborts the whole run, because an unfulfilled order
pointed at that shelf becomes unpickable the moment you zero under it.
`compareQuantity` is sent on every line, so a number that changed between the
read and the write is rejected rather than clobbered. And the vendor and
location are literals, never a search, for the same reason
`tools/set-inventory-policy.mjs` takes explicit handles.

**Needham scoping.** Dropshipped product is footwear stocked at the single
**Needham** location. Every write is Needham scoped and every removed/zero
decision is computed against the Needham-scoped known set, so physical store
stock at Falmouth, Walpole or Scituate can never be touched.
`worker/src/inventory.js` refuses to write at all if `NEEDHAM_LOCATION_ID` is
unset, and `catalog-client.js` warns loudly when `needhamScoped` is false.

**The write gate.** `worker/src/auth.js` refuses any route marked
`forWrite: true` unless `AUTH_MODE === 'access'`. Do not soften it and do not add
a bypass. The intended way out of bearer mode is a cheap separate domain on
Cloudflare plus a real Access application. There is one temporary, owner directed
exception in production today: the `ALLOW_BEARER_WRITES=true` secret opens the
create route in bearer mode. Its safety comes from downstream guards, see below.

**Three separate secrets, three different jobs.**
- `CATALOG_TOKEN` is in `catalog-client.js` and therefore **public by
  construction**. It guards reads only.
- `WRITE_SECRET` is never in the bundle. Staff paste it once and it lives in
  `localStorage.rhWriteSecret`. It is required on top of the bearer token for
  every destructive route (`/inventory`, `/tags/*`, `/product/update|prices|media`).
- `ADMIN_TOKEN` gates the expensive `?fresh=1` rebuild and never reaches the browser.

The page password in `inventory.html` and the Firebase config are likewise public by
construction. Treat them as speed bumps, not as authentication.

**A created shoe carries a product CATEGORY, and that is load bearing.**
`buildProductSetInput` sets the Shopify taxonomy leaf `aa-8-1`, Athletic Shoes,
on any product whose type ends in "shoes", the same gate as the 2 lb weight.
Category is not decoration: Massachusetts exempts footwear under $175 and
Shopify applies that from the CATEGORY, the shopify.* category metafields only
become available once one is set, and the Google and Meta feeds read it.
Measured 2026-09-18, 980 shoes had none and every product this route created
was one of them, so new shoes were taxed where the older ones were not.

**THE APPAREL NAVIGATION IS A GROUP TAG, and three other options were ruled
out first.** `tools/apparel-collections.mjs` writes one `apparel:<group>` tag
per garment and the collections key on it. Why not something cleverer:

- **Not the product type.** 5,837 products carry an apparel type, but The Run
  House's own printed and team gear is the largest vendor in most of them (188
  Hoodies, 174 T-Shirts, 80 Shorts), so a type-keyed collection becomes a spirit
  wear page. Outside ON the types are also inconsistent: "Clothing", "Bra",
  "Legging", "Pant", "Shirts & Tops", and 293 women's products with no type.
- **Not the taxonomy category.** 1,382 of the 1,390 tagged garments do have one,
  but only ON's sit at a LEAF. 220 of the others stop at the parent "Activewear
  Pants", which lumps shorts, tights, joggers and track pants together, and 313
  stop at bare "Activewear". Useless for the split. It IS the right rule for the
  `on-apparel` brand collection though: `aa-1` is Clothing, so with descendants
  it takes every ON garment and NO ON shoe (shoes are `aa-8`, a different
  branch), needs no tag, and picks up future ON apparel automatically because
  the create route sets a category.
- **Not a smarter rule.** A Shopify smart collection is either all-AND or
  all-OR, NEVER mixed, so `tag = "womens apparel" AND (type = T-Shirts OR type
  = Tanks)` cannot be expressed at all. One tag per group is what makes the AND
  form possible.

The opt-in set is the `womens apparel` / `mens apparel` / `unisex apparel` tags
the two pre-existing apparel collections already use: 1,390 products, 42
vendors. Classification reads the product type first and falls back to the
TITLE, which is the only signal left for the untyped ones; measured 2026-10-20,
1,382 of 1,390 classified and the 8 that did not are listed and left alone,
never guessed. Rule order matters: bra first, then legging and tight before
short so "Zero Short Tights" is a tight, and the loose shirt and top words last
so "Tank Top" does not beat "tank".

`VENDOR` matching is CASE INSENSITIVE, verified 2026-10-20: the store holds both
"On Running" and "ON Running" and both sit in the collection whose rule says
"On Running". Socks, gloves and headwear get a group tag but deliberately no
collection, because `socks-1` (392) and `headwear` (59) already cover them store
wide and a second page for the same thing splits the SEO.

**SOME ON IMAGES WERE UPLOADED AT 200x200, AND THE CAUSE IS A CDN PARAMETER.**
ON's photography lives on CONTENTFUL, and a Contentful url takes sizing
parameters. The BARE url is the original; `?w=200` returns a 200 pixel crop.
Eight ON Club garments were created from a sized url, so the file sitting on
Shopify's CDN IS 200x200 and cannot be sharpened, only replaced from source:

| url | result |
|---|---|
| bare | 4000 x 4000, 3.4 MB |
| `?w=2500&fm=png` | 2500 x 2500, 1.7 MB |
| `?w=200` | 200 x 200 |

**This is the ASICS Scene7 trap again** (see the `?scl=1` note): check the size
a CDN returns BY DEFAULT, per host, before trusting it. Two hosts on this store
have now shipped tiny images this way.

2500 and PNG are not arbitrary: every other ON flat here is a 2500x2500 PNG and
PNG preserves the cut-out's transparency, so matching them matters more than the
last pixels of the 4000px original.

**The filename is the join back to the original.** The Shopify copy keeps
Contentful's filename, and `on-pdp-cache/` already holds the on.com pages
fetched by `apparel-content.mjs`, which carry the full Contentful paths. Index
the cache by filename, look it up, rebuild the url. 7,084 assets indexed from
101 cached pages, which covered all 8. A filename not in the cache is reported
and skipped, never guessed.

`fix-on-blurry-images.mjs` uploads the replacement and waits for Shopify to
report it READY before deleting the old one, because media processing is
asynchronous and deleting first would leave a product with no image at all.

**107 other small images remain**, on older products whose assets are not in
the cache: mostly footwear at 600 to 780px, from `Small-JPEG-...` and
`..._fpx.webp` sources that predate this pipeline. They are legible, unlike the
200px ones, and fixing them needs a source this cache does not have.

**ON'S LEAD IMAGE IS A FLAT CUT-OUT, AND THE RULE FOR FIXING IT IS THE
FILENAME, NOT THE POSITION.** Every garment the 2026-10-20 drop created led
with ON's flat render: the garment alone on a transparent background, no model
and no drape, which reads as a CAD mock up on a collection grid. The shot type
is in the asset name:

| suffix | what it is |
|---|---|
| `...-d.png` | flat cut-out, 2500x2500 square |
| `...-4x5-...-g1.jpg` | on-model studio shot, 2000x2500 |
| `...-1x1-...-ka-g1.png` | ANOTHER flat, also square |

**"Promote the second image" is almost right and quietly wrong.** On
`on-womens-club-boxy-t-barberry` the second image is a `ka` flat, so that rule
swaps one cut-out for another. Matching the 4x5 on-model pattern picks the right
shot wherever it sits and skips a product that has none.

Measured 2026-10-28 over the 282 garments: 1,660 on-model images, 253 flat `-d`,
9 flat `ka`, 23 other. 266 products had an on-model shot and exactly ONE already
led with it. `tools/reorder-on-apparel-media.mjs` promoted the other 265, moving
one image per product so the rest of the gallery order survives, and leaving the
16 with no on-model shot untouched.

**A SHOE MUST NOT BE GIVEN ANOTHER SHOE'S NAME, and the Cloudboom Volt was.**
Reported from the shop floor 2026-10-30 and traced to two independent causes,
which is why the HANDLE and the TITLE disagreed on the same row:

    on-mens-cloudboom-volt-bla    "ON Men's Cloudboom Echo 3"
    on-mens-cloudboom-max-all     "ON Men's Cloudboom Echo 3"
    on-cloudboom-strike-2-aco     "ON Unisex Cloudboom Strike"

Nine colourways across TWO models, all titled Cloudboom Echo 3 at $290. The
handle is built from ON's own product name before the matcher runs, so it kept
the truth while the title took the matcher's answer.

**Cause one: `getONProductInfo` matched on PARTIAL overlap.** Neither the Volt
nor the Max is in `onProductDatabase`, so each shared the single token
"cloudboom" with two entries and the tiebreak handed it the LONGER key name.
The guard that existed to stop exactly this could not express what it meant: it
read "require at least 2 meaningful overlaps (~12 points)" against a score of
`overlaps * 10 + keyWords.length`, so ONE overlap plus a two word key already
reached 12. Adding a count of matched words to a count of key words and
comparing the sum to a magic number cannot say "two overlaps", because the
terms are different units.

The rule is now stated directly: a key matches only when its word set EQUALS
the name's. A version number is part of the identity and is not ignored,
because this table still holds Cloudmonster 2, Cloudrunner 2 and Cloudsurfer 2
while ON ships the 3s, and treating a bare number as noise maps every v3 onto a
v2 record: wrong price, wrong weight, wrong drop, wrong stack. Returning
`default` is the SAFE answer, not a failure: callers do
`info !== db["default"] ? info.name : productName`, so an unknown model keeps
ON's own name and the settings price. A missing canned description costs
nothing next to shipping a shoe under another shoe's name.

The bare keys "cloudmonster", "cloud" and so on are deliberate ALIASES, each
pointing at the current version's record, and they still work.

**Cause two: ON prefixes a FAMILY onto the name and only "PR |" was stripped.**
The feed sends `Boom | Cloudboom Volt 1`, `Cloud | Cloud 6`, `Flow | Cloudflow
5`, `Monster | Cloudmonster 2`, and apparel adds `PAD |` and `PTR |`. Only PR
and PAD were removed, in EIGHT separate places including the handle builder, so
the rest rode into production: live handles read
`on-womens-runner-cloudrunner-3-fro` and titles read `ON Men's Cloud | Cloud 6`.
A pipe is not even legal in a Shopify handle.

It was partly hidden because the broken matcher replaced the whole name with a
database entry's name whenever it found any excuse to, washing the prefix away
as a side effect of the other bug. **Tightening the matcher alone would have
made the prefix MORE visible, not less**, so the two fixes belong together.
`ON_FAMILY_PREFIX` is one regex used in all eight places.

**Measured against the live store, 2026-10-30.** 494 ON products whose SKU
style is in the current feed, checked by comparing each title to the model the
FEED's handle implies. Two genuine mismatches, the rest being the inch mark
(`7"` against `7in`):

| SKU | the feed says | the title says |
|---|---|---|
| `ON-3MF30310485-ALL-7` | cloudboom-**max** | Cloudboom Echo 3 |
| `ON-3UG30025363-WHI-3` | cloudboom-**strike-2**-ls | Cloudboom Strike Light Spray |

So one ACTIVE product, `on-mens-cloudboom-echo-3-all-black` at $230, is really
a Cloudboom Max, and one lost its version. Renaming a live product changes its
URL, so that is a decision rather than a script. The Volt itself was never
created, so the damage stopped at the CSV.

`test/on-model-identity.mjs` pins all of it.

**ON'S OWN STATS COME FROM on.com, JOINED ON THE ARTICLE CODE.** The Backstage
B2B feed carries stock and price but no copy, and the review modal starts every
description empty, so the 2026-10-20 drop created 282 garments with nothing in
the description. ON's public site has the real numbers, and the join is exact
rather than fuzzy: `www.on.com/en-us/products.xml` is a plain sitemap of about
3,900 product URLs and **every URL ends with the article code**, the same code
inside our variant SKUs.

    .../3-core-shorts-1wf1015/womens/black-apparel-1WF10150553
    SKU  ON-1WF10150553-BLA-L

`tools/apparel-content.mjs` walks that, fetches ONE page per 7-character STYLE
(100 pages covered all 282 products), and reads weight in grams, fabric
composition, the feature bullets, the recycled-content claim and the country of
origin. Measured 2026-10-20: 269 of 282 matched on the full article code and the
other 13 on the style prefix, a colourway we carry that ON does not sell direct.
All 100 styles yielded a weight, a fabric and a feature list.

Three things are load bearing. The page is a Nuxt app whose data sits in a
FLATTENED `__NUXT_DATA__` array where every value is an index into one shared
array, so it has to be resolved by index, not read; a plain `JSON.parse` gives
numbers where strings belong. The product object is the one carrying BOTH `usps`
and `materials`, because any looser test picks up the recommendation carousel's
stubs. And robots.txt disallows `/api` and `/pdp`, so only the sitemap and
ordinary product pages are fetched, one per style, with a delay. Pages cache to
the gitignored `on-pdp-cache/`, about 77 MB, rebuildable in minutes.

**The description is composed, not copied.** Publishing ON's own meta description
verbatim would put a duplicate of their snippet on our page, which is the
opposite of SEO friendly, so the opening sentence is built here from the facts
and only ON's FEATURE BULLETS are reproduced, which is what the 41 ON garments
already live on this store do. Two traps found by reading the first dry run and
now guarded: a bullet is spliced into the sentence only if it names a PART of the
garment and carries no comma list, or you get "with recovery, all-day wear, soft
touch"; and a COTTON-dominant top gets a lifestyle sentence rather than a
performance one, because calling a 100% cotton Club tee "built for everyday
miles" is the kind of wrong a returns desk pays for.

**The shopify.\* CATEGORY METAFIELDS are metaobject references, not text.**
Shopify stores them as `list.metaobject_reference` pointing at entries of the
reserved `shopify--*` metaobject definitions. This app has `read_metaobjects`
but **not** `write_metaobjects`, so a value whose metaobject does not already
exist on the store cannot be created from here: those are reported and skipped.
Available 2026-10-20: color-pattern (82), fabric (23), activity (23),
activewear-clothing-features (24), neckline (9), age-group (5), target-gender
(4), sleeve-length-type (4), top-length-type (3). Empty, so never written:
size-type, liner-type, pocket-type, hood-design, hood-type, clothing-fit,
pattern, support-level. Mapping a value WRONG is worse than leaving it unset,
because a shopper filters on it, so `fabricOf` takes the highest stated
percentage and the feature rules only fire on phrases that clearly mean the
listed value.

**THE STORE'S APPAREL NAVIGATION IS TAG DRIVEN, on exact strings.** Read off the
live collections 2026-10-20:

| Collection | Rule |
|---|---|
| Women's Apparel `womens-apparel-1` | TAG = `womens apparel` AND inventory > 0 |
| Men's Apparel `mens-apparel-2` | TAG = `mens apparel` AND inventory > 0 |
| Women's `womens` | TAG = `women` OR `women's` |
| Men's `mens-1` | TAG = `Men's` OR `men` OR `mens` |
| Socks `socks-1` | TAG = `sock` OR `socks` |
| Hats & Headwear `headwear` | TAG = `Hats` OR `headband` |
| Short Sleeve `short-sleeve` | TAG = `short sleeve` |
| On Footwear and Apparel `on-running` | VENDOR = `On Running` |

A garment without those tags is on the site by direct link only: in no apparel
collection and no gender collection. The lowercase spellings are what the 41 ON
garments already live on the store carry, so they are the proven form, not a
guess. `OnConverter` emits them for 1xx article codes and
`tools/tag-apparel-collections.mjs` backfills, add-only. `short sleeve` is
deliberately NOT emitted: that collection is curated at 47 products and the tees
alone would nearly triple it.

**And the tag merge in `applyToCSV` is a UNION, not a replace.** The review modal
pre-fills its Tags box with `"<vendor>, <model>"`, so `enrich.tags` is never
empty, so the old two-way union replaced the column with just those two.
Footwear never noticed because inheritance from a live sibling puts cw-group,
width and gender back. Apparel has no sibling, so the 2026-10-20 drop created
all 365 garments carrying exactly `["ON Running", "<model>"]`, losing the gender
and garment-type tags the collections key on. Union also matches the house rule
that tagging is add-only outside `product-library.js`.

**THE LINK SCRAPER READS A CAPPED GRID, and that is a known, accepted
limitation.** The portal prints "30+" for any size over 30, which is
`maxQuantityDisplayed` in the data behind the page, and `parseQuantity` turns
that string into 30. Measured on TF3085 2026-10-23: Black S is really 161,
Black M 205, Red M 302, and all three read as 30. It UNDERSTATES, never
overstates, so the failure mode is a shoe looking less available than it is,
never overselling.

**A version that called the availability API instead was built and REVERTED on
2026-10-26. Do not simply rebuild it.** The API does return the real figures,
and the fast "Scrape All Shoes" button already uses it successfully. But
swapping the data source under the link scraper caused a chain of regressions
that cost far more than the cap does, and the bug that actually had staff
blocked was never the cap at all. What went wrong, so it is not repeated:

- `recordsFromAvailability` was written for the fast path and reads CATALOG row
  fields (`itemCode`, `itemName`, a NUMERIC gender, `widthLabel`,
  `compactSizes`). Colorways built from `getProductInfo` and `findColors` carry
  `styleId`, `productName` and a gender WORD, so only `colorName` overlapped and
  every record came back with no style, no name and no gender. The array was
  non-empty, so the DOM fallback never fired either.
- Fetching the catalog to fix that costs 5.7 MB per call (3,713 rows,
  measured), and `sessionStorage` CANNOT hold it: the write throws
  QuotaExceededError every time. The throw was caught, so the cache silently
  never worked and every link re-downloaded 5.7 MB against an endpoint that
  soft throttles with 202. Filtering to the run's own styles fixes that (25
  rows, 25.7 KB) but is more machinery again.
- `availability[]` is ONE BLOCK PER DELIVERY WINDOW, not chunks to merge.
  This one is now FIXED, and it had been doing real damage. See the next
  section.

If it is worth doing, build it ALONGSIDE the page path and compare both against
real pages before anything switches over.

**THE LOADED EXTENSION IS `scrapers/asics`, AND CHROME DOES NOT RE-READ IT ON A
PAGE RELOAD.** Verified 2026-10-23 out of Chrome's Secure Preferences: the
Default profile loads extension id `jenlmlkpgjkimakmkcpffmbhpcmhiamf` unpacked
from `/Users/ryanmartin/Inventory-Manager-Runhouse-2/scrapers/asics`, so the
repo IS the live extension. Two stale copies sit on the Desktop
(`asics-scraper-2`, both 2026-09-15, 37 KB smaller) and neither is loaded. Do
not edit those.

A fix can therefore be correct on disk, committed, and still not be what the
page runs: the content script is re-read when the extension is RELOADED on
chrome://extensions, and `background.js` only then.

Also worth knowing when reading a B2B console: `/Users/ryanmartin/Desktop/chrome
extensions /shipping` also injects on b2b.asics.com and logs
`detectB2BSite returned: asics`, which is NOT this scraper.

**THE BUG THAT HAD EVERY SCRAPE FAILING WAS A METHOD ON THE WRONG CLASS.**
`locationForScrapedUrl` was written inside `UnifiedShopifyConverter` while its
only caller, `extractCurrentPageDataBackground`, is on
`EnhancedASICSInventoryExtractor`. So `this.locationForScrapedUrl` was
undefined and EVERY page of EVERY run threw

    TypeError: this.locationForScrapedUrl is not a function

immediately AFTER extracting its rows successfully. The console read
"Extracted 80 inventory records", then "AUTO-SCRAPER: Inventory CSV format
verified", and then the run died. So the symptom was a scrape that plainly
found its data and still produced no file, on footwear and apparel alike, and
nothing in the message pointed anywhere near a location feature.

The timeline pins it: the last CSV the link scraper produced is dated
2026-10-22 13:19, and the commit that introduced this is 2026-10-23 10:19. It
broke the tool for four days and survived a revert, because it predates the
work that was reverted.

`location-per-link.mjs` is the OTHER half of the lesson. It pulled the method's
TEXT out of content.js with a regex and ran it as a standalone function, so it
proved the logic correct and proved nothing about whether anything could CALL
it. It stayed green throughout. It now loads the real class and asserts the
method is callable on an instance of the extractor and absent from the
converter.

**`alert()` ON COMPLETION FREEZES THE TAB.** `completeBackgroundScraping` ends
every run with a modal `alert()`, which blocks the renderer: the extension stops
receiving events, the navigation loop cannot advance, and Chrome itself reports
that it is waiting for the user. Reproduced 2026-10-26 by running a one url
scrape and watching the tab stop evaluating `1 + 1`, then failing to close with
"Chrome may be waiting for the user". Four more sit on the fast path, on a
download error and on two input validations.

The completion one IS now fixed, because with the TypeError above repaired it
became the next thing standing between a working scrape and a usable file: the
run finished, downloaded, and then froze the tab it finished in. It is a banner
now, and the six status fields above it already said the same thing. The four
remaining alerts fire on a human mistake before a run starts, or on the fast
path, which is a different situation; replacing those is a separate change.

**THE READINESS GATE WAS THE THING REFUSING APPAREL, not the extractor.**
`checkPageReadinessEnhanced` decides whether a scrape may run at all, and on
timeout it reports "No inventory data found" WITHOUT EVER CALLING THE
EXTRACTOR. The same words are printed by a second, unrelated path inside
`extractCurrentPageDataBackground`. That duplicate wording is why this took
several rounds: fix after fix went into the extractor while the gate in front
of it never opened.

The gate was footwear shaped in four independent ways. Measured on the live
women's singlet TF2934, 2026-10-26, on a FULLY rendered page:

| condition | demanded | actually present | result |
|---|---|---|---|
| colour code | `/^\d{3}$/` | 2 digits | 0 valid |
| size cell | numeric 6 to 16 | XS S M L XL 2XL | 0 valid |
| cells per row | `>= 10` | 6 | 0 valid rows |
| minimum sizes | `>= 10` | 6 | fails |

Every threshold was an absolute number standing in for "the ladder has finished
rendering", which only holds when the ladder is a shoe's. They are now relative
to the page's own shape: a full row is `max(3, sizeCount)` cells, and
completeness is `quantityCount >= sizeCount`. That is STRICTER on footwear than
ten was, so it cannot fire early on a half drawn grid. Verified after the fix:
the singlet gate opens with 6 colours, 6 sizes, 6 rows and 36 quantities, and
1013A141 still opens with 4 colours and 4 full rows, emitting the same 80
records as before.

**A fifth bug fell out of it: the `>= 6` bound was wrong on FOOTWEAR too.**
Style 1013A141 runs 3.5 to 13, so the gate counted 15 sizes where the ladder is
20 and silently ignored 3.5 through 5.5. `findSizes` has no such bound and read
all 20, so the gate and the reader disagreed about the same page.
`sizeTokenKind` is now the single vocabulary both use, numeric 1 to 20 or the
apparel words, and it rejects what `.bg-primary.text-white` also catches:
"Yes", "Accept", "Add to Cart" and a staff email address.

**A COLOUR CODE IS TWO OR THREE DIGITS, and `findColors` demanded three.**
Footwear codes are three ("001", "020") so the test was never wrong on a shoe,
which is why it survived this long. Apparel codes are TWO. On the live TF3085
page the swatch row is `23-RED 01-WHITE 43-ROYAL 50-NAVY 90-BLACK 94-STEEL
GREY`: the selector found all six elements and the digit test threw all six
away. `color-code-digits.mjs` pins both widths and keeps the rejections
rejected.

**And `findSizes` no longer INVENTS a ladder.** It used to return a hardcoded 17
slot shoe ladder when it read nothing, and `extractInventoryData` maps quantity
cells onto the ladder BY POSITION, so on a garment six apparel quantities
silently became shoe sizes 6 through 8.5 in a file that looks perfectly valid.
That is the exact ON scraper bug `checkFile` exists to refuse. Reading nothing
now means no rows, which is the honest answer.

**Two readings that look alarming and are not the fault.**
`li[data-v-e4dd3fec]` is ALREADY 0 on the live site, that vue scope hash
changed and the generic `li` fallback covers it. And the colour swatches and
quantity grid render ASYNC, several seconds after navigation, so a scrape that
runs too early sees zero of everything; that is what the wait time per page is
for.

**NOTHING FETCHES SUPPLIER STOCK ON A SCHEDULE, and the daily cron is not that.**
`0 9 * * *` rebuilds the catalog KV, which READS Shopify into cache. Dropship
shoes are updated when a human opens the B2B portal, runs the scraper, drops the
CSV on the tool and presses Write. The scraper is a Chrome extension precisely
because it rides the staff member's authenticated session; a Worker has no way
into ASICS B2B. Any "daily update" for these singlets is the same manual run
until there is an ASICS EDI feed, which is already on the rep list.

**BROOKS HAS A CEILING AT 100 AND NOBODY KNEW.** This file documents the ASICS
"30+" cap at length and said nothing about Brooks, which has exactly the same
bug and more of it. `scrapers/brooks/content.js` reads the FastTrack grid and
does, literally:

    if (placeholderText === '100+') {
        currentInventory = 100;
    }

Measured 2026-10-29 across 14 real Brooks files spanning six weeks: the maximum
is **exactly 100 every single time and NEVER once above it**, with 58 to 59% of
non-zero rows pinned there, about 1,900 rows a run. No real distribution does
that. ASICS by comparison puts 40% of its non-zero rows on its ceiling.

It UNDERSTATES, never overstates, so the failure direction is the safe one and
nothing has been oversold because of it. Fixing it properly needs an API path
the way ASICS has one, and the Brooks account's
`is-export-products-allowed` flag is off, so it stays a known limitation for
now. It is recorded here so the next person does not rediscover it, and the
guardrail reports it on every run.

**AND BROOKS DELIBERATELY DISTORTS LOW STOCK.** `applyInventorySecurity` in the
same file is applied to every quantity before it reaches the CSV:

| real quantity | what is written |
|---|---|
| 3 or fewer | **0** |
| 4 to 10 | **1** |
| above 10 | the actual number |

So a Brooks zero does not mean the supplier has none, and a Brooks 1 means
somewhere between 4 and 10. That is intentional, presumably to avoid selling
thin supplier stock, and it is left alone. Two consequences worth holding:
Brooks' 35% zero share is partly synthetic, and its most common non-zero value
being 1 is this rule, not the data.

**AN UNATTENDED RUN NEEDS A GATE, AND A STATISTICAL ONE IS NOT ENOUGH.**
`tools/inventory-guardrail.mjs` reads a scraper CSV and exits 0 only if it
looks safe to write. It is an ADDON: nothing calls it yet, the write path is
unchanged, and it writes nothing itself. The point is that a human watching a
run catches a broken file by eye, and a thrice-daily job has nobody watching.

It was calibrated against six weeks of real ASICS files, 2026-09-15 to
2026-10-27, and that is the only reason it is useful. The first version used
ABSOLUTE thresholds and blocked nine of eleven good runs:

- **ASICS is routinely 63 to 68% zero.** Most sizes of most colourways really
  are out of stock at the supplier. An absolute "15% of a brand at zero" rule
  fires on every single run.
- **Rows really do sit on exactly 30**, because the portal prints "30+" and the
  page path reads it literally: 13 to 15% of ALL rows, which is 36 to 40% of
  the NON-ZERO ones. The guardrail reports the second figure, since a ceiling
  is a statement about rows that carry a number. Either way it is a known,
  accepted limitation, not an event.
- **A style can be genuinely sold out.** `1011B` read 97% zero on 2026-09-18
  and 97% again on 2026-09-21, two good runs three days apart.

So every threshold is measured against the LAST ACCEPTED RUN, not against an
absolute. What matters is a brand zeroing out 20 points MORE than last time, or
the cap share jumping 10 points, never the level itself. A gate that fires on
good runs gets switched off, which is worse than no gate.

**AND THE CHECK THAT MATTERS MOST IS NOT STATISTICAL AT ALL.** The 2026-10-27
file, the one that created 45 Needham inventory levels on print-on-demand
singlets, is statistically indistinguishable from a good run: 7,647 rows,
48,771 units, 63% zero, 40% of its non-zero rows on the ceiling, every figure
in line with the five runs before it. The fault was 96 rows out of 7,647 carrying `Needham` instead
of `Warehouse`, which is noise to every threshold above and always will be.
`POD_STYLES` is therefore a NAMED rule: TF3085 and TF2934 rows must go to
Warehouse, full stop. The list is explicit rather than a `/^TF/` pattern for
the same reason `tools/set-inventory-policy.mjs` takes explicit handles, a
pattern would quietly catch a future ASICS apparel style that genuinely is
stocked at Needham.

Against the real history it now passes nine of eleven files and blocks exactly
the two that caused damage: 2026-10-14 on `DUPLICATE VARIANTS` (31,094 of
39,131 rows, the delivery-window bug) and 2026-10-27 on `PRINT ON DEMAND IN
THE WRONG PLACE`. 2026-09-22 also blocks, correctly, at 2,343 rows against
7,745, a partial scrape.

    node tools/inventory-guardrail.mjs <csv>            # exit 0 means safe
    node tools/inventory-guardrail.mjs <csv> --accept    # record as the baseline

**THE CEILING IS DETECTED, NOT CONFIGURED, and that is how Brooks was found.**
The first version hardcoded 30, so it was blind to every brand but ASICS.
Measured over the newest real file per brand, 2026-10-29:

| brand | rows | max | most common non-zero | verdict |
|---|---|---|---|---|
| ASICS | 7,647 | 30 | 30, 40% of non-zero | a ceiling |
| BROOKS | 5,003 | 100 | 100, 58% of non-zero | a ceiling |
| HOKA | 3,057 | 2,100 | 300, 19% | NOT a ceiling, round pack sizes |
| PUMA | 3,678 | 452 | 1, 12% | healthy |
| ON | 7,112 | 4,069 | 1, 5% | healthy |

The signature that separates a cap from honest round numbers is that on a
capped feed almost NOTHING sits above the most common non-zero value, because
everything deeper piles onto the ceiling instead. HOKA is the case that makes a
naive rule fail: 300 is its commonest value but 2,100 exists, so those are real
pack quantities.

**"NOTHING above it" was the first rule and it was too strict**, which cost the
warning on the very first clean run. One ASICS file now carries BOTH sources:
the page scrape caps at 30, and the two singlet styles come from the uncapped
availability API and run into the hundreds. So 1,051 rows sat at 30, 38% of the
non-zero ones, 57 rows exceeded it, the maximum was 302 and the ceiling went
unreported. A mixed file is the NORMAL case now that the singlets ride the link
list. Measured 2026-10-29, share of non-zero rows above the modal value:

| file | above modal | verdict |
|---|---|---|
| ASICS page only | 0.0% | ceiling |
| BROOKS | 0.0% | ceiling |
| ASICS page + api, mixed | 2.0% | ceiling |
| HOKA | 17.2% | no ceiling |
| PUMA | 88.3% | no ceiling |
| ON | 95.5% | no ceiling |

Nought to 2 against 17 and up is a wide gap, so the threshold sits at 5%.

The ceiling EXISTING is a warning, since it is a known limitation. What blocks
is the ceiling MOVING, which means the capture changed under you, or more of
the file piling onto it, which means more of the file is a guess.

**THE PER-GROUP ZERO CHECK IS BY STYLE FAMILY, NOT BY BRAND, and the name hid
a false positive.** Each run is one supplier, so grouping inside a file can
only be by style. The key shape is brand dependent: ASICS SKUs are
`1011C127-001-10` so stripping trailing digits gives `1011C`, a family of about
3,700 rows, while Brooks SKUs are `110442297-...` where stripping leaves
nothing, so every style becomes its own group of 30 to 90 rows. Brooks style
110442297 is legitimately 98 to 100% zero, which tripped the
almost-entirely-zero rule on 6 of 14 good Brooks runs. A single sold out style
is not a brand collapsing. A group must now be at least 4% of the file before
it is judged, which keeps every ASICS family that has ever caught anything and
drops the noise, and a FILE WIDE zero check was added that needs no grouping at
all and therefore works on any SKU shape.

**Validated against a second brand, which is the only reason to trust it.**
Walked chronologically, each accepted run becoming the next baseline: ASICS 9
of 12 pass with the 3 blocks being 2026-10-14 (duplicates, whole-file zeroing,
three family jumps), 2026-09-22 (2,343 rows against 7,745) and 2026-10-27 (the
singlets at Needham). Brooks 11 of 13 pass, the blocks being the two genuinely
partial files at 481 and 225 rows and one 2026-09-17 scrape carrying 285
duplicated rows.

**A DUPLICATE THAT AGREES IS HARMLESS, ONE THAT DISAGREES IS A WRONG NUMBER.**
A Shopify import keeps the LAST row for a variant, so duplicates carrying the
same figure write what they would have written anyway. Duplicates that
disagree let row ORDER decide, and the dangerous subset is a zero landing last
over a real figure, because that zeroes stock that exists. Treating both the
same was too lenient at one end and too noisy at the other: measured 2026-10-29
over chunked exports, 2, 5 and 8 zero-wins duplicates per 1,000 row chunk,
which is 0.2 to 0.8% and sailed under a 1% share threshold while quietly
zeroing that many real variants. ANY zero-wins duplicate now blocks, because
one is already a wrongful zero, while agreeing duplicates are only a warning.

**The guardrail found a hand-assembled file that would have zeroed real stock.**
`puma-inventory-final.csv` in Downloads has 971 of 2,611 variants repeated and
**506 of them disagreeing**, in the shape `1 then 0` and `13 then 0 then 0`, so
an import of it writes zero over stock that exists. All five genuine Puma
scraper outputs have ZERO duplicates, and the `combined-` and `unified-`
files, which are the real import channels, are clean too. So this is not a
Puma scraper bug, it is what a hand concatenated file looks like, and it is
exactly the thing worth catching before a write.

**"NOT A SHOPIFY INVENTORY CSV" IS ITS OWN ANSWER.** Columns are found by NAME
because the format varies: the ASICS scraper writes 19 columns, Puma's writes
20 (it adds Barcode at position 10), and an older Puma export is a different 10
column format with no `On hand (new)` at all and `Main Location` in the
Location column. Handed that last one the reader used to return a full set of
rows whose every quantity was NaN, and the verdict read "a row has a non
numeric quantity", which sends you hunting for a bad row in a file whose
problem is that it is the wrong KIND of file. It says which column is missing
now.

**THE BASELINE CARRIES A VERSION, because changing what a field MEANS is a
silent trap.** `atCapShare` used to be the share of ALL rows and is now the
share of NON-ZERO rows. An old baseline's 0.14 against a new run's 0.38 is a
units mismatch, not a change in the data, and it blocked a run that had just
been verified good at 47 links out of 47. An older baseline is now reported as
stale and the fields whose definition moved are SKIPPED for that run, while
rows and units, which never changed meaning, are still compared. A safety
device whose reference format changes has to say so and ask to be re-accepted,
never produce a confident wrong answer from a stale reference.

**It fails closed.** No baseline is a BLOCK, not a pass, so the first run has
to be looked at by a human. `--accept` refuses to record a file that failed any
check other than the missing baseline, because the baseline is what every later
run is judged against and accepting a bad one makes that fault the new normal.
`inventory-guardrail-baseline.json` is gitignored: it is per-machine, and a
shared one would be comparing two different link lists.

`test/inventory-guardrail.mjs` is 32 assertions and every one reproduces a bug
that shipped. Both calibration findings are pinned there too, so a future
tightening of a threshold fails the suite rather than quietly blocking every
run.

**THE HEADLESS RUNNER CAPTURES THE ASICS LIST WITH NO HUMAN CLICKING, AND IT
STILL WRITES NOTHING TO SHOPIFY.** `tools/asics-headless-run.mjs` reads the
same Firestore link list the page reads, drives a headless Chrome on a
dedicated profile, and emits the same 19 column inventory CSV the extension
produces, then runs it through the guardrail and prints a verdict. The import
is unchanged: a human still presses the button, or does not, on the strength of
that verdict. Capture is what is automated here, not the decision.

    node tools/asics-headless-run.mjs --setup      log the profile in, once
    node tools/asics-headless-run.mjs              capture, check, write a CSV
    node tools/asics-headless-run.mjs --limit 3    smoke test on three links

**IT REIMPLEMENTS NOTHING.** Both extension files are read off disk and
evaluated, so there is one copy of every rule that decides a number:
`content.js` for the readiness gate, `findColors`/`findSizes`, the API only
singlet path and `locationForScrapedUrl`; `background.js` for
`convertToInventoryCSV`, which is the converter that actually decides the
Location column. A selector fix in the extension reaches this for free, and
nothing fixed here can drift from what staff run by hand. `background.js` ends
in `chrome.runtime` listeners so it gets a stub, and the CSV helpers touch no
chrome API. `test/asics-headless.mjs` fails if the injection cut point,
`API_ONLY_STYLES`, the readiness gate or `locationForScrapedUrl`'s signature
moves.

**THE PROFILE IS ITS OWN, AND LOGGED IN BY HAND ONCE.** Chrome locks a
user-data-dir, so reusing the staff member's everyday profile would collide
with whoever is using Chrome and a half copied profile is a good way to corrupt
a login. `--setup` opens a genuinely separate browser, which needs a distinct
`--remote-debugging-port`: macOS hands a url to a RUNNING Chrome and ignores
`--user-data-dir`, so without it the login lands in the everyday profile and
this one stays empty with no symptom but a later "not logged in". How long an
ASICS session survives is still unmeasured, which is the open question about
running this on a schedule.

**Measured on the first full run, 2026-10-29.** 47 links, 6,423 rows in 872
seconds, about 19 seconds a link. 42 links captured and 5 failed, and the
verdict refused the file for exactly that reason. The failures are what the
run was for:

| failures | cause | fixed by |
|---|---|---|
| 2 | `basketNoFromUrl is not a function`, both singlets | defining it, see above |
| 3 | the grid never drew inside 40 seconds | one retry per link |

**A clean 47 of 47 was then observed**, 2026-10-29 18:52: 7,007 rows in 696
seconds, one retry used, both singlets via the API to Warehouse, verdict PASS,
exit code 0. That run is now the recorded baseline, so the next one is compared
against a file somebody actually looked at.

**A PARTIAL FILE IS A BLOCK, AND ONLY THE RUNNER KNOWS IT IS PARTIAL.** The
guardrail sees the file and nothing else, so a run that skipped eight links
looks to it like eight styles of stock genuinely vanishing. The runner
therefore counts failures itself and blocks on any of them. Two related rules:
a redirect to a login page stops the WHOLE run rather than failing every
remaining page, and each link gets one retry first, because the grid draws
several seconds after navigation and occasionally does not draw at all, and one
slow page should not throw away the other 46.

**A DEAD BROWSER TARGET USED TO MAKE THE RUNNER EXIT 0, SILENTLY, HAVING DONE
NOTHING.** This is the worst failure shape available for an unattended job and
it is worth understanding. The CDP client returned a promise that settled only
when a reply arrived. If the page target went away mid run, which it does when
a tab is closed or a renderer crashes, no reply ever came, the `await` never
resolved, nothing else was queued, the event loop drained and **Node exited
with code 0**. No verdict, no CSV, no error, and a caller checking the exit
code reads success while the stock quietly goes stale. Observed on the
2026-10-29 full run, which stopped after link 32 and exited 0.

Three things stop it, and the third is the one that matters: every CDP call has
a 60 second deadline, a socket close or error rejects everything outstanding,
and `main()` tracks whether a verdict was actually PRINTED and refuses to exit
0 otherwise. "No verdict" is reported as a failure, never as "no changes".

**AND THE SELF LAUNCHING PATH IS THE ONE A SCHEDULE USES, so test that one.**
Every early run reused the browser left open by `--setup`, which is the
convenient path and not the real one. Verified separately 2026-10-29 with no
browser running: it launches its own headless Chrome on the profile, and the
ASICS session survives a full browser restart, so the login is on disk rather
than in the window.

**ZERO ROWS IS NOT SILENTLY ACCEPTED.** An API only singlet whose call failed
returns nothing on purpose, rather than the page grid's capped 30, and a style
really can be discontinued. Either way it is retried and then recorded as a
failure, so the verdict refuses the file rather than importing a hole.

**AND THE LINK LIST COULD NOT SAY "WAREHOUSE", WHICH IS THE 2026-10-27 BUG
STILL LIVE.** The extension takes the location as a word after the url on the
pasted line. The Firestore list has no field for it and "Copy All Links"
emitted the bare url, so the two singlet entries, both of which ARE in the
list, came across with no location and the converter's fallback sent them to
Needham. Every manual scrape was one import away from repeating the write that
had to be repaired by hand.

`B2BLinkManager.locationFor` now derives it from the STYLE and `copyActive`
appends it, so the copied list carries `<url> Warehouse` on those two lines and
is byte identical on every other. Derivation rather than a stored field on
purpose: a field would sit empty on the two links that already exist and need a
human to fill it in, which is exactly the step that failed. The list is
duplicated in `b2b-links.js` and `tools/inventory-guardrail.mjs` because one is
a browser global and the other an ES module, and `test/asics-headless.mjs`
fails if they disagree, the same guard `worker/test/brand-registry.mjs` gives
the two brand tables.

`b2b-links.js` was also the ONE script tag in `inventory.html` carrying no `?v=`
cache buster, so a returning browser would have kept the old copy and gone on
emitting bare urls with nothing to show for the fix. It is `?v=2` now.

**`locationForScrapedUrl` WAS OFF BY ONE, and it was harmless only by luck.**
It read `urls[(currentIndex || 1) - 1]`, written as though `currentIndex` had
already advanced past the page being scraped. It has not: the only caller is
`extractCurrentPageDataBackground` and `config.currentIndex++` runs AFTER it.
So the primary lookup returned the PREVIOUS line's url, which means a link
listed immediately after a Warehouse line inherited Warehouse, a footwear
style's stock written to the wrong location. The Warehouse line itself was
saved only by the path match below it. Nothing went wrong in practice purely
because the two singlets sit LAST in the live list, which is one reordering
away from not being true. The regression is now pinned both ways in
`scrapers/asics/test/location-per-link.mjs`, whose fixtures had themselves been
written to the off-by-one convention.

**THE REDO LINE ITEM IS PARKED AT A CLOSED STORE TO KEEP IT OUT OF THE FEED.** `re:do` is
the returns app. It drops a line item into the cart: product handle
`free-returns-on-shoes-only-does-not-apply-to-printed-apparel`, UNLISTED,
vendor `re:do`, five variants all sharing the SKU `x-redo`, inventory NOT
tracked, quantities a nominal million.

**IT LIVES AT SCITUATE ON PURPOSE, AND SCITUATE BEING CLOSED IS THE POINT.**
Stocking it at a closed store is what keeps this line item OUT OF THE PRODUCT
FEED. It is not a fulfilment decision and it is not a mistake to be tidied up.

**DO NOT "FIX" IT BY MOVING IT TO AN OPEN STORE.** That is exactly what
happened on 2026-10-30: Scituate was noted as closed, this file said the
location decides order ROUTING, the obvious inference was that returns were
being sent to a shut store, and the line was moved to Walpole. Moving it there
puts the item back in the feed, which is the thing Scituate was chosen to
prevent. It was reverted the same day, so the item is at Scituate and nowhere
else, which is correct.

The routing effect below is real but it is the SIDE effect, not the reason.
Shopify assigns an order to a location that stocks EVERY line item, and this
line was once stocked at Walpole and nowhere else, so every order carrying it
was pulled to Walpole. Moved to Scituate 2026-10-28.

Two things to know before touching it again. The quantity is cosmetic, since
tracking is off, but it is set to a million to match what Redo itself wrote, so
nothing breaks if tracking is ever switched on. And the ORDER OF OPERATIONS
matters: `tools/move-redo-location.mjs` activates the new location BEFORE
deactivating the old, and refuses to deactivate if any variant failed to reach
the new one, because an item stocked at zero locations cannot be fulfilled at
all. It also refuses outright if the target location is inactive or does not
fulfil online orders.

That last refusal is now a hazard rather than a safety rail: Scituate is the
INTENDED home and it is a closed store, so if it is ever deactivated in
Shopify the tool will refuse to move the item back to it. Anyone changing that
check should read the paragraph above first.

**"WRITE ALL INVENTORY TO SHOPIFY" IS NEEDHAM ONLY, AND A WAREHOUSE ROW MUST
NOT RIDE IT.** The button in `main.js` builds a payload of `{ sku, quantity }`
with NO location in it, and `worker/src/inventory.js` targets
`NEEDHAM_LOCATION_ID` and nothing else, by design. So a row asking for another
location is written to Needham instead, silently.

That was unreachable for as long as the singlets matched nothing. It became
reachable on 2026-10-27, when they joined the ASICS link list and had SKUs
backfilled so their rows finally joined: scrape, drop the file on the tool,
press the button, and a few hundred singlets appear as real dropship stock at
Needham. The same write that had to be repaired by hand that day, through a
different door.

`writeAllInventory` now HOLDS BACK any row whose Location is not Needham,
counts them and says where they were going. Held back rather than redirected,
deliberately: the fix is not to teach that route about other locations,
because Needham scoping is what keeps a dropship write off a garment someone
counted on a shelf. The CSV import carries the Location column and handles
these correctly, and `tools/push-asics-availability.mjs` is the other way in.

**THE CSV PATH AND THE DIRECT WRITE PATH DIFFER, and only one honours
Location.**

| path | Location column | safe for singlets |
|---|---|---|
| Download CSV, import in Shopify admin | honoured | yes |
| "Write all inventory to Shopify" | ignored, Needham only | no, now held back |

`test/scraper-feeds-tool.mjs` pins the whole chain by running BOTH REAL SIDES
against each other: the CSV is built by `UnifiedCSVManager.convertToInventoryCSV`
out of `scrapers/asics/background.js`, the converter that writes the file staff
import, and read by `asics-converter.js`, the file `inventory.html` loads. It
asserts the tool still scans and converts it, that Warehouse survives the trip,
that the SKU and the uncapped 302 survive, that `allFeedSkus` covers the whole
feed so nothing reads as removed, and that the Needham-only filter holds. It
also runs against a real captured file when one is in Downloads: measured
2026-10-29 on a 7,007 row run, 47 products scanned and all 7,007 rows
converted with both locations intact.

**PRINT ON DEMAND RACE MERCH IS NOT DROPSHIP, and it lives at the WAREHOUSE.**
One blank garment is bought from ASICS and every team, charity and event gets
its own Shopify listing of it with their logo: TF3085 (men's Rival II Singlet)
has 41 listings and TF2934 (women's) has 50. The blanks are held at Warehouse,
not Needham, so the ASICS URL list now takes an optional location after the URL:

    https://b2b.asics.com/.../products/ZK1234              -> Needham
    https://b2b.asics.com/.../products/TF3085?colorCode=23  Warehouse

`locationName` was hardcoded in four places with the UI field marked LOCKED. It
is now per LINE, because these come from the same portal in the same scrape and
a per-run setting would mean two runs and a standing chance of pointing one at
the wrong place. Writing 300 singlets into Needham would look exactly like real
dropship stock. A line with no location still reads Needham, so every existing
list is unaffected. `scrapers/asics/test/location-per-link.mjs` pins that.

**THE CONVERTER THAT DECIDES THE LOCATION IS IN `background.js`, NOT
`content.js`.** There are two, and only one writes the file staff import: the
content script sends its records to the background chunk store, and
`UnifiedCSVManager.convertToInventoryCSV` REBUILDS the CSV from those chunks at
download time. That one had `'Needham'` written into the Location column as a
literal, so the per line location was carried the whole way to the export and
then dropped at the last step, with a CSV that looked completely normal. Fixing
`content.js` alone fixed the validation copy and the "download each" file and
nothing that mattered. Both now read `variant.locationName` with a Needham
fallback, and the test executes the BACKGROUND one.

The stamp also has to happen BEFORE any CSV is built. It used to run after
`convertToInventoryCSV` had already been called, so even the content script's
own output said Needham.

The match is on the PATH, not the whole URL: the portal rewrites the address as
it loads, appending `colorCode` and `deliveryDate`, so `window.location.href` is
never the string that was pasted in.

**"CONTINUE SELLING WHEN OUT OF STOCK" MAKES INVENTORY DECORATIVE.** A variant
with `inventoryPolicy: CONTINUE` sells whatever the number says, so tying a
listing's stock to anything achieves nothing while it is set. Measured
2026-10-23, 553 of the 576 variants across the four LA 2027 singlet listings
were CONTINUE and one pool had reached -61. The BASE garment listings were
correctly DENY throughout, which is exactly why only the mirrors went negative.
All 553 are now DENY. `tools/set-inventory-policy.mjs` takes EXPLICIT handles
and never a search, because CONTINUE is legitimate on made-to-order and preorder
listings and flipping one of those would silently stop it selling.

**THE AVAILABILITY RESPONSE IS ONE BLOCK PER DELIVERY WINDOW, and merging
them reports a stocked shoe as zero.** `availability[]` is not a list of chunks
to concatenate, it is a list of future delivery dates, each carrying what ASICS
can ship THEN. Measured 2026-10-23:

| style | block | date | qty |
|---|---|---|---|
| TF3085 Red M | 0 | 2026-10-24 | **302** |
| TF3085 Red M | 1 | 2026-10-26 | 0 |
| TF3085 Red M | 2 | 2026-11-03 | 0 |
| 1011C244 10.5 | 0 | 2026-10-24 | **173** |
| 1011C244 10.5 | 1 | 2026-11-11 | 83 |
| 1011C244 10.5 | 2 to 5 | to 2027-05-28 | 0 |

Block 0 is the At Once journey, in stock and shippable today, which is what a
shopper on the site is buying. `capture-asics-availability.js` takes block 0 and
ignores the rest.

**`recordsFromAvailability` DID NOT, AND IT WAS ZEROING THREE THOUSAND SHOES A
RUN. Fixed 2026-10-26.** It looped every block and pushed a record per block
with no dedupe, and a Shopify inventory CSV applies the LAST row for a variant,
so the zeros won. Measured on the real output of the fast button, the file
`asics-inventory-api-2026-10-14_1205.csv`:

| | |
|---|---|
| rows | 39,131 |
| unique variants | 8,037 |
| variants duplicated | 5,703, up to 15 times each |
| **variants whose LAST row was 0 while an earlier row was not** | **3,066** |

It now takes the EARLIEST window only, selected by `atpDate` rather than by
array position because nothing documents the order. A genuine zero in that
window is still reported as zero, so the fix cannot hide a real out of stock.
`delivery-windows.mjs` pins one row instead of six, the 302 beating the 0,
selection by date against a reversed response, and that every colour and size in
the chosen window still comes through.

**Anyone who imported a fast-scrape CSV before 2026-10-26 should assume it
wrongly zeroed shoes** and re-run before trusting the store's numbers. The LA
singlet path was never affected: it goes through `push-asics-availability.mjs`
from an at-once capture.

**THE FOUR LA LISTINGS WERE CREATED WITHOUT CATEGORY, SEO, VENDOR OR TYPE.**
`tools/fix-la-singlet-listings.mjs` set them 2026-10-26. The category was
"Clothing Tops > T-Shirts" on all four and is now
`aa-1-1-2-3`, Activewear Tops > Tank Tops, because a singlet is a sleeveless
running top and the category is what the Google and Meta feeds read. Unlike
footwear this is NOT a tax change: Massachusetts exempts clothing under $175
either way. SEO title and description were null on all four and are now written
per listing, distinct, so the four do not compete for one phrase. The women's
Charities listing alone read vendor "The Run House" with an EMPTY type against
"ASICS" and "Singlets" on its three siblings, and is now consistent with them.

Checked before writing the vendor: the only vendor keyed collection is
`asics-running-shoes`, and its rule is VENDOR EQUALS "Asics" **AND** taxonomy
node 352, the shoes node. So an ASICS garment cannot fall into a shoes
collection, which the two already-ASICS singlets confirm.

**Three things on those listings are deliberately NOT scripted.** The HANDLE on
the women's Charities listing is still
`2026-los-angeles-marathon-womens-performance-tank` while the title says 2027;
changing it changes the live URL and these links are going to the McCourt team,
so it needs a redirect and a decision, not a script. The WEIGHT is 0.5 lb
against 0.2 lb on the base garments, and shipping is rated off it, so guessing
low undercharges real postage on every order; someone should weigh a printed
singlet in its mailer. And the "Event Logo(s)" option stays a variant option by
owner's decision, with the 8x aggregate consequence recorded above.

**THE LOGO FILE UPLOAD IS HARDCODED IN THE THEME, AND IT IS TWO ALLOWLISTS
THAT MUST AGREE.** It is not an app and not a metafield. The block lives in
`snippets/product-form.liquid` in the LIVE theme, posts to Cloudinary (cloud
`drc8rx5xh`, preset `logo_uploads`) and records the result on the line item as
`properties[_file_url]`, `_file_name`, `_file_size`, `_file_type`,
`_cloudinary_id`, plus `FLOW TRIGGER`, `LOGO STATUS` and two fulfillment notes.
It accepts `.svg,.ai,.eps` only and rejects raster files.

The gate is a handle allowlist, `file_upload_products`, **assigned TWICE in the
same file under the same name**:

| around | gates |
|---|---|
| L29 | the MARKUP, the upload box inside the product form |
| L499 | the SCRIPT, the Cloudinary logic after the form tag closes |

A handle in only the first gives the customer a file input that does nothing. In
only the second, the script runs against markup that is not there. They had
already drifted when found 2026-10-26: 19 entries against 20, one handle listed
twice in the second, and the FIRST entry of the first list is two handles
concatenated with no comma between them

    ...performance-tee-lst353ls2026-los-angeles-marathon-sponsors-partners...

so that entry matches no product and that long sleeve tee has been silently
missing its upload box. Left alone, because enabling a product nobody asked
about is a different decision, but it wants fixing.

**Re-measured 2026-10-30 on the new live theme, and the drift is still exactly
two entries.** The lists are now 23 and 24 (the LA 2027 singlets were added to
both and carried over), 22 handles agree, and the two that do not are both
ACTIVE products that should take a logo and cannot:

| list | handle | effect |
|---|---|---|
| MARKUP only | the concatenated `...-lst353ls` entry above | matches no product, so the Women's Long Sleeve Performance Tee (LST353LS) has no upload box |
| SCRIPT only | `...run-in-adult-unisex-long-sleeve-performance-tee` | the "Run In" Unisex Long Sleeve Tee (PC380LS) runs the Cloudinary script against markup that is not rendered |

The duplicate in the second list is that same "Run In" handle, listed twice.
From the customer's side both faults look identical: a long sleeve tee with
nowhere to put their logo. `tools/enable-file-upload.mjs` writes BOTH lists and
is the right fix, but it is still a decision to turn an upload box on, so this
stays reported rather than done.

**Do not paste raw Liquid tags into this file.** GitHub Pages serves the
frontend from this branch and its default build runs the markdown through
Jekyll, which parses Liquid BEFORE markdown, so backticks do not protect it. A
An endform tag written here as documentation, with its Liquid braces intact,
failed the Pages build with "Liquid syntax error: Unknown tag 'endform'" and the
site stopped deploying.
A `.nojekyll` file at the root now turns Jekyll off entirely, which is right for
a repo of plain HTML and JS with no templates, but describe Liquid in prose
anyway rather than relying on it.

`tools/enable-file-upload.mjs` adds handles to BOTH lists, reads the live theme
by ROLE rather than by id (ids on this shop change and the live theme has been
renamed more than once), refuses to write if anything outside the two
allowlists differs, backs the file up first and takes `--restore <backup>`.

The four LA 2027 singlets were added 2026-10-26 and verified against the live
storefront: all four render the box and the Cloudinary script, while a base
garment, a shoe and last year's charity singlet are unchanged. Checking the
rendered HTML for the string `product-file-upload` is NOT a valid test, because
the CSS block carrying that class name is emitted on every product page
regardless of the gate. Test for the heading "Upload your logo" instead.

**EVERY SINGLET LISTING SHOWS WHAT ASICS CAN SHIP, not what is on a shelf, and
that includes the BASE garments.** Nothing is held and counted: the blank is
bought from ASICS when an order comes in and printed, so the number a shopper
should see is supplier availability. The two are wildly different. Measured
2026-10-26 before the base listings were brought in line:

| | on the shelf | ASICS can ship |
|---|---|---|
| TF3085 Black Small | 7 | 161 |
| TF3085 Black Medium | 4 | 205 |
| TF3085 Black Large | 8 | **0** |
| TF2934 Black Medium | **77** | 8 |

The old numbers were stale counts, wrong in both directions, and Large was
selling a size ASICS cannot supply. `tools/push-asics-availability.mjs` now
covers all TWELVE listings, the four LA 2027 mirrors and the eight base
garments, writing to Warehouse and nowhere else. 50 base variants were corrected
on 2026-10-26. All 52 base variants are DENY, so a zero genuinely stops the sale.

**THE BASE LISTINGS SPELL BOTH OPTIONS DIFFERENTLY FROM THE MIRRORS**, which is
why one tool did not already reach them. The mirrors say "Black" and "3Xlarge";
the base garments say "Black-090" and "3XLarge". Rather than a second pair of
tables that could drift from the first, the match now ignores case and
punctuation and reads the ASICS colour code off the END of the colour name when
one is there, so "Black-090" resolves to ASICS 90 and "White-001" to 01. All 52
base variants map with none left over.

**THE SINGLETS RIDE THE DAILY LINK LIST, and as of 2026-10-29 they actually
do.** This section previously said they already did. They did not: the API path
threw on entry on every run, see the `basketNoFromUrl` note below, and because
these styles have no DOM fallback by design the result was zero rows for both
singlets, silently, every single time. The SKUs were in place to receive the
write and nothing was ever written. First successful capture 2026-10-29, by
`tools/asics-headless-run.mjs`, measured: 96 rows, all Warehouse, TF3085 Red M
at 302, Black M at 205, Black S at 161, and NOT ONE row at 30. Those are the
same figures this file records as the real ones.

They are dropship out of the Warehouse, so they belong in the same routine as
the shoes. Two things had to be true first, and both now are.

**One: a scraped row has to JOIN.** A Shopify inventory CSV import matches on
the SKU, which this repo's own output proves: the scraper generates handles like
`1013a187-250`, no such product exists on the store, and those imports have
worked for months, while the variant SKU `1013A187-250-9` does exist.
`tools/backfill-singlet-skus.mjs` put SKUs on all 52 base variants in exactly
the format `generateSKU` builds, `<style>-<2 digit colour>-<ASICS size>`, so
Black Small on the men's is `TF3085-90-S`. It only ever writes to a variant with
NO SKU and never overwrites one. **If `generateSKU` ever changes, that backfill
must change with it or the join silently breaks.**

**Two: the numbers must not be capped.** ASICS carries these in the hundreds and
the grid prints "30+" over 30, so a page scrape would write 30 against a real
161 or 302. `API_ONLY_STYLES` is `['TF3085', 'TF2934']`, and for those styles
only, `extractSingletInventoryFromApi` takes quantities from the availability
endpoint's at-once window. Footwear is not in the list and still reads the page,
unchanged.

**RELOADING THE EXTENSION IS PART OF SHIPPING A SCRAPER FIX, and skipping it
has already cost a bad write.** On 2026-10-27 a scrape ran against an extension
that had not been reloaded, so it executed the PREVIOUS content.js. Two of the
fixes were therefore absent at once and they compounded:

- the per line Warehouse location never reached the CSV, so all 7,647 rows said
  Needham, singlets included;
- `API_ONLY_STYLES` did not exist, so the singlets were read off the capped
  grid, and Black XS, S, M and 3XL all came out as 30 against real figures of
  67, 161, 205 and 68.

And this time the rows LANDED, because `backfill-singlet-skus.mjs` had just
given those variants SKUs. 45 Needham inventory levels were created on the base
singlet listings carrying capped numbers, which is precisely the failure this
file warns about: a few hundred singlets at Needham read as real dropship
footwear stock. Warehouse was untouched and stayed correct.

`tools/clear-singlet-needham.mjs` is the repair. It zeroes then DEACTIVATES the
Needham level so the location is gone rather than merely empty, and it never
reads or writes Warehouse.

The lesson is ordering, not the fixes themselves: **adding SKUs to a listing
turns a harmless no-op scrape into a live write.** Before the SKUs existed, a
capped Needham singlet row matched nothing. After, it matched everything. Any
future backfill that creates a join key should land AFTER the code that feeds
it is confirmed running, not before.

**`basketNoFromUrl` WAS CALLED AND NEVER DEFINED, so the singlet path threw on
entry for three days.** `extractSingletInventoryFromApi` opens with
`this.basketNoFromUrl()`. That method belonged to the API-under-the-link-scraper
work REVERTED on 2026-10-26, and the singlet path was added AFTER the revert, so
the call site outlived the method. Every TF3085 and TF2934 page died with

    TypeError: this.basketNoFromUrl is not a function

before making a single request. It is the same shape as the
`locationForScrapedUrl` outage: a method that is not on the class that calls
it. And it was INVISIBLE, because the no-DOM-fallback rule below is working as
intended, so the honest answer to a thrown API call is zero rows. A silent zero
is what a correct safety rule looks like when the thing behind it is broken.

The basket number comes from the URL PATH, not from `apiBasketNo()`. There is
such a method on the class, and using it here would be wrong: the link list
pins a specific order per style while "current basket" is whatever the staff
member last opened, and a mismatch answers 403 rather than failing loudly.

**`test/method-wiring.mjs` NOW PINS THAT WHOLE CLASS OF BUG, REPO WIDE.** It
asserts every `this.x()` call resolves to something defined on the class or
module object that makes it, across all 63 JS files and 58 classes and module
objects. Scoping it to ASICS was the first attempt and was the same mistake as
writing the guardrail for one brand: nothing about this bug is ASICS specific.
A behaviour test cannot catch it, because the method is usually fine and it is
the WIRING that is wrong.

Three injected bugs confirm it fails: each historical bug put back, plus a
one-character typo in `scrapers/puma/content.js` to prove the repo wide scan
does the work rather than the two named assertions. A structural test that
cannot fail is exactly how `location-per-link.mjs` stayed green through a four
day outage.

**It needs a small JS lexer, and three cheaper approaches each gave WRONG
answers.** Worth knowing before simplifying it:

- **Indentation.** `scrapers/puma/content.js` and
  `scrapers/newbalance/content.js` define methods FLUSH LEFT inside a class,
  so an indentation rule reads every one of them as absent.
- **A column zero closing brace as the end of a class.** Same files: a flush
  left method's own closing brace is in column zero, so the body truncates
  mid class and 30 methods read as missing.
- **Naive string removal, then brace matching.** It desynced on this repo:
  `catalog-client.js` came out with three unbalanced braces, so
  `CatalogClient`'s body ran to the end of the file. The causes were regex
  literals containing quotes, and NESTED template literals, since a
  substitution can hold a function body with braces of its own.

Two traps inside the lexer itself, both of which produced false findings
first: a parameter list can contain parentheses
(`generateUniqueHandle(product, usedHandles = new Set())`), so the definition
match must run to the last `)` on the line; and `this.x()` inside an inline
event handler is not a call on the object, because
`scrapers/on/content.js` builds markup carrying
`onclick="this.closest(...)"` where `this` is the button.

**The test checks its own instrument first.** After stripping, every file must
have equal braces and parens, and it says so as its first assertion. If a
future file breaks the lexer, the test reports that rather than quietly
inventing unresolved calls.

**THERE IS NO DOM FALLBACK FOR AN API ONLY STYLE, and that is the point.**
Before the SKUs existed a scraped singlet row matched nothing, so a capped
number was harmless. Now it lands. A quiet fall back to the grid would overwrite
a real 161 with a 30, so a failed API call writes NO rows and says why. Reading
nothing is recoverable; writing 30s over real stock is not.

So the daily routine is unchanged: put the singlet URLs in the link list with
`Warehouse` after them, scrape, import. `push-asics-availability.mjs` remains
the tool for the four LA 2027 MIRROR listings, which have no SKUs and are not
in the link list.

**What the old objection was, for the record:** Treating them as dropship out of Warehouse is
exactly correct, and the ASICS URL list even supports a per line Warehouse
location. Two things stop the scraper doing it:

- **The join.** The scraper's CSV is keyed on the handle, option values and SKU
  it GENERATES (`tf3085-90`, size `S`, colour `BLACK`, SKU `TF3085-90-S`). The
  base listings have handle `asics-mens-rival-ii-singlet-black-tf3085`, sizes
  `XSmall` to `3XLarge`, colours `Black-090`, and **0 SKUs on all 52 variants**.
  Verified 2026-10-26: a scraped TF3085 CSV matched nothing at all, which is the
  only reason it has never done damage.
- **The 30 cap.** The scraper reads the rendered grid, which prints "30+" for
  anything over 30. Black Small would import as 30 against a real 161. For a
  garment sold to a whole marathon field that is not a rounding error.

So singlets stay on `push-asics-availability.mjs`, which has the real uncapped
figures and needs no SKUs because it joins on the option values. Leaving the
TF3085 and TF2934 lines in the link list is harmless today, since they match
nothing, but it is a loaded gun: add SKUs to those listings to "make the scrape
work" and it would start writing 30s over the real numbers.

The ASICS scraper's CSV cannot reach those listings, which is why this is a
separate tool: the CSV is keyed on the handle and option values the SCRAPER
generates, and the LA listings match none of them. Different handles, the colour
spelled "Black" where the base garment says "Black-090", and a third option the
scraper leaves blank. This tool is the ONLY thing that can
reach any of them, base listings included.

**AND THE SCRAPER'S CSV CANNOT UPDATE THE BASE LISTINGS EITHER.** This was
written here the other way round and it was wrong. Checked against
`asics-mens-rival-ii-singlet-black-tf3085` on 2026-10-23, every join key the
Shopify inventory import could use is a miss:

| | the scraper emits | the listing has |
|---|---|---|
| Handle | `tf3085-90` | `asics-mens-rival-ii-singlet-black-tf3085` |
| Option1 Size | `XS`, `S`, `M` | `XSmall`, `Small`, `Medium` |
| Option2 Color | `BLACK` | `Black-090` |
| SKU | `TF3085-90-M` | none, 0 of 7 variants carry one |

`generateHandle` builds `<styleId>-<colorCode>` and `generateSKU` builds
`<styleId>-<colorCode>-<size>`, which is the vocabulary the FOOTWEAR listings
were created in. Nothing in the singlet range was. So the per line Warehouse
location is still right and still necessary, but it only decides which location
a row names; it cannot make a row match a product that shares no key with it.
Reconciling those three vocabularies is exactly what
`push-asics-availability.mjs` exists to do, and it currently covers the four LA
2027 listings only.

Three vocabularies have to be reconciled and that is most of the work: ASICS
says S/M/L/XL/2XL, Shopify says Small/Medium/Large/Xlarge/2Xlarge; ASICS uses
numeric colour codes, Shopify uses names; and ASICS carries sizes these listings
do not sell (4XS through XS on the men's), which are simply not written.

**ONE GARMENT IS EIGHT VARIANTS.** The Charities listings carry a third option,
"Event Logo(s)", with 7 values that change neither the garment nor the price
(verified: price never varies by logo), so one size and colour is 7 variants
there plus 1 in Run Clubs, and all 8 get the same ASICS figure. That is 8x the
real availability in aggregate. It is survivable only because ASICS stock is
deep and because DENY now stops each variant at its own number. Moving the logo
to a line-item property would collapse it to one pool; the owner has kept it as
a variant option for now, deliberately.

**ASICS COLOUR CODES ARE ALREADY IN THE SHOPIFY COLOUR NAMES.** Read off the
B2B page 2026-10-23: `90` BLACK, `50` NAVY, `43` ROYAL, `01` WHITE, `23` RED,
`94` STEEL GREY. The base listings spell them `Black-090`, `Navy-050`,
`Royal-043`, `White-001`, which is the join. Red and Steel Grey have no base
listing on Shopify even though ASICS stocks both.

**SHOPIFY CANNOT SHARE AN INVENTORY POOL.** An inventory item belongs to exactly
one variant, verified 2026-10-23: a base and its mirror carry different
inventoryItem ids, so the matching numbers are a human copying by hand. Nothing
decrements the base when a mirror sells. Measured over TF3085 and TF2934: the
bases hold 352 units and the mirrors offer 1,037, and 54 pools are already
NEGATIVE, one listing at -61. The Charities listings multiply this further with
a third option, Event Logo(s) with 7 values, so ONE physical garment maps to 8
Shopify variants. `tools/audit-pod-pools.mjs` measures all of it, read only.

**A SHOPIFY MENU IS NOT IN THE THEME, and it is GLOBAL.** It lives in admin
under Content > Menus (`main-menu` is `gid://shopify/Menu/199495745791`).
Editing it changes every theme that points at it, live included, with no
preview. What makes a safe preview possible is that `sections/header.liquid`
reads `section.settings.menu`, so WHICH menu a theme uses is a per-theme
setting: write a NEW menu and point a duplicate theme's header at it.
`tools/build-nav-menu.mjs` writes `main-menu-v2` and never touches `main-menu`.

**THE HEADER RENDERS EXACTLY THREE LEVELS.** `header.liquid` loops `link`,
`child`, `grandchild` and stops, and Shopify's own menu editor caps at three
too. The old nav spent one of those levels on a single "Shop" item, so
everything was crammed into `Shop > Men > Apparel` with nowhere left to
subdivide: Apparel was ONE link instead of ten, and footwear had no
subnavigation at all despite the collections existing. Promoting the sections to
the top level is what gives that level back.

**ONLY THREE THINGS ON THIS STORE ARE GENDERED**, checked against every
collection's rule 2026-10-21: all-shoes by product type, the width collections,
and apparel. Trail, Race Day, Carbon Plate, Stability, Max Cushion, Cross
Country, Pickleball and every accessory have no gender in their rule and no
gendered variant exists, so listing them under both Men's and Women's was
duplicating one link under two headings. That is how Cross Country appeared in
the old nav FOUR times, and Pickleball and Stanley twice each.

Trail is the one exception worth splitting, at 255 men's and 252 women's. It
could not be done with a rule: the Trail collection matches ANY of seven tags
and a smart collection is all-AND or all-OR, never mixed, so
"(any of those seven) AND (this gender)" is inexpressible.
`tools/split-trail-by-gender.mjs` writes a flat `trail:mens` / `trail:womens`
tag instead, giving the 10 unisex shoes BOTH so they appear under each heading.

**Every menu link is a RESOURCE reference, never an absolute URL.** The old menu
had three hardcoded `https://therunhouse.com/...` links (Women's Apparel,
Merrell, Watches). Those break on a preview theme and on any other domain.
`build-nav-menu.mjs` resolves every handle to an id up front and REFUSES to
write if one is missing, so a typo cannot become a dead link.

**Sale is `sale`, not `discount-collection`.** The latter is a 23,002 product
utility set covering the whole catalogue.

**COLLECTIVE IS A DROPSHIP MARKETPLACE, and it is not shaped like a supplier
feed.** 2,728 products from 40+ vendors, brought in mostly 2026-08 and 2026-10.
It arrives with no `custom.*` metafields at all (1 of 2,728), 1,161 products
with no product type, and types like "Premiums Sport", "Big Kahuna",
"Companions" and "Block Square" where there is one.

**`Clothing` and `Clothing Accessories` are DIFFERENT BRANCHES, and the obvious
regex conflates them.** `/^Apparel & Accessories > Clothing/` also matches
"Clothing Accessories", which on the first pass counted 506 sunglasses and
watches as garments and had me about to "fix" categories that were already
right. The test must be `Clothing > ` WITH the separator. Measured 2026-10-21
over 2,140 active Collective products: 871 real clothing, 502 clothing
accessories (500 of them sunglasses), 767 neither.

**GENDER COMES FROM THE VENDOR, not the title.** A marketplace has 40 house
styles and most titles carry no gender word: "The Glee Halter Tank Top",
"Ombré Pink Purple - (Standard & Extra Wide)", "Uluwatu Seapine". Reading
gender off titles found a signal on 75 of 558. Reading it off the vendor
resolved 495, because these vendors each sell one thing. `VENDOR_VERDICT` in
`tools/tag-collective-apparel.mjs` holds the table, a per-product title gender
OVERRIDES it so Swift Running's "Men's Running Tank Top" is still right, and a
garment with neither is reported rather than guessed. Three were left for a
human. A SOCK is classified by its garment word alone, no verdict needed, and
socks take NO gender tag because the apparel collections are gender gated and
there is no Unisex Apparel collection: what makes them reachable is the `socks`
tag the live Socks collection keys on.

**One product per colour is only SOMETIMES groupable.** 695 Collective products
already carry Color as a real multi-value option and need nothing. Of the
clothing that does not, 401 are candidates and only 27 groups over 84 products
survive the guards. The colour NAME comes from a single-value `Color` option
first and the title second, because Comrad lists six products all titled
"Knee-High Compression Socks - Solid" with no colour in the title at all.
Crazy Compression's 127 products are deliberately NOT grouped: their titles ARE
the colour ("Tie Dye Rainbow", "Sequin") so the model reduces to nothing, and
one group of 127 would hide 121 products behind a swatch row that caps at 6.

Result 2026-10-21: the 16 apparel collections went from 396 to 1,165 active
products, plus 395 in Socks.

**COLLECTION-GRID GROUPING IS A DIFFERENT SYSTEM FROM THE PDP SWATCHES, and it
DOES need a theme edit.** Two things are easy to confuse:

| | File | Reads | Written by |
|---|---|---|---|
| PDP swatches | `snippets/colorway-swatches.liquid` | `custom.style_siblings` etc. | `tools/wire-apparel-swatches.mjs` |
| Collection cards | `snippets/shoe-collection-grid.liquid` | the `cw-group:<key>` TAG | `tools/tag-apparel-groups.mjs` |

The grid collapses products sharing a `cw-group:` tag into ONE card with a
swatch row under the price, but **only on the collection handles listed in
`grouped_handles`**, a single comma-separated Liquid string at the top of that
snippet. Liquid owns the list because two consumers need it, the JS grid and the
server-rendered seed. The 16 apparel handles were added there 2026-10-20, taking
it from 32 to 48. **That edit is in the LIVE THEME, which is not in this
repo**, so it will not come back from git: re-apply it if the theme is ever
replaced or rolled back.

**THE LIVE THEME HAS SINCE BEEN REPLACED, AND THE EDIT SURVIVED.** Checked
2026-10-30: the theme with role `main` is now `167853359359`, named "Copy of
live theme", not the `167063912703` this file used to name. Because the new one
is a COPY, `grouped_handles` came with it and has grown to 58 handles, all 16
apparel ones present. So this was a non-event, and the reason it was a non-event
is that every tool here resolves the live theme BY ROLE rather than by id. Do
not write a theme id into a script, and do not trust one written in prose here:
read the role. `tools/read-theme-asset.mjs` prints any live theme asset,
read only, and is the cheap way to confirm a hand edit is still there.

**THE PDP SWATCHES AND THE MEN'S / WOMEN'S SWITCHER ARE ALREADY BUILT AND
WIRED. What is left is COVERAGE, not theme work.** Read off the live theme
2026-10-30, so nobody rebuilds either one. `colorway-swatches.liquid` has two
render modes and `product-template.liquid` calls both:

| render | where | the snippet's own gate |
|---|---|---|
| `part: 'gender'` | product-template.liquid L1412, above the title | `custom.gender_sibling` non-empty AND `custom.gender` non-blank |
| `part: 'main'` | product-template.liquid L1588, in the variant area | `custom.style_siblings` > 1 OR `custom.model_widths` > 1 |

So a product shows the tabs or the swatches exactly when its metafields say so,
and nothing in Liquid needs touching. Measured against those gates over the
4,402 ACTIVE shoe products:

| | |
|---|---|
| gender tabs render | 4,029 (91.5%) |
| `custom.gender` present | 4,348 (98.8%) |
| `custom.gender_sibling` non-empty | 4,040 (91.8%) |
| swatch block renders | 4,198 (95.4%) |
| `custom.style_siblings` > 1 | 4,104 (93.2%) |
| `custom.model_widths` > 1 | 2,829 (64.3%) |
| carries a `cw-group:` tag, the collection CARD | 4,324 (98.2%) |

Two readings that look like gaps and are not. `model_widths` at 64% is correct,
because it is only > 1 for a model genuinely sold in more than one width, and
the gate is an OR so those products still get their colour swatches. And
`gender` beats `gender_sibling` by 308 products, which is the honest answer for
a shoe carried in one gender only: there is no sibling to link to.

The remaining work is therefore the metafield writers, not Liquid.
`CatalogTags.processSwatchQueue` already fills these for footwear once a queued
handle goes ACTIVE, which is why coverage is this high without anyone running a
tool.

The apparel key's second half is the GENDER, not a width class, and the
vocabularies are disjoint so they can never collide:

    footwear   cw-group:<model>--standard | --wide | --xwide | --narrow
    apparel    cw-group:<model>--womens   | --mens | --unisex

This is NOT a drift of the ported tag rule. `parsers.js` and `group.js` compute
FOOTWEAR keys, nothing here touches them, and they never see apparel because
`classify()` keeps garments out of the footwear catalog. The grid does not parse
the key, it only groups products whose key strings are equal, so an apparel key
cannot change a footwear tag or a footwear grouping, and `npm run parity` is
unaffected.

**THE GROUPING IS ON ONLY, and the reason is worth keeping.** The key comes from
the title cut at the last `" - "`, which is right only where the title is
machine generated as `<model> - <colour>`. The first dry run over all 42
tagged-apparel vendors showed what that costs elsewhere: other brands use `" - "`
as a BRAND separator, so "90 Degree by Reflex - Powerlux High Rise Leggings"
gave a model of "90 Degree by Reflex" and **18 unrelated products, leggings, a
fleece hoodie, a zip jacket and men's pants, collapsed into one card**. Mono B
(11), Relay Active (7) and Alyth Active (7) did the same. A wrong group is far
worse than no group: ungrouped just shows one card per product, a wrong group
HIDES products behind a swatch row they have nothing to do with. Three guards
now stand in the way, and all three must pass: the derived model must not equal
the vendor name, every member must be the same garment type, and every member
must be a distinct colour. Groups of one are never tagged, since they already
render as a normal card and a later run picks up the pair.

**Apparel swatches need NO theme change.** `snippets/colorway-swatches.liquid` in
the live theme is pure display and entirely metafield driven: the tiles render on
`custom.style_siblings.size > 1`, the WIDTH pills on
`custom.model_widths.size > 1`, the gender tabs on `custom.gender_sibling`. So a
garment gets the same swatch grid as a shoe by writing `style_siblings` grouped
on model + GENDER, since a garment has no width class, and gets no width pills
simply by leaving `model_widths` and `width_class` unset.
`tools/wire-apparel-swatches.mjs` does it, ACTIVE only, because a swatch tile is
a link and a DRAFT product's URL 404s. Measured on the drop: 78 swatch rows with
more than one colourway, 30 garments carried in both genders.

**A GARMENT MUST NEVER WEAR FOOTWEAR'S SHAPE.** One ON feed file carries both
groups through one dropzone, split by the article code's first digit (1 apparel,
2 accessories, 3 footwear), and `worker/src/products.js` decides the shipping
weight AND the taxonomy category from one test, does the product type end in
"shoes". So a garment typed "Women's Shoes" is not a cosmetic slip: on
2026-10-20 six 3" Core Shorts were created with the Athletic Shoes leaf and a
2 lb weight, which is Massachusetts footwear exemption territory, so they were
set up to sell tax exempt. They were deleted and recreated.

Four places now fork on the group, and all four have to agree about what a shoe
is, because they all use the same `/shoes$/i` test:
- `OnConverter.apparelTypeFor` picks the product TYPE from a garment vocabulary.
  That vocabulary is **not free**: it must be the one `classify()` admits to the
  apparel catalog (`APPAREL_TYPE_RE`), or the tool creates a product it cannot
  read back, calls it new again next week, and makes a duplicate.
- `APPAREL_CATEGORIES` in `worker/src/products.js` maps that type to a real
  taxonomy leaf, verified against the live taxonomy 2026-10-20. Clothing is
  exempt under $175 in MA too, so no category is a defect and a wrong one is
  worse.
- `OnConverter.sortApparelVariants` imposes a size ladder, apparel only. ON
  writes apparel sizes alphabetically, so a straight read gave Shopify
  "L, M, S, XL, XS, XXL" and the product page opened on Large. Footwear is left
  alone: its numeric sizes arrive from the portal's size header already in order.
- `buildCreateSpecs` writes `custom.width_class` only for footwear.
  `_normWidth('')` returns "standard", which is right for a shoe whose feed is
  silent about width and wrong on a sports bra.

`test/on-apparel-type.mjs` and `worker/test/apparel-category.mjs` pin all of it,
including the drift between the two type tables.

**SPIKES ARE DROPSHIP FOOTWEAR AND THEIR OWN SECTION (owner, 2026-11-17).**
Every supplier feed carries track and XC spikes and the store types its 117
"Spikes", which the tool could not see: the Worker catalog took only types
ending in "shoes", so a Needham spike was never ticked, written or zeroed. Now
"Spikes" is footwear in `classify()` (catalog.js), in the create route's shoe
test (Athletic Shoes category + 2 lb, the MA footwear tax treatment), in
sales.js, and in `CatalogClient.DROPSHIP_TYPE_RE`. `CatalogClient.spikeInfo`
is the ONE name rule: the picker moves a spike to a Spikes tab and Stage 4
creates it as type Spikes with the store's own tags (spikes, track and field,
plus XC / Mid-Distance / Distance / Sprint / Jumping Spikes or Throwing
Shoes). Speedgoat GTX Spike and Merrell's Sprint Anthem are shoes. Measured
before deploy against every feed: 5 old Needham spikes (14 units) are zeroed,
store stock is never touched. `test/spikes.mjs` pins it. Most existing spikes
have no SKU, so they cannot update until recreated or backfilled.

**Create is create-only and draft-only.** `worker/src/products.js` skips any
handle that already exists, so `productSet` can never overwrite a live product,
and everything is created as `DRAFT`. That pair is what makes the temporary
bearer-write exception tolerable. Do not relax either.

**Bulk tagging is add-only.** `catalog-tags.js` only ever adds the correct tag.
The one place tag removal is intended is `product-library.js`, where a human is
editing one product's tags directly. That matters more since the post-create
queue runs `computePlan` unattended: it can only ever add, so an unexpected
result is a missing tag, never a lost one.

**Create-time tagging is inherit-only, and the queue is the safety net.**
`product-enrichment.js` copies tags from a live width-specific sibling and sets
nothing when there is none. The cw-group tag carries the width class, so a new
WIDTH of a carried model has no carrier either: on the 2026-09-08 NB drop, 77 of
88 launched untagged. `CatalogTags.processSwatchQueue` now applies the cw-group,
width and gender tags as well as the swatch metafields, once a queued handle
goes ACTIVE, using the tag the WORKER computed. Kill switch:
`localStorage.rhAutoSwatch = '0'`.

**Ported files must not drift.** `worker/src/parsers.js` and
`worker/src/group.js` are byte-for-byte copies of the Color Swatch app's files
(only the export line differs), and `tag-groups.js` is a pure subset. The tag the
tool writes must equal the tag the storefront groups on. If the tag rule needs to
change, change it in Color Swatch and re-copy, then run `npm run parity`.

## Team store requests

The Build Your Team Store page (theme snippet, `theme/team-store-builder/`)
saves each request to the Worker, `POST /team-requests/submit`, and falls back
to the contact form email only if that save fails. Staff work them in
`team-requests.html`. The rules worth knowing before changing any of it:

- **Intake is the one Worker route with no token**, because customers send it.
  It can only append a request: storefront Origin only, 256 KB, a honeypot, 8 an
  hour per IP. Every other request route needs the WRITE SECRET, reads included,
  because these hold customer names and emails.
- **The customer's original is never edited.** Staff edit `rec.work`; `rec.req`
  is the record of what was asked for.
- **Staff can start a request themselves (2026-11-23)**: "Start a store" in
  the header, or "Add products" on a Team stores row. `POST
  /team-requests/create` (`teamreq-create.js`) makes the same record with
  `source: 'staff'`, then it is an ordinary request. A NEW store whose name
  is already a collection handle is refused (409, pointing at it), the page
  also offers stores sharing the name's distinctive words, and an EXISTING
  store is read first (no TAG rule, refused) with its carried styles
  recorded. Staff set the proof contact on `work.contact` (`contactOf`).
- **Names on a garment (2026-11-23)**: `item.names = { on, price, where }`.
  Build gives the product EXACTLY the live Canton parkas' shape, which the
  `personalized` template keys on: option "Personalization", values "No
  Name" / "Add Name (+$15)" (the template tests `indexOf('Add ') === 0`),
  `templateSuffix: 'personalized'`, label in `custom.personalization_label`.
  Each buyer types their own name at checkout. Variants double.
- **PC55 added to the builder catalog (2026-11-23), STAFF SIDE ONLY.** New
  file `trh-builder-catalog-3668f17189.json` (162 styles), read by
  `team-request-utils.js` (staff page and proof). The customer builder's
  snippet still loads `...be7a99fd83.json` (161). 32 of PC55's 50 colours: the
  other 18 (Navy, White, Red, Charcoal, Athletic Heather...) have no flat
  photo at SanMar. Photos trimmed to the garment and scaled to 420px like the
  rest, uploaded with `tools/shopify-files.mjs`; logo boxes copied from PC450
  (checked by drawing them on PC55); $25 like the other Port & Co tees.
  Python on this Mac cannot verify SSL, so fetch with curl, not urllib.
  Later the same day DT6102 ($45), DT665 ($45) and ST450LS ($30), prices from
  a store sheet: `trh-builder-catalog-0d9c4b534f.json`, 165 styles, is now the
  staff file. Logo spots come from the closest style, CHECKED BY DRAWING THEM
  on the new photos (ST870's spots missed District's framing; DT6100's fit).
  The staff "Add a product" search ignores punctuation and symbols.
  2026-11-24: PC55's 16 best-stocked missing colours (Navy, Athletic
  Heather, White, Red, Charcoal, Ash...) were added with PC54's flat photos,
  the same Port & Company core tee cut (shapes within 4.3%, PC55's own logo
  spots checked on them); SanMar has no PC55 flat in those colours. Safety
  Green and Safety Orange stay out: PC54 has no such colour and its Neon
  shades would show the wrong one. `trh-builder-catalog-ed71939f2e.json`.
  **EVERY COLOUR, OWNER RULE (2026-11-24):** a style goes in with every
  colour SanMar sells. A colour with no flat borrows the same garment's flat
  in another cut (PC55/PC54/PC55Y), under the style's own name and stock,
  shape checked; never a different shade. PC55 has all 50, PC55Y 26 of 27
  (Pale Pink: no photo anywhere). `trh-builder-catalog-e283e915af.json`.
  2026-11-24: the ASICS Rival II Singlet, men's TF3085 and women's TF2934,
  $35, Black / Navy / Royal / White, from the store's own base listing
  photos: `trh-builder-catalog-38bdc7eb3d.json`, 167 styles. Front logos only
  (no back photos). The borrowed Sport-Tek tank spots sat over ASICS's own
  mark, so the singlets carry spots of their own. No stock check (ASICS is
  not a distributor the page can ask).
  2026-12-02: 17 ASICS team garments, 31 colours (Silver and Metarun Legend
  jackets, fleece hoodie and crew, Nagino sweat top, Metarun and Road singlets,
  tank, crop, SS tops, Seamless LS), STAFF SIDE ONLY, at ASICS SRP (the main
  colour's where a style's colours differ): `trh-builder-catalog-781b3acd80.json`,
  185 styles. ASICS publishes NO flat apparel photos (every name tried is on a
  model), so these are ON-MODEL shots, owner's call, trimmed and 420 px tall.
  ASICS's own mark sits on the wearer's left chest, so the left chest spot is
  the wearer's RIGHT and the centre spot sits below the mark; full zips are left
  chest only, like every jacket here. Two codes on the owner's list were wrong
  and were corrected against ASICS: W Silver Jacket Morganite is 702, W Road SS
  Top Cobalt Burst is 400.
- **A proof is OPTIONAL (owner, 2026-11-23, same day it was required)**:
  Build no longer waits on the proof or the customer's approval. Both are
  still recorded and shown (`approvedForBuild` in teamreq.js reports it on
  the plan), and staff can note how a customer approved. The checklist
  requires products, logo, logo codes and stock only. What keeps a build
  safe is draft-only, create-only and an unpublished collection.
- **Every created product is on every sales channel (owner, 2026-11-24).**
  Stage 4 always did this; team store Build now does too, as each draft is
  made (a draft stays invisible until Active), and Go live uses every channel
  with "Leave out the Facebook and Google feeds" as the opt-out. A product
  added to a store after it went live used to be on NO channel (PC78H,
  Blessed Sacrement Basketball). The collection waits for Go live.
- **Products this page BUILT can be changed afterwards (owner, 2026-11-24).**
  Build tab, "Change built products": Check changes (dry run, per product:
  colours and sizes added or removed, prices, names) then Update in Shopify
  (`POST /team-requests/update-products`, `teamreq-update.js`). Only products
  in `rec.build.products`, matched by handle or a unique style; never one made
  by hand or another tool. Keeps URL, title, status (live stays live), tags,
  channels and every surviving variant's ID; a colour or size taken off is
  DELETED (owner's choice over hiding); photos are fresh mockups. Live
  removals ask to confirm. Build itself stays create-only.
- **Build is create-only, draft-only, and fails CLOSED.** If the handle check
  errors, nothing is built (Stage 4 fails open; a team store is dozens of
  products). The collection is a smart one, TAG equals the team tag, unpublished.
- **A colour the style does not carry blocks the build.** `colorIdx` falls back to
  the first colour, so without that check a missing colour is built as black
  under the requested name.
- **Mockups come from the 420 px catalog photos**, so they are placeholders for
  review, not storefront images.
- **Where a logo sits is decided in three layers, most specific first**: the
  store's own box (Move logo), then a STYLE change made on the Placements tab
  (KV `treqplace`, only the zones staff changed: fc lc pb bk bn sl), then the
  catalog's own box. `TeamReqUtils.boxFor` and `loc2` take the style changes
  as an argument so the staff page and `proof.html` resolve them identically;
  the proof GET sends only the request's own styles. The CUSTOMER builder
  (the theme snippet) reads them too, from the public, boxes-only
  `GET /team-requests/placements/public`, and lays them over the catalog
  before it boots. It waits two seconds at most and keeps the catalog's
  boxes on any failure, so the builder can never be stopped by this. The
  old page body builder does NOT read them; only the theme snippet does.
- **The catalog's boxes ARE Dan's placements. Do not import anything to get
  them.** `fcb`, `lcb`, `pb` and `loc` in the builder catalog are identical,
  number for number, to `builder_data.json` in his team-store-builder repo,
  which is what his `render_mockups.py` draws from. They are fractions of the
  TRIMMED garment photo, and our catalog photos are already trimmed (148 of
  151 sampled carry under 0.5% white margin), so they land where his do.
  The `data/placements.json` export that ships with his Logo Placement Tool
  is NOT that data: it is an older dataset recorded against full size
  supplier photos (1200 x 1800, 840 x 1000), several garments carry one
  identical untouched default (0.32, 0.24, 0.36, 0.3) and ST350's back box is
  a 12% wide sliver. It was seeded over the catalog on 2026-11-05, pulled
  every mockup off his numbers, and was removed the same day.
- **SanMar stock and sharp photos come from SanMar's PromoStandards web
  services** (`worker/src/sanmar.js`, `GET /team-requests/supplier`), with
  the login in the Worker secrets `SANMAR_USER` / `SANMAR_PASSWORD`.
  Inventory is version 2.0.0; Media Content must be **1.1.0**, because 1.0.0
  is refused as "Not Supported". Cached 30 minutes per style, and a failure
  is never cached. **Charles River** (16 styles) speaks the same two
  services through Essent (addresses from the public PromoStandards
  directory, company code `Charles`), so `SUPPLIERS` in `sanmar.js` holds
  both and one parser serves them. It needs its own `CRA_USER` /
  `CRA_PASSWORD`; until they are set its styles say "not checked". Its site
  says PromoStandards access is arranged through the sales rep, and its web
  pages show stock only when logged in, so do not scrape them.
  - **The customer builder greys out a colour that is OUT** (and marks a
    low one), from `GET /team-requests/stock/public`. It cannot ask the
    suppliers live: every product card shows its colours on load, and 161
    styles live takes about two minutes. So the Worker's 15 minute tick
    refreshes the 20 stalest styles into ONE snapshot, `supplier:avail`
    (full pass about two hours, one KV write per sweep, a failed style keeps
    its previous entry), and the builder reads that, 7 KB. Tapping an out
    colour says so and adds nothing; `bestIn`, which bundles and team colour
    suggestions use, skips out colours. A colour already picked can still be
    removed. Measured 2026-11-06 over every catalog style: 144 of 145 swept,
    301 colour keys out and 21 low.
  - **The colour join is the careful part.** SanMar abbreviates ("Ath
    Maroon", "HtKllyGrn") where the catalog spells out, so names alone match
    about 62%. The photo FILENAMES spell it out
    (`PC380_athleticmaroon_flat_front.jpg`), so their second segment is a
    second key, but only when it names ONE colour: "black" also appears in
    Black/Gold's files, and borrowing a neighbour's stock is worse than none.
    One garment listed twice (same front photo, each listing holding part of
    the size run) is MERGED. Measured 2026-11-06 over all 145 SanMar styles:
    2,071 of 2,107 colours joined, 98.3%; the rest say "no SanMar data",
    never "out".
  - **The gate.** A colour OUT in a core size (S to XL, or every size when
    there are none) or under 24 blocks the build until it is removed or
    "Build with low-stock colours" is ticked (saved as `work.lowStockOk`). No
    data never blocks, so a SanMar outage cannot stop every store. On the day
    it was written, 124 catalog colours were out in a core size.
  - **Mockups use SanMar's flat, about three times sharper, ONLY when it is
    the same shot** as the 420 px catalog photo the placement boxes were
    measured on: both are trimmed and their shapes must agree within 1.5%.
    Measured on 22 colours over 13 styles they agree within 0.1% and the
    outlines overlap 99.1 to 100%, because the catalog photos ARE shrunken
    copies of these. Form shots (`_form_front`, SanMar's women's styles)
    count; model and prop shots never do. SanMar's CDN sends no CORS header,
    so `/team-requests/photo` passes its `imglib/mresjpg` library through
    and nothing else.
  - **`.dev.vars` CANNOT HOLD A PASSWORD WITH A `$` IN IT.** Wrangler reads it
    like a shell env file and expands `$word` as a variable EVEN INSIDE
    SINGLE QUOTES, with no escape that survives, so the local Worker got a
    6 character password and SanMar answered "Authentication Credentials
    failed" while the same file, read literally, worked. Production is
    unaffected: `wrangler secret put` stores exactly what is typed. Locally,
    test `sanmar.js` from node with the value read literally.
- **The Team stores tab lists every store and says why one is hidden**
  (`worker/src/teamreq-stores.js`, `GET /team-requests/stores`, cached, a
  refresh is about 6 seconds). No single source is complete: the site's
  Team Stores page listed 378 on 2026-11-06 (read off its `ts-card` links,
  never its menu links, which are brands), the builder catalog 476. All 98
  not listed had the `custom.team_store` directory toggle off, and the
  biggest of those by sales are race merch (the LA Marathon gear store,
  $75k), which may be deliberate. The tab shows the fact, it does not judge.
- **The page is meant to be picked up cold.** Each request shows one "Next:"
  line worked out from its state, the list refreshes itself every minute, and
  rarely used settings (collection tag, build without codes, the approval link)
  are folded away rather than removed. Keep new options behind "More options"
  unless most stores need them. The home screen is the list on its own, full
  width, with Open grouped by who claimed each request (unclaimed first).
  "Claim" sets Handled by to the name in "You are" and moves New to In
  progress, through the same base/409 check as Save. Names are per browser
  because the page has no logins.
- **The customer proof link is an ALLOWLIST.** `proof.html?id=&t=` reads
  `proofView()` in `teamreq-proof.js`, built field by field, so a field added to
  the record later cannot leak by default. Never emails, notes, costs or the
  original. The token is 192 random bits; "Make a new link" replaces it.
- **Costs never go in the builder catalog.** That file is public on the CDN.
  Staff type a cost per item and the Worker remembers it per style under
  `treqcosts`, behind the write secret.
- **An approval goes stale when anything the customer SAW changes** (products,
  colours, sizes, price, placement, logo), never on a note or a cost edit.
- **A SECOND SYSTEM BUILDS TEAM STORES TOO: Dan's back office automation**
  (its own repo; runbook read 2026-11-05). It runs through Claude on Dan's Mac,
  reads the request EMAILS in Gmail (the TRHSB block), renders mockups from
  high-res SanMar photos, writes print logos to the Drive "Logo Master Folder"
  and builds DRAFT stores. Three consequences:
  - The builder must ALWAYS email. It saves to our inbox too, but the email is
    what his automation reads. Saving instead of emailing would starve it.
  - Our "Build" follows HIS conventions exactly (team slug tag, collection
    named for the team, Color then Size, spelled sizes, colour values
    `Jet Black (D055 (FC))`), so whichever
    system runs second finds the store already built and skips it.
  - Site search is a per store box, "Keep in site search", ticked by default.
    It is NOT tied to channels: Go live leaves out the Facebook and Google feeds
    unless its own box is ticked, matching the live team stores.
  - SanMar data (sizes, descriptions, stock, big photos), the Drive folder and
    Gmail drafts live in HIS setup only. Logo codes are typed by staff here.
  His Logo Placement Tool sets per style default boxes on DIFFERENT photos
  than the catalog's 420 px ones; they must be mapped through each garment's
  outline before going into the catalog.
- **Bug report 2026-12-16, fixed** (LA 2027 store, built 2026-12-10).
  (1) A second product of a style with the SAME logo codes was numbered,
  starting at 3 ("... - LA27-20 3"); it is now named by its colour ("... -
  LA27-20 - Cobalt Burst"), a number only as a last resort, from 2
  (`distinctPlan`). (2) Only the later products of a style said their code
  in the title; now every product of a style listed more than once does
  (title only, the first keeps its address so a rebuild still finds it).
  (3) Mockups were keyed by style and colour, so four Grey Heather hoodies
  with four logos all got the last one drawn; they are keyed by LINE now,
  in Build and in Change built products. (4) Build skipped lines by STYLE,
  dropping every new line of a style already built; it now sends every
  line, the same list the check planned, and the Worker skips what exists.
  The 60 cap counts products to CREATE, not lines.
- **Existing stores can take their logos from our Drive folder** (owner,
  2026-12-16, existing stores only). When "Add to my existing store" finds
  no prepared logo list, the builder asks `GET /team-requests/drive/public
  ?store=<handle>` (storefront Origin only). The Worker reads the store's
  TITLE from Shopify and searches the folder with its distinctive words
  (`storeSearches`: all of them, then the two longest, never one short
  word), images only, 12 at most; a file or preview is served only if it is
  in THAT store's results. No words are accepted from the browser, so the
  public cannot browse the folder. A tapped logo goes through the normal
  upload (cart property to the CDN) as one of the store's logos.
- **Store sales share Shopify's ONE bulk query slot with the catalog rebuild**,
  and `runBulkQuery` cancels whatever it finds. So `teamreq-sales.js` never
  cancels: it refuses to start while a rebuild holds the lock or any bulk job
  runs, and reports a cancelled run instead of hanging. A sale belongs to a store
  by product TAG (473 of 476 stores are tag rules, measured 2026-11-04) or by
  product id for the 3 hand picked ones. **Totals count each line once**: some
  products sit in two stores, which overstated 2026 revenue by $9,578 when the
  rows were simply added up. Fundraising is a markup, so the team's share is
  revenue x pct / (100 + pct).

## How a run flows

1. Drop a supplier file on a brand card. `BrandConverter._scanBrand` loads the
   live catalog for that brand (`CatalogClient.forBrand`), then calls the
   converter's `scanFile`/`scanFiles`, then renders `BrandPicker`.
2. The picker pre-checks what is already on Shopify: handle match first (the
   strongest signal, the scraper feeds carry live handles), then canonical model
   name (`CatalogClient._canonModel`).
3. **Generate** runs `converter.convert()`, then `alignInventoryToCatalog()`,
   then `InventoryTracker.compare()`. Removed colorways with real Needham stock
   get zero rows appended automatically, and the tracker report shows exactly
   what was zeroed, with a hard warning above 40 percent of a brand.
4. Output is either a CSV to import by hand, or a direct write:
   "Write all inventory to Shopify" (dry run, confirm, chunked) and
   "Clear all in Shopify" (dry run, confirm, zero only).
5. New products go through the enrichment modal, which can download a CSV or
   create drafts directly with metafields and photos.

**The enriched CSV is the ONLY channel between the review modal and Stage 4.**
`buildCreateSpecs` runs `generateNewProductCSV`, then `applyToCSV`, then parses
the result back; a product that comes out of that round trip malformed is simply
not created. So `applyToCSV` has to be a lossless CSV round trip, and it was not
until 2026-10-20: it read a line at a time with a parser that STRIPS quotes and
wrote rows back with `cols.join(',')`, which does not put them back. Tags always
carry commas ("ON Running, Cloud 6, Men"), so one field became three, every
column right of Tags shifted two places, `Option1 value` read empty, every
variant was filtered out and so was the whole product. On the ON apparel drop
that took 674 creatable products down to 109, and the modal said "Nothing to
create for Performance Volt Vest" about a model it was itself displaying. An
inch mark in a title was worse: the rejoined field re-emitted a bare quote and
desynced every row after it. It also killed the thumbnails, because the image
key is read off `variants[0].sku`, which had shifted too. It is now record
aware and re-quotes every field. `test/enrich-csv.mjs` pins the round trip.

**Three brands need no photo folder.** Brooks, New Balance and ASICS publish
their dealer photography unauthenticated at a URL derived from the code already
in the SKU, so Stage 4 looks it up when the create dialog opens and hands
Shopify the URL, which Shopify fetches itself. No download, no staged upload.
`REMOTE_IMAGE_SOURCES` in `product-enrichment.js` holds one entry per brand.

Three details are load bearing. The Brooks URL must carry NO query string (any
parameter routes it through the CDN's resizer and shrinks the 2048px master to
about 166 KB). Every view must be HEAD checked first, because coverage is
partial on all three and a URL that is not there leaves FAILED media on the
draft. And the check is only trustworthy because all three hosts answer
honestly when an image is missing, Brooks with a 404 and Scene7 with a 403,
rather than serving a placeholder; re-verify that before adding a fourth brand.

Measured coverage against colorways actually carried: Brooks 306/306 with 6
views, Saucony 97/100 sampled with 6 views, New Balance 52/80 sampled with 6
views, Puma 13/15 with 5 views on footwear and usually 1 on apparel, ASICS
23/80 sampled with 3 views.

**A KEY THAT DOES NOT MATCH LOOKS EXACTLY LIKE A SUPPLIER WITH NO PHOTOS.**
Stage 4 turns `specs[].variants[0].sku` into a colorway key with
`_imageKeyIn`, builds urls from it and HEAD checks each. A pattern that misses
yields NO key, so no url is built, nothing is probed, and the dialog reports no
images for the whole brand. `loadRemoteImages` swallows its errors on purpose,
so the console says nothing either.

PUMA sat in that state. The pattern was `/^\d{8}(?=\D|$|\d{3}(?:\D|$))/`,
requiring the eight digits to be CONTIGUOUS, which is true of a bare sku
("37690803") and a sized one ("52111301001") but NOT of what the scraper
writes. Measured 2026-10-30 against a live Puma file, every sku is hyphenated,
"312123-14-7", so the anchored match failed on all 2,610 of them. The photos
were there the whole time: with the key fixed, 10 of 10 sampled colourways
returned all five views. `test/image-keys.mjs` pins every brand's real sku
shape offline.

**Brooks is the reason the key is not simply "the style".** Its sku is
`110454410-020-750-B`, style then COLOUR then size then width, and the key is
six of the style plus the colour. Both `110454410` and `110454020` are real
assets on the host and they are DIFFERENT COLOURWAYS, blue against black, so
taking the style whole attaches a photo of the wrong shoe. Verified by eye
2026-10-30 against the handle `adrenaline-gts-26-blackblackebony`.

**PUMA'S CDN 404s A REQUEST WITH NO BROWSER USER AGENT**, which matters only
for tooling, since the browser always sends one. Measured 2026-10-30: the same
url answers 404 with `x-cld-error: Resource not found` to a bare `fetch` from
node and 200 with a browser UA. A node script probing coverage without one
measures the user agent rather than the catalogue, and reports a brand as
having nothing.

**Check the SIZE the host returns by default, per brand.** ASICS and New
Balance are both on Scene7 and behave differently: New Balance's preset serves
2400px for a bare request, the ASICS preset serves 320x159. The ASICS URL
therefore carries `?scl=1`, scale factor 1, for the native asset. Without it the
pull attached visibly blurry photos to 21 real products before anyone noticed.

**PUMA'S CLOUDINARY ORIGINAL IS A TRANSPARENT CUT-OUT, and our own url hides
that.** `urlFor` appends `b_rgb:ffffff`, which FLATTENS it onto white so it
matches the rest of the catalogue. Right for a product listing, wrong when a
cut-out is what you want. Drop the parameter and the alpha comes through at
whatever `w_` asks for:

    https://images.puma.com/image/upload/f_auto,q_auto,w_2400/global/312060/07/sv03/fnd/PNA/fmt/png

Measured 2026-10-28 on the FAST-R Nitro Elite 3: 2400x2400 PNG, transparent,
no baked shadow, 543 KB, against 720x405 for the copy sitting on the store.

**A WHITE BACKGROUND CANNOT BE KEYED OFF A PALE SHOE, so do not try.** Removing
a studio background by colour works by flood filling from the edges, and that
is safe only while the shoe is darker or more saturated than the background.
Measured over these nine: it came out cleanly on Puma, New Balance and Merrell,
which are dark or saturated, and destroyed every pale one. Saucony's white
Endorphin Elite lost 69 percent of itself on the first attempt and 57 percent
on a tighter second. A drop shadow is opaque neutral grey and so is a white
midsole, and nothing in the pixels separates them. That needs subject
detection, not a colour rule. Always LOOK at the output; the percentage removed
is the tell, anything past about 10 percent is eating the shoe.

**Test more than one bogus code before declaring a host dishonest.** Puma was
ruled out once on the strength of a single probe, "999999/99", which returns
200 because it is a real asset in Puma's library, a stock photo of a beach at
sunset with a palm frond. Every other absent code answers 404 with an
x-cld-error header. One probe cost a whole brand until it was rechecked.

**And it was the VIEW-LESS url, which is the detail that makes this
reproducible.** Re-measured 2026-10-30, the asset lives at that one shape
only, the one the "angle" view builds because its view id is empty:

| url | result |
|---|---|
| `.../global/999999/99/fnd/PNA/fmt/png` | **200, 284,901 bytes**, the beach |
| `.../global/999999/99/sv03/fnd/PNA/fmt/png` | 404 |
| `.../global/123456/78/fnd/PNA/fmt/png` | 404 |

So Puma is not even dishonest in that url shape. ONE bogus code, in ONE view,
happened to be a real asset, and the probe picked both. A second code, or the
same code in any other view, would have shown the host answering honestly.
That is the whole of why the brand sat on the folder-only list.

`000000/00` is worth knowing too: it answers 400, not 404, with "Failed to
fetch remote resource". Treat any 4xx as absent rather than testing for 404
exactly.

**Why the remaining brands are folder only**, so nobody re-treads it. Merrell
sits on the same Wolverine DAM as
Saucony, but its path carries a shoot date and season
("MRLW-J00005203-091625-F26-000") that appear nowhere in our data, and the
plain "<code>_1" form that works for Saucony 404s for Merrell, so Merrell can
only be harvested per product.

**ON is LOOKUP ONLY, not impossible.** Its asset ids are opaque uuids so
nothing derives from a SKU, but the Backstage catalog response hands the URLs
over directly and the scrape already fetches that response for the re-order
filter. Measured 2026-10-16: all 335 in-season footwear products carry assets,
2,005 gallery images, six each, the host answers an unauthenticated GET with
200 image/png at about 1 MB, and three different bogus uuids all 404 rather
than serving a placeholder. Both the ON product CSV and Stage 4 carry them now.
REMOTE_IMAGE_SOURCES gained a SUPPLIED source type for this: ON has
`supplied: true` and a `urlsFor(code)` instead of a views list and a urlFor,
and loadRemoteImages indexes those without probing, because they were handed
over by the same API that lists the product rather than guessed.

The URLs reach the tool in a SIDECAR the scraper writes beside the CSV,
`...-images.json`. The inventory CSV is 19 fixed columns with nowhere to put
a URL, and the page cannot fetch the catalog itself (it needs the Backstage
session and runs on another origin). The ON dropzone already takes several
files, so both are simply dropped together. No sidecar means no images, never
wrong ones.

Hoka was not resolved: hoka.com blocks scripted requests
and geo-redirects.

**A folder pools with the CDN, per colorway, and the folder wins.** Since
coverage is partial, a folder is still useful: `_rebuildImageIndex` keeps the
two halves separate (`_imageIndexFolder`, `_imageIndexRemote`) and a colorway
the folder covers uses the folder's gallery ENTIRELY, while one it does not
falls back to the CDN. Do not merge the two within a colorway: the same view
would arrive twice under two filenames, and a duplicate photo on a live listing
is worse than a missing one.

`tools/fetch-brooks-images.mjs` is the same logic offline, for an archive.
`tools/attach-brooks-images.mjs` repairs products that were created bare, and
`tools/reorder-brooks-media.mjs` fixes which shot leads.

### Detection subtleties worth knowing before you touch `compare()`

- Matching is by **variant SKU**, not handle: the converters cannot reproduce
  Shopify's inconsistent handles.
- **`_canonModel` decides whether the picker sees a product as already carried,
  and a half-stripped word silently breaks it.** Two live examples, both fixed:
  "Unisex's" left an "s" behind because `unisex` was the one gender word in the
  list with no possessive, so Stage 4's own titles canonicalised to
  "S SUPERBLAST 3" and matched nothing. And New Balance names one shoe two ways,
  "Fresh Foam X 1080v15" and "1080v15", which split 175 products across pairs of
  keys. The cheap audit for both: canonicalise every live title and look for a
  key beginning with a stray single letter. `test/canon-model.mjs` pins it.
- About 1 in 5 live products have **no SKU at all**, so there is a second,
  SKU-independent suppression key derived from the title,
  `MODEL|GENDER|WIDTH|COLOR` (`colorwayKeyFromTitle`). It is
  **suppress-only** and can never cause a wrongful zero.
- A live colorway with no SKUs is **never** a removal target (the no-SKU guard).
- Removal compares against `converter.allFeedSkus`, the whole file, not the
  picker selection, so unselected products are never read as removed.
- The store spells whole sizes both `"9"` and `"9.0"`, sometimes inside one
  product. `CatalogClient.normalizeSize` plus `alignInventoryToCatalog` rewrite
  each row to the store's own spelling before anything downstream reads it.

## Apparel

`apparel.html` is a separate page on purpose. Everything in the footwear spine is
footwear-shaped: `/catalog` keeps only products whose type ends in "shoes", the
known set is dropship footwear at Needham, and the grouping vocabulary is width
classes and cw-group swatch tags. None of that describes a sports bra, so apparel
starts in its own lane rather than bending rules the live tool depends on.

Consequences worth knowing:

- **Apparel IS dropshipped as of 2026-10-16** and is meant to follow the same
  rules as footwear, Needham scoped writes and zeroing included. The page does
  not do that yet: it still reads `GET /catalog/apparel` and writes nothing.
  Turning zeroing on is blocked on SKUs, see below.
- **CREATING apparel happens on the MAIN page, not here.** The ON feed carries
  footwear and apparel in one file through one dropzone, the picker splits them
  into tabs, and Stage 4 creates either. `apparel.html` is still the only place
  that reads the apparel catalog, so the two are not yet one thing.
- **THE BLOCKER IS SKUS, NOT THE FEED.** Measured 2026-10-16, the store carries
  13 ON apparel products, 61 variants, and **49 of the 61 have no SKU at all**,
  with one parsable article code between them. Footwear matches by variant SKU,
  so until those SKUs exist the 387 in-season colorways in the feed join to
  nothing and would be created as duplicates beside the 13.
- **The existing apparel stock is PHYSICAL, not dropship.** All of it sits at
  Walpole (55 variants), Falmouth (5) and Warehouse (3), and **zero at
  Needham**. Needham scoping is what keeps a dropship write off a garment a
  human counted on a shelf, so it has to hold before zeroing is enabled.
- `OnApparelConverter.STORE_BY_CODE` is a hand-baked snapshot of 15 products, now
  only a **fallback** for when the Worker has no apparel catalog yet.
  `useLiveCatalog()` supersedes it and the page says which source is in play.
- Article codes route the two pipelines: footwear is `3xx`, apparel is `1xx`, and
  the second character is the gender (`3WF...` women's shoe, `1ME...` men's tee).
- Apparel sizes are words, and the store spells one size up to four ways
  (`X-Small`, `XS`, `XSmall`). `normalizeSize` collapses them and the CSV is
  written back in the spelling that product actually uses, the same alignment
  idea as the footwear `"9"` versus `"9.0"` problem. Bra cup ranges
  (`Small A-C`) are kept as part of the key, or every cup collides into one size.

**BROOKS APPAREL RIDES THE FOOTWEAR SCRAPE (2026-11-10), and the STYLE is the
split.** FastTrack draws garments on the same grid as shoes: colour rows
("001 Black"), the [data-e2e=xSize] header reading XS to XXL (or 32C, OS), and
NO width rows at all. The scraper therefore produced ZERO rows for a garment
(it loops over width labels), and its header reader kept numbers 5 to 20 only
and fell back to an invented shoe ladder, the ON / ASICS trap again. Fixed in
`scrapers/brooks/content.js`: `brooksSizeToken` is the vocabulary, no fallback,
a width-less row is one garment row for APPAREL STYLES ONLY, and gender tests
WOMEN before MEN (it read every women's product as men's). Style first digit:
1 footwear (110 men's, 120 women's), 21 men's garments, 22 women's, 3 bras,
28 gloves and hats, 74 socks. `BrooksConverter` forks on it like ON's article
code: garment type from `APPAREL_TYPE_RULES` (short SLEEVE before short, or a
Podium Short Sleeve is typed Shorts), the ON size ladder and category paths,
the `womens apparel` / `women` collection tags, no width. The picker splits
Shoes / Apparel. Photos are on the same host and key with different views,
`mf mb d1 d2` (none of the shoe views exist for a garment). The scraper Chrome
loads is the DESKTOP copy, `chrome extensions /brooks scraper`, not the repo.

The ON scraper was footwear-only and would **invent** a 21-slot shoe size ladder
whenever it could not read an apparel size header, then match real stock to it by
column position. Files from that build look valid and are entirely wrong;
`checkFile` refuses them on sight. If you touch `scrapers/on/content.js`, run
`node scrapers/on/test/apparel.mjs`.

## Worker notes

- `GET /catalog` is a single KV read. Building the catalog is one **Bulk
  Operation** (about 2 to 3 minutes, a ~120 MB JSONL file stream-parsed in
  `bulk.js`), because paging the store plus inventory levels is 250+ throttled
  requests. A fetch handler cannot run that, so the build lives in `scheduled()`.
- **One build, two payloads, two KV keys.** `buildCatalog` returns
  `{ footwear, apparel }` from the same pass, and `rebuild` writes footwear first
  so a failed apparel write cannot disturb it. `classify()` decides which:
  footwear is `shoes$` plus `Athletic Footwear` and `Footwear`; apparel is an
  allowlist of garment types **and only supplier brands**, because half the store
  is The Run House's own printed apparel. Everything else stays out of both.
- **Watch the payload.** Measured 2026-08-05: the store is 17,469 products and
  242,909 variants; footwear is 4,090 products and **12.76 MB**, against a KV
  limit of 25 MB. Carrying the whole store would be roughly 4x and would not fit.
  That is why apparel (1,397 products, 0.77 MB) is a separate key, and why any
  future widening needs measuring first.
- Two crons: daily at 09:00 UTC always rebuilds; every 5 minutes rebuilds only if
  the Refresh button set the flag. `?fresh=1` sets that flag and returns 202.
- A failed rebuild keeps the previous catalog. Stale beats absent.
- The payload carries per product: `id`, tags, `cwGroup`, `widthTag`, `gender`,
  `custom.*` metafields, `needham`, `needhamOnHand`, `needhamVariants`,
  `totalOnHand`, plus `bySku`, `byModel` and `statusByHandle`.

## Adding a brand converter

A converter is a global object that exposes: `scanFile(file)` (or `scanFiles`)
returning picker products (`name`, `model`, `colorways[{handle,...}]`,
`rowCount`, `totalInventory`), `convert(file)` returning inventory rows,
`generateInventoryCSV()`, `generateNewProductCSV(comparison)`,
`identifyProduct(title, handle)` (delegate to `CatalogClient.modelFromTitle` so
both sides of the inheritance index key identically), and the mutable fields
`inventoryData`, `productVariantData`, `selectedProducts`, `allFeedSkus`. Then
register it in `BRAND_CONFIG` (`main.js`), `BrandPicker.register`,
`CatalogClient.BRAND_MAP` / `VENDOR_BY_BRAND`, `InventoryTracker._getConverter`
and `ENRICHMENT_BRAND_MAP`, and add the card markup plus the script tag.

**And add the vendor to `BRANDS` in `parsers.js`, which is the step that fails
silently.** That table decides the brand KEY. `buildCatalog` stamps the key on
every product, `buildKnownSets` filters `p.brand !== BRAND_MAP[toolBrand]`, and
the inheritance index is keyed `${brand}|${cwGroup}`. Miss it and `brandFor`
returns `UNKNOWN`, both lookups miss, and the brand links nothing: the picker
calls every product new and create-time inheritance never finds a sibling.
Nothing throws. Altra shipped this way with a complete, correct converter.
`worker/test/brand-registry.mjs` now fails if the two tables disagree.

`parsers.js` is a ported file, so add the row in Color Swatch first, copy it
across, and run `npm run parity`. Adding a row is tag-neutral by construction as
long as there is no `SKU_PARSERS` entry for the new key, since the key only
selects a SKU parser and otherwise falls through to `UNKNOWN` exactly as before.
Parity proves it over the live title corpus. The one real effect is `classify()`,
which starts admitting that vendor's garments to the apparel catalog.

## UI conventions

- Dark theme, defined as CSS vars near the end of the `<style>` block:
  `--surface:#161d29`, `--accent:#4c9bff`, DM Sans, and a global
  `border-radius: 0`. Modals injected by JS carry their own dark palette
  (`#111828` surface, `#34e0ff` accent). A light modal looks broken here.
- Two view modes: Simple (`body.user-mode`, the default) hides `.dev-only`,
  the explainer, instructions and the barcode upload boxes. Full shows
  everything. Stored in `localStorage.rhAppMode`.
- No Chrome extension is available for UI checks. Render with WebKit instead:
  `qlmanage -t -s 1000 -o <outdir> <file>.html`, then read the PNG.

## Draft products that carry stock

**MEASURED 2026-10-30: 1,129 draft products carry stock, and most of that is
not real.** The headline number is the trap, so here is the breakdown:

| group | products | units | |
|---|---|---|---|
| supplier brands | 584 | 203,149 | the real opportunity |
| The Run House | 331 | 68,633 | own printed and team merch |
| everything else | 214 | 710,669 | mostly Collective, NOMINAL stock |

Collective's units are placeholders, not counts: one vendor shows 609,939
units across 8 products. Quoting 982,451 units in draft would be meaningless.

**THE GATE IS INVENTORY AGE, NOT IMAGES OR TAGS.** Of the 584 supplier drafts
only 109 had inventory touched since 2026-10-01. The rest trail back to
2023-08, so their numbers are fiction and no amount of photography makes them
publishable. Filtered to shoes, 78 products holding 68,474 units remain, and
that is the set worth working on.

**`tools/attach-draft-images.mjs`** filled 36 of them, 196 images, all READY,
no failures. The Puma dozen only resolved because `_imageKeyIn` was fixed the
same morning; before that every one returned nothing and looked like Puma had
no photography. Four ON products could not be done: ON is SUPPLIED only, so
its urls come from the scraper sidecar and nothing is derivable from a SKU.

**`productSet` IS THE ONLY WAY TO ADD MEDIA IN API 2026-01, and it is a full
sync mutation, which is worth knowing before trusting it.** `productCreateMedia`
is gone, `productUpdate` does not take media, and `fileCreate` cannot attach to
a product. Verified by experiment on one real draft before any bulk run:
passing only `{ id, files }` left title, vendor, type, status, description,
tags, seo, category, options, all 12 variants, their prices and all 2,224 units
untouched, and added 5 READY images at 2000px. If that ever stops being true,
that tool is what breaks.

Shopify's own fetcher gets Puma images fine, incidentally. The browser user
agent is only needed for the HEAD check this side.

**`tag-recent-products.mjs` GAINED `--handles`, because `--days` IS THE WRONG
HANDLE FOR A REPAIR.** It was written for a fresh drop. These 78 were created
across thirteen months, 2025-09 to 2026-10, so reaching the oldest meant
`--days 400` and sweeping in a year of unrelated products. Add-only makes that
survivable rather than correct. 28 were tagged: 26 cw-group, 7 width, 27
gender, nothing removed.

**NOTHING WAS PUBLISHED, deliberately.** Neither tool sends `status`, so a
draft stays a draft. 68,474 units across 78 products is a commercial decision
and some are probably held back on purpose.

The result, 2026-10-30: 78 of 78 carry a cw-group tag and a gender tag, 19
carry a width tag (only width-specific products should), 74 of 78 have images.
21 colourway groups now have more than one member, so they collapse to a single
card with a swatch row on the collection grid, five Torin 9 colourways among
them.

## SEO backfills

**MEASURED 2026-10-30, over the 5,002 ACTIVE in-stock products**, which are the
only ones a shopper can land on and buy from:

| gap | count | share |
|---|---|---|
| no SEO title | 4,144 | 83% |
| no meta description | 4,146 | 83% |
| lead image with no ALT text | 3,467 | 69% |
| no body description | 293 | 6% |
| no product category | 203 | 4% |

**ALT TEXT IS DONE**, 3,467 lead images written 2026-10-30 with zero errors.
`tools/backfill-alt-text.mjs`, add only, rollback file, `--restore` puts every
old value back. It is the lowest risk write on the store: alt text is
invisible to a shopper, cannot be duplicate-content penalised, and touches no
URL. Gallery images were NOT done, only the lead one, which is roughly five
times the writes again if it is ever wanted.

**COLLECTION PAGES BEAT PRODUCT PAGES, and that is the whole argument for
doing them first.** Nobody searches "Hoka Clifton 9 Ice Water", and if they do,
hoka.com wins. People search "max cushion running shoes" and "women's wide
running shoes", which are COLLECTION pages, where the copy is ours rather than
a supplier's. There are about twenty that matter against 2,884 products.
Measured: 1,015 collections, 78% with no SEO title, 82% with no meta, 31% with
no page copy at all, including `womens` (2,423 products) and `mens-1` (2,144)
which had neither.

14 collections written 2026-10-30 from `seo-drafts/collection-seo.json` by
`tools/apply-collection-seo.mjs`. Five were KEPT because they already had a
decent SEO title, which is the add-only default; `--overwrite` is the way to
replace them and it names what it is replacing first.

**THE LOCATION GOES IN THE META, NOT THE TITLE.** A title has about 60
characters and the category keyword is what somebody typed, so that leads. The
meta has room for Needham, Walpole and Falmouth, which is the thing Amazon
cannot say. Read off the live site's own structured data 2026-10-30: Needham
943 Great Plain Ave, Walpole 15 West Street, Falmouth 227 Main St. Scituate is
CLOSED as of 2026-10-30 and must not appear in copy.

**THE HOMEPAGE CANNOT BE SET FROM THE API.** Checked 2026-10-30: the shop
mutations are locale, policy, resource feedback and payouts, and none of them
touches SEO. The homepage title and meta live in Online Store > Preferences and
have to be pasted by hand. The current title is `The Run House`, thirteen
characters that say neither what the store sells nor where it is. The
replacement text sits in the drafts file under `_homepage`.

**META DESCRIPTIONS ON PRODUCTS WERE DELIBERATELY SKIPPED.** Everything
composable from the data came out as the product name plus one shared
sentence, which is the title again with boilerplate repeated four thousand
times. Google ignores a meta description roughly seven times in ten and writes
its own from the page, and near-identical ones are exactly what it ignores.
Owner's call: titles only.

**PRODUCT SEO TITLES ARE BUILT AND NOT FINISHED.**
`tools/backfill-seo-titles.mjs` plans 2,884 and was started then stopped on
2026-10-30 after fewer than 250 had been written. Re-running `--apply` is safe
and resumes, because it only touches products that still have no SEO title.

Three rules in it came out of dry runs, and each replaced an instinct that was
wrong:

- **DISTINCTNESS BEATS THE PRODUCT NOUN.** When the colour and the words
  "Running Shoes" will not both fit, the colour stays. A duplicate `<title>`
  across pages makes those pages compete with each other; a missing noun is a
  small loss. The first order had it backwards and **fifteen New Balance
  products, different colours AND widths, all became "New Balance Mens Ac
  Runner Running Shoes"**.
- **TRUNCATING THE FULL TITLE BEATS STRIPPING BACK TO THE MODEL.** Thirteen
  TELETIES hair ties all reduced to "TELETIES | The Run House" because every
  candidate that fit had thrown the colour away.
- **A SHELF CATEGORY IS NOT A NOUN.** Appending the product type gave
  "AirFlow Lite Pack Storage" and "Clip Light Visibility". The 205 distinct
  types include "Premiums Sport", "Big Kahuna" and "Campeones", so the noun
  map is an ALLOWLIST and the default is nothing.

**COLLECTIVE IS EXCLUDED FROM PRODUCT SEO, and the tag name nearly defeated
that.** The tag is `Shopify Collective`, NOT `collective`. Shopify's `tag:`
search token-matches, so a COUNT query finds all 1,276 of them, while a
per-product test for a tag equal to "collective" matches NONE. Measuring with
the second said zero Collective products were in scope when the real answer was
all of them. The tool now filters in the query AND re-checks each product's
tags.

`tools/product-title-parts.mjs` holds the one title parser both backfills use,
because two copies of that rule is the drift this repo keeps paying for.
`test/alt-text.mjs` and `test/seo-titles.mjs` pin every case above.

## Shoe specs and the soft-firm meter

The `specs.*` metafields are written by `stamp-specs.mjs` out of
`shoe-model-registry.csv`, and **both live in the Color Swatch project on the
Desktop, not in this repo.** `tools/clear-bogus-specs.mjs` here is the repair
for what that tool can get wrong.

**THE FIRMNESS SCALE IS 1 FIRM TO 5 SOFT, and the theme is the only thing that
says so.** Read off `snippets/shoe-spec-chart.liquid` in the live theme
2026-10-30, which renders the pips with "Firm" on the left, "Soft" on the right
and `aria-label="Firmness N of 5, 1 firm to 5 soft"`. Nothing in the registry or
the stamping tool records the direction, so anyone extending the column has to
read the theme or guess, and guessing wrong inverts the meter for every product
on that row.

**STACK HEIGHT AND A CARBON PLATE ARE NOT PROXIES FOR FIRMNESS. I used them as
one and raised a false alarm over 33 models and 287 live products.** The column
is built on measured foam durometer, which is the correct basis, and the two
signals point the opposite way to the intuition:

| shoe | registry | measured | reading |
|---|---|---|---|
| ON Cloudmonster 3, 35mm | 2 firm | Helion **49.9 AC**, among the firmest RunRepeat has tested | correct |
| ASICS Metaspeed Edge Tokyo, carbon racer | 5 soft | FF Leap **24.5 AC**, ultra soft against a 35.4 average | correct |

A tall ON shoe is firm because Helion is firm, and a plated PEBA racer is soft
because the foam is soft. Both of those were flagged as errors by a rule that
read "42mm or more must be soft" and "carbon plate must be firm", and both rules
are simply wrong. **Do not infer firmness from geometry. Find a durometer
figure, or leave the cell blank.**

**RunRepeat publishes the number, in AC (shore A), and lower is softer.** The
calibration implied by the rows that check out:

| AC | firmness |
|---|---|
| 22.8, Superblast 3 | 4 |
| 24.5, Metaspeed Edge Tokyo | 5 |
| 31.1, Sonicblast 2, labelled Soft | 4 |
| 35.4 | the RunRepeat average, so 3 |
| 49.9, Cloudmonster 3 | 2 |

**Exactly one real error came out of that audit**, and it was found by an
internal contradiction rather than by the bad proxy: Superblast 2 and
Superblast 3 share a 45.5mm stack and read 2 and 4. RunRepeat measures the 2 at
35.2 AC and labels it "Balanced" against the 3 at 22.8 AC and "Soft", so the 2
should be 3. Corrected on 10 products 2026-10-30.

**A BLANK CELL IS NOT ZERO**, which is the trap `clear-bogus-specs.mjs` exists
for: `Number("")` is 0 and `Number.isFinite(0)` is true, so an unverified stack
once stamped as `stack_height` 0.0 and a `forefoot_stack` of stack minus drop
came out NEGATIVE. `num()` returns null for a blank now. The invariant to check
after any stamp is that no product carries `stack_height == 0` or
`forefoot_stack < 0`.

**A MODEL-ONLY ROW POISONS THE RESUME FLAG.** `SKIP_STAMPED=1` skips any
product that already has `specs.model`, so a row whose only populated cell is
the model name writes that one metafield and locks the product out of later
runs. That is harmless for the 12 rows that are deliberately blank because they
are NOT running shoes (pickleball, tennis, CrossFit, hiking boots, a house
slipper), and a problem for the 10 that carry a drop and a firmness but no
verified stack. `RESTAMP="<model name>"` is the way past it for one model.

**AND `RESTAMP` HAS TO RESOLVE THE ROW BEFORE IT DECIDES TO SKIP.** The first
version tested the forced list between the direct lookup and the alias and
prefix lookups, so a product that reaches its row by alias or prefix still had
no spec at the moment of the decision and was skipped anyway. That corrected
nine Superblast 2 colourways and left "Superblast 2 Paris", which gets there by
prefix, reading the old value. Resolution now happens first and the skip test
second.

**AN UNMATCHED KEY IS SHORTENED FROM THE RIGHT, and that is narrow on
purpose.** `toModelKey` splits a title on " - ", " -", "- " and "(", which
misses a hyphen with no space ("Charged Rogue 3-Cosmic Blue", "880v15-Pearl
Grey") and misses a title that just runs the colour on ("On Mens Cloudmonster 2
White Flame"). Widening the split regex is the WRONG fix because real model
names carry hyphens: GEL-KAYANO, GT-2000, FAST-R, so splitting on any hyphen
turns "gt 2000 14" into "gt". The key is left alone and an unmatched key is
instead trimmed a token at a time until it equals a registry key.

This is the ON matcher's trap, so three rules stand in the way and all three
earned their place against the live catalogue:

- **A version is part of the identity.** Never shorten past a version-like
  token, or "mach x 2" matches "mach x", a different shoe, and every v3 lands
  on the v2 record.
- **A category word changes the product.** "olympus 6 hike mid gtx" is a hiking
  boot, not the Olympus 6 running shoe. Dropping "hike" would have stamped
  running geometry on 7 boots. The same list holds the words that name a
  different model in one line, "elite", "lite", "pro", "max", "hyper",
  "trainer", so a Cloudmonster 3 Hyper can never collapse onto a Cloudmonster 3.
  Listing a token only forbids DROPPING it, never matching a prefix that ends
  with it, so the list costs nothing and is pure protection.
- **ASICS TR, ATC and ST swap the outsole**, which moves stack height, so they
  are refused. GTX is allowed because a membrane sits over the same midsole.
- **A known wrong title is excluded outright.** The two ON products recorded
  above as carrying another shoe's name resolve confidently to the WRONG shoe,
  which is worse than leaving them unstamped.

Measured 2026-10-30: 76 products reached a row that already existed this way,
and 4 keys were correctly refused.

**COLLECTIVE IS OUT OF SCOPE for specs**, the same as for SEO. Sorting the
unmatched keys by units puts Swift Running's Equus, Celer, Apus and Horus at the
top, 7,116 units across 9 keys, and every one of those is nominal marketplace
stock rather than a count. The tag is `Shopify Collective`, which token-matches
in a `tag:` query but never equals "collective" on a per-product test.

**A KIDS SHOE INHERITS THE ADULT ROW, and nothing warns you.** `toModelKey`
strips `kids`, `boys`, `girls`, `youth` and `grade school` along with the
gender words, so "Under Armour Boys Grade School Charged Rogue 3" and "Under
Armour Girls Charged Rogue 3" both land on the adult Charged Rogue 3 row and
take its 28mm stack. A grade school version is a scaled down shoe, so that
figure is an overstatement for those products. All three live products on that
key are children's, measured 2026-10-30. The row is recorded anyway because the
whole registry already behaves this way and a per-age geometry table does not
exist, but anyone adding a model that sells mainly in kids sizes should know
the number lands on the child's product too.

**VARIANT SUFFIXES BELONG IN `ALIASES`, NOT IN THE PREFIX MATCHER.** The two
mechanisms look interchangeable and are not. `ALIASES` is an explicit, per
model, reviewed mapping, and its own comment already states the rule it
encodes: waterproof, GTX, BOA and MID versions share the base midsole, so they
share its stack and drop, because the upper and the collar change and the
geometry does not. The registry even carries a "Timp 6 Mid GTX" row holding the
Timp 6's own numbers. The prefix matcher is a GENERIC fallback and therefore
refuses `mid`, which is stricter than that rule on purpose: one wrong generic
drop hits every model at once, while a wrong alias hits one. So when a variant
should inherit, add the alias. Verified before aliasing, not assumed: RunRepeat
and REI both put the Olympus 6 Hike Mid GTX at 33mm and zero drop, which is the
Olympus 6 exactly.

**DIADORA SPELLS ITS OWN TECHNOLOGY TWO WAYS AND ORDERS ITS OWN MODEL NAMES TWO
WAYS.** The tech is "Blushield" and half the live titles say "Blueshield", which
split the Mythos range across two sets of keys so that neither matched. The
Vortice range puts its number before AND after the word depending on the
listing, "Blushield 8 Vortice" against "Blushield Vortice 8", and both are live.
"Hip", "Glam" and "ACBC" are upper and colourway editions on one midsole. And
one product title misspells the brand itself as "Diodora". `toModelKey` now
normalises blueshield to blushield and strips diodora as a brand word, and the
rest are aliases. Diadora also DOES NOT PUBLISH a total stack for the Mythos
range, so those rows carry a drop and a blank stack, which is correct rather
than incomplete.

## What is still manual, and what blocks each one

The stated goal is to automate every step of this. Recorded here so the next
person does not have to rediscover why each one is still a human. The common
blocker is authentication: every supplier portal is behind a session that only a
logged-in browser has, which is why the scrapers are Chrome extensions and why a
Worker cron cannot replace them.

| Step | Blocker | What would actually fix it |
|---|---|---|
| Capturing ASICS stock | PARTLY SOLVED, see `tools/asics-headless-run.mjs`. A dedicated Chrome profile logged in by hand drives the whole link list unattended. The session lifetime is unmeasured, so it still needs a human when it expires | An ASICS EDI or inventory feed. Already on the rep list with the Schedule A |
| Capturing ON stock | Backstage session, and the re-order filter needs the catalog response | An ON feed, same conversation |
| Capturing Brooks stock | FastTrack returns 401 without auth, and the export flag is off on the account | The `is-export-products-allowed` flag, then a feed |
| Dropping the file and pressing Write | AUTOMATED 2026-11-14 by owner decision, `tools/auto-write.mjs` after every PASS, with its own refusals. A person still looks at the refusals and at the new products | Nothing, unless the refusals start firing on good files |
| The ON image sidecar | Same Backstage session as the stock | Same feed |
| ON apparel descriptions | The Backstage response may not carry the copy, unverified | Confirm the fields, then capture into the sidecar like the images |
| LA 2027 singlet availability | `tools/push-asics-availability.mjs` takes a JSON captured in the browser | Same ASICS feed |
| Wiring swatches after activation | `wire-apparel-swatches.mjs` is ACTIVE only, so it waits for a human to publish | `CatalogTags.processSwatchQueue` already does this for footwear; apparel could join it |

**The one automation deliberately NOT built: a `chrome.alarms` daily scrape.**
It would fire only when Chrome happens to be open and logged in, and silently do
nothing otherwise. A scheduled job that quietly skips is worse than a manual one
someone owns, because the stock looks fresh and is not. The honest versions are
a real feed, or a human with a routine.

`asics-headless-run.mjs` is not that objection in disguise, and the difference
is the only reason it exists. It owns its own browser rather than depending on
one being open, it says loudly when the session has expired instead of skipping,
and a run that failed any link refuses its own output. A scheduled job may still
be the wrong shape for this, but if it is, it will be because the session does
not last, which is a measurable question rather than a guess.

## Current state

Branch `api-integration`, in sync with origin. Stage 4 (create products) is live
for staff, guarded by create-only plus draft-only rather than by the auth gate.
Locking it down properly means `AUTH_MODE=access`, which needs a Cloudflare zone,
then `wrangler secret delete ALLOW_BEARER_WRITES`. Barcodes are wired for ASICS,
ON, Hoka (own feed), Saucony and Brooks (backfilled).
