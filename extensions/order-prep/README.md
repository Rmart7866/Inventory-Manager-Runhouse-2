# Run House Order Draft (folder: order-prep)

Sets up a supplier order for one dropship order, from the **Late orders** page,
and stops before anything is ordered. **HOKA**, **ON**, **Brooks**, **ASICS**, **Saucony**, **Merrell**, **New Balance** and **Altra**.

## Altra (Draft in Altra, 2026-12-10)

b2b.altrarunning.com is Elastic Suite, the same platform as New Balance, so
`altra.js` is the New Balance drafter with three things changed:

1. **The account.** Altra has one, The Run House Store. There is no TEAM
   account to land on, so the rule is "exactly one account, and it is the
   store", checked before anything is touched.
2. **The catalog.** "Fall 26 (US)" (AL_US_F26), where staff placed every Altra
   drop ship from 2026-09-23 to 2026-12-05. It is a SEASON: when drop ships
   move to the next catalog, `CATALOG` and `CATALOG_KEY` change together.
   Until then a style not in Fall 26 is reported, not looked for elsewhere.
3. **The SKU.** Our Altra SKU IS Altra's stock key, "AL0A85UJ315110500M":
   style, colour, then 1, the size times ten, 00 and the width (M or W). The
   grid box carries that key, so a pair is found by its own SKU. Measured
   2026-12-10: all 5,200 active Altra variants on the store are in this shape.
   Socks (AL16301R76R100S000) are not, and are refused.

The PO is `<order>-<Lastname>`, the form staff already used on Altra.

## New Balance (Draft in New Balance, 2026-12-01)

Elastic Suite (newbalanceus.elasticsuite.com), account 0241523T, the
**Consumer Drop Ship - CDS ASAP** catalog every NB drop ship used. Our NB SKU is
New Balance's own size key ("W1540BK4 D  10": colour, width, size), and each box
on the drop ship grid carries that key, so a size is found by its key, never by
position.

1. refuses an international order (Elastic ships domestic only) or one with no address;
2. Menu, New Order, then the Consumer Drop Ship catalog: a NEW order, which must be empty;
3. per colour, searches the colour code and types each pair into the box with its key;
   a size with no box, or more than New Balance has, is listed, not guessed;
4. Proceed to Checkout twice, which saves the order as a draft;
5. Drop Ship Address, Add: the customer's name and address, Save (and Save again when
   Elastic says it cannot match the address, which it asks for on a confirmed address);
6. the PO into PO#, then Menu, Save; reads the draft back from New Balance;
7. **stops**: you press Place Order yourself.

## Apparel (2026-11-30)

ON and Brooks drafts take garments too, the only two drafted brands with dropship apparel
orders in the last six months. ON: a garment's card may differ from our title by a version
or spelling ("Club Pant 1" is ON's "Club Pants"), so garments match loosely and shoes never
do; the box is still found by the barcode. Brooks: the size is FastTrack's own column label
(XS to XXL, 2X, 3X, ST to XXLT) and a garment has no width row.

## Saucony and Merrell (Draft in Saucony, 2026-11-29; Draft in Merrell, 2026-11-30)

Merrell is the same Envoy on merrell.orderwwwbrands.com, the same login and account and the
same steps; `saucony.js` serves both and only the catalog (US-MERRELL-FOOT-COPY-74) and the SKU
reading differ (ours is Merrell's product code then the size, J035888W-10.5).

Envoy (saucony.orderwwwbrands.com). One login holds two accounts and only
**193344 THERUNHOUSE.COM** drop ships (191937 is the stores' account), so the
draft opens on 193344 and refuses to run on anything else.

1. refuses an international order, or one with no address, before touching anything
   (Envoy drop ships to North America only, and this account's own ship-to is a placeholder);
2. reads the **cart**, which must be **empty** (otherwise it does nothing);
3. asks Saucony's own stock call what ships now and puts each pair it can supply in the cart,
   by UPC, with the style-colour read off our SKU; a pair it cannot supply is listed, not guessed;
4. **Create Order from Cart**: the PO as the Order Name, the account's default Ship To,
   ship as soon as possible. Envoy makes an order **draft** and asks "Clear Cart?", answered No;
5. reads the draft back, and only if it holds exactly those pairs empties the cart;
6. the shipment's **Add Drop Ship Address**: the customer's name and address and the zip
   (Envoy fills city and state from the zip), Save, then **Save and Continue** on the header
   (the form's Save alone does not store it), then reads it back from Envoy;
7. **stops**: you press Review and submit it yourself.

## ASICS (Draft in ASICS, 2026-11-27)

1. reads your **current** ASICS basket, which must be **empty** (otherwise it does nothing);
2. per colourway asks ASICS' own stock call what it can ship in the earliest window and adds each
   pair it can supply, the same request the product page's Add To Cart sends (style, colour and
   size read off our SKU; 10.5 is `1055` in our SKU and `10H` at ASICS); a size ASICS cannot supply
   is listed, not guessed;
3. checkout: types the PO into **Customer PO** (24 characters at most);
4. **Change Address**: the customer's name, address, city, postal code and Sales District (the
   store phone), then Save, and reads the ship-to back from ASICS (an international order keeps the
   store address);
5. **stops**: you tick the three terms boxes and submit it yourself.

## Brooks (Draft in Brooks)

1. opens FastTrack's basket, which must be **empty** (otherwise it does nothing);
2. for each colourway searches `<style>-<colour>` from our SKU, picks the
   **1005 Needham** ship-to tab and types each pair into its colour, width and size box,
   then Add items (a size Brooks cannot supply is listed, not guessed);
3. basket: **Drop ship**, fills the customer's address (email needham@therunhouse.com, so the
   tracking updater sees Brooks' shipping mail; the store phone), then **waits for you to tick the
   resale certificate box**, then presses Apply (an international order gets no drop ship and ships to the store);
4. types the PO into the delivery line's order reference (20 characters at most);
5. **stops**: you press Step 1/2: Validate availability and Step 2/2: Place basket.

## ON (Draft in ON)

The path staff use: Start a re-order, then a One time address.

1. opens ON's re-order product selection and ticks each model on the order;
2. Continue, then types each pair into its box on the quantity grid (by the
   barcode when ours is ON's EAN, otherwise by article code and size from the SKU);
   a size with no box is out of stock and is listed, not guessed;
3. Continue, and Continue on "some items have no quantities" (only the empty colours go);
   **ON saves a draft here**, in My orders;
4. checkout: types the PO into PO Name (ON allows 20 characters), picks One time address,
   fills it and saves the address (an international order keeps the Default address);
5. **stops**: a person presses Submit order.

Pressing **Draft in HOKA** on an order:

1. opens HOKA's B2B cart in a new tab;
2. checks the cart is empty (if not, it does nothing, so two orders never mix);
3. uploads the order's HOKA items as a "UPC & Quantity" spreadsheet through HOKA's own Upload;
4. fills and saves the one-time drop-ship address (left off for an international order, which ships to the store);
5. picks "as soon as possible" delivery;
6. types the PO (`<order number>_<last name>`);
7. **stops**, with a banner: check the cart, then press **Submit Order** yourself.

It never submits. Every click goes through one guard that refuses Submit,
Save As Draft, Clear All and Place order (and on ON and Brooks also Place
basket, Validate, Clear, Delete and Discard), and `test/never-submits.mjs` fails
if a click ever bypasses it. It is plain code, no AI.

## Install (once per computer)

1. Chrome, `chrome://extensions`, turn on **Developer mode** (top right).
2. **Load unpacked**, pick this folder: `extensions/order-prep` in the repo.
3. Reload the Late orders page. The button works once the extension is in.

After pulling a change to these files, press the reload arrow on the
extension's card at `chrome://extensions`; Chrome does not re-read it by itself.

You must already be logged in to HOKA's B2B site in the same Chrome.

## Tests

    node extensions/order-prep/test/xlsx.mjs           # the spreadsheet opens, UPCs stay text
    node extensions/order-prep/test/never-submits.mjs  # every click goes through the guard
    node extensions/order-prep/test/on.mjs             # ON: our line to ON's grid, and the guard
    node extensions/order-prep/test/brooks.mjs         # Brooks: our SKU to FastTrack's grid, and the guard
    node extensions/order-prep/test/asics.mjs          # ASICS: our SKU to the basket, the state picker, and the guard
    node extensions/order-prep/test/newbalance.mjs     # New Balance: our SKU is NB's size key, the account, and the guard
    node extensions/order-prep/test/altra.mjs          # Altra: our SKU is Altra's stock key, one account, Fall 26, the guard
    node extensions/order-prep/test/saucony.mjs        # Saucony and Merrell: our SKU and UPC to Envoy's cart, the account, and the guard

## Puma

`puma.js`, on pumab2b.com. Puma is the same Elastic Suite as New Balance and
Altra, and its "Master / ATS" catalog opens like New Balance's drop ship
catalog: one grid of size boxes keyed by Puma's own stock key, which IS our
SKU (`312128-03-7.5`, style, colour, size). Measured 2026-12-10: 21 of 21
submitted drop ships went in Master / ATS with PO `<order>_<Lastname>`, the
login reaches one account, and every active Puma variant that has a SKU
(2,568 of 2,665) reads. The checkout half is New Balance's and the first real
Puma draft is the first time it runs on Puma, so it stops on anything
unexpected and says which step.
