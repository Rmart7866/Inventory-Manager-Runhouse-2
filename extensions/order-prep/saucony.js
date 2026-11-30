// saucony.js, The Run House order prep, on Wolverine's Envoy B2B
// (saucony.orderwwwbrands.com, and merrell.orderwwwbrands.com since
// 2026-11-30: the same site, the same account 193344 and the same drop ship
// shape, so one file serves both and only BRAND below differs). Fixed steps, no judgement, built 2026-11-29
// from the live site with the owner's OK (one test pair through the cart, one
// test draft "RH-DRAFTER-TEST", nothing submitted):
//
//   1. the account must be 193344 THERUNHOUSE.COM. One Envoy login holds two
//      accounts and ONLY this one drop ships: 90 of its 91 orders in 180 days
//      were drop ships, while 191937 (the stores) never once was;
//   2. the cart must be EMPTY, so two orders never mix;
//   3. Envoy's own stock call says what it can ship now; each pair it can
//      supply goes into the cart, the same cart save the "Add to Cart" button
//      makes; a pair it cannot supply is listed for a person, never guessed;
//   4. "Create Order from Cart": the PO as the Order Name (how staff name
//      them, 94287_Eliyahu), Ship To left on the account's default, ship as
//      soon as possible. This makes an order DRAFT;
//   5. the draft is read back from Envoy and must hold exactly those pairs;
//      only then is the cart emptied (its contents now live in the draft);
//   6. the shipment's "Add Drop Ship Address": the customer's name, address
//      and zip (Envoy fills city and state from the zip), Save, then the
//      header's "Save and Continue", which is what actually stores it;
//   7. STOP. Review and Submit are a person's.
//
// What the live site showed, 2026-11-29:
//   GET  /api/current-user                 data.account.code is the selected account
//   GET  /api/b2b/carts?cartType=CART      data.products [{ code, collectionCode,
//        skuCode (the UPC), qty, distributionCenter }]
//   PUT  /api/b2b/carts?cartType=CART&associationId=undefined  the WHOLE cart object
//        as read, products replaced (that is what the page sends)
//   POST /api/b2b/ats/search { collectionCode, deliveryDate, productCodes, customerCode }
//        data [{ productCode, skuCode, qty, distributionCenter }], qty is what ships now
//   GET  /api/b2b/orders/<id>              data { orderName, customerCode, status,
//        shipments [{ code, po, isDropShip, shipToAddress, products [{ code, skus
//        [{ code, qty }] }] }] }
//   POST /api/b2b/postalCodes/search { postalCode } the zip list behind the form
//   The cart button is #cart-header-action-button; Create Order lands on
//   /envoy/orders/<id> and asks "Clear Cart?", answered No here and the cart
//   emptied by the cart save after the draft is checked.
//   The drop ship form is on /envoy/orders/<id>/details?shipment=<code>:
//   #drop-ship-name-<code> (35 characters), #drop-ship-address1-<code>,
//   #drop-ship-address2-<code>, the zip as a type-to-search list, then
//   #drop-ship-city-<code> / #drop-ship-state-<code> fill themselves.
//
// Drop ship is North America only and the account's default ship-to is a
// placeholder ("PER ATTACHED LABEL", zip 00000), so an order with no US
// address is refused up front rather than drafted to nowhere.
//
// House style: no em dashes. Use commas, periods, or the word "to".
(function () {
  const P = window.RHPrep;
  const { sleep, waitFor, safeClick, typeInto, esc, banner } = P;
  // NOT common.js visible(): that one reads offsetParent, which is null for a
  // position:fixed element, and Envoy's boxes (.modal) are fixed. The first
  // live run, 2026-11-29, filled the cart, opened Create Order from Cart and
  // then timed out "waiting for" the box it was looking straight at. Here an
  // element is shown when it has a box on screen and is not hidden.
  const shown = (el) => { if (!el || !el.getClientRects().length) return false; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  // A control by its exact text. Envoy's are a MIX: "Add Drop Ship Address"
  // is a <button>, while Checkout, Create Order, Cancel and the drop ship
  // form's Save are <a class="btn"> whose grey state is a "disabled" CLASS,
  // not the disabled property. The second live run, 2026-11-29, looked for
  // <button> inside Create Order from Cart, found none, and timed out "waiting
  // for Create Order to light up" with the name typed and the link lit.
  const enabled = (e) => !e.disabled && !e.classList.contains('disabled') && e.getAttribute('aria-disabled') !== 'true';
  // "Save and Continue" is a third kind again, an <input type="submit">, whose
  // text is its value.
  const control = (scope, re) => [...(scope || document).querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"]')].find((e) => shown(e) && re.test((e.innerText || e.value || '').trim()) && enabled(e)) || null;
  const box = (re) => [...document.querySelectorAll('.modal')].find((m) => shown(m) && re.test(m.innerText)) || null;
  const MAX_AGE = 15 * 60 * 1000;
  const ACCOUNT = '193344';
  const DROP_SHIP_TO = '0030477765';
  // Which Envoy this is decides the catalog and how our SKU reads. Merrell's
  // collection is the one all 23 of its drop ships in 180 days used.
  const BRAND = location.hostname.startsWith('merrell.')
    ? { key: 'merrell', name: 'Merrell', collection: 'US-MERRELL-FOOT-COPY-74', groups: P.merrellGroups }
    : { key: 'saucony', name: 'Saucony', collection: 'US-SA-AO-PERFORMANCE', groups: P.sauconyGroups };
  const COLLECTION = BRAND.collection;
  const NAME_MAX = 35;
  const ME = Math.random().toString(36).slice(2);
  const save = (job) => chrome.storage.local.set({ rhPrepJob: job });
  const zip5 = (z) => String(z || '').replace(/[^0-9]/g, '').slice(0, 5);
  const H = { Accept: 'application/json', 'Content-Type': 'application/json' };
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

  // ---------- Envoy's own data calls, as the page makes them ----------
  async function call(method, path, body) {
    const r = await fetch(path, { method, credentials: 'include', headers: H, body: body == null ? undefined : JSON.stringify(body) });
    if (r.status === 401) throw new Error('Envoy says you are logged out. Log in to ' + BRAND.name + ' B2B in this Chrome, then press Draft again');
    if (!r.ok) throw new Error('Envoy answered ' + r.status + ' for ' + path.split('?')[0]);
    const j = await r.json();
    return j && j.data !== undefined ? j.data : j;
  }
  const account = async () => { const u = await call('GET', '/api/current-user'); return String((u && u.account && u.account.code) || ''); };
  const cart = () => call('GET', '/api/b2b/carts?cartType=CART');
  const putCart = (c) => call('PUT', '/api/b2b/carts?cartType=CART&associationId=undefined', c);
  const order = (id) => call('GET', '/api/b2b/orders/' + id);
  const units = (products) => (products || []).reduce((t, p) => t + (Number(p.qty) || 0), 0);
  // The requested ship date the page itself asks stock for: tomorrow, local midnight.
  const tomorrow = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + 1); return d.toISOString(); };

  // ---------- steps ----------
  async function fillCart(job) {
    const groups = BRAND.groups(job.lines);
    const ats = await call('POST', '/api/b2b/ats/search', { collectionCode: COLLECTION, deliveryDate: tomorrow(), productCodes: groups.map((g) => g.code), customerCode: ACCOUNT });
    const missing = [], products = [], added = [];
    for (const g of groups) {
      const rows = (ats || []).filter((a) => a.productCode === g.code);
      for (const p of g.pairs) {
        const label = g.code + (p.variant ? ' ' + p.variant : '');
        if (!rows.length) { missing.push(label + ' (not in the At Once catalog)'); continue; }
        const upc = P.sauconyUpcMatch(p.upc, rows.map((r) => r.skuCode));
        if (!upc) { missing.push(label + ' (' + BRAND.name + ' has no UPC ' + p.upc + ' on this shoe)'); continue; }
        const row = rows.find((r) => r.skuCode === upc);
        const have = Number(row.qty) || 0;
        if (have < p.qty) { missing.push(label + ' (' + BRAND.name + ' has ' + have + ' now)'); continue; }
        products.push({ code: g.code, collectionCode: COLLECTION, distributionCenter: row.distributionCenter || 'DEFAULT-LOCATION', skuCode: upc, qty: p.qty });
        added.push(label + (p.qty > 1 ? ' x' + p.qty : ''));
      }
    }
    return { missing, products, added };
  }

  async function createDraft(po) {
    safeClick(await waitFor(() => { const e = document.getElementById('cart-header-action-button'); return shown(e) ? e : null; }, 20000, 'the cart button'), 'the cart button');
    const checkout = await waitFor(() => control(document, /^checkout$/i), 20000, 'Checkout in the cart');
    await sleep(1500);
    safeClick(checkout, 'Checkout');
    const modal = await waitFor(() => box(/Create Order from Cart/), 15000, 'Create Order from Cart');
    await sleep(800);
    const name = modal.querySelector('input.Input');
    if (!name) throw new Error('Could not find the Order Name box');
    typeInto(name, po);
    await sleep(800);
    if (name.value !== po) throw new Error('The Order Name box would not keep ' + po);
    if (!modal.innerText.includes(DROP_SHIP_TO)) throw new Error('Ship To is not ' + DROP_SHIP_TO + ' (the drop ship account default); check the account and press Create Order by hand');
    const asap = modal.querySelector('#ASAP');
    if (asap && !asap.checked) throw new Error('"Ship products as soon as possible" is not picked; pick it and press Create Order by hand');
    const btn = await waitFor(() => control(modal, /^create order$/i), 8000, 'Create Order to light up');
    safeClick(btn, 'Create Order');
  }

  // The draft must hold exactly what went into the cart, by UPC and quantity.
  function sameItems(o, products) {
    const got = new Map();
    for (const s of o.shipments || []) for (const p of s.products || []) for (const k of p.skus || []) got.set(String(k.code), (got.get(String(k.code)) || 0) + (Number(k.qty) || 0));
    const want = new Map();
    for (const p of products) want.set(p.skuCode, (want.get(p.skuCode) || 0) + p.qty);
    return got.size === want.size && [...want].every(([k, q]) => got.get(k) === q);
  }

  async function pickZip(code, zip) {
    const modal = await waitFor(() => box(/Add a Drop Ship Address/), 8000, 'the drop ship form');
    const input = modal.querySelector('input[id^="react-select-"]');
    if (!input) throw new Error('Could not find the Zip box');
    // Typed ONE DIGIT AT A TIME, not set, and NOT blurred (the list closes on
    // blur). The third live run, 2026-11-29, typed "01752" in one go: the box
    // showed it, Envoy never searched, the list said "No results found" and
    // the run timed out. Reproduced the same day: the whole zip at once sends
    // no request at all, while digit by digit searches "0175" then "01752"
    // and lists "01752 - MARLBOROUGH, MA". The full zip is then checked
    // against the list Envoy answers.
    input.focus();
    if (input.value) { input.select(); document.execCommand('delete'); await sleep(300); }
    for (const ch of zip) { document.execCommand('insertText', false, ch); await sleep(250); }
    const option = () => [...document.querySelectorAll('[class*="__option"], [id*="-option-"]')].filter(shown);
    const hits = await waitFor(() => { const o = option(); return o.length && o.every((x) => x.innerText.includes(zip)) ? o : null; }, 8000, 'Envoy to find zip ' + zip);
    if (hits.length !== 1) throw new Error('Envoy lists ' + hits.length + ' places for zip ' + zip + '; pick the right one by hand');
    // Enter picks the highlighted option, so no click on a place name is needed.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    await waitFor(() => { const c = document.getElementById('drop-ship-city-' + code); return c && c.value ? c : null; }, 8000, 'the city to fill from the zip');
  }

  async function dropShip(job) {
    const a = job.address;
    const code = job.shipment;
    safeClick(await waitFor(() => control(document, /^Add Drop Ship Address$/), 20000, 'Add Drop Ship Address'), 'Add Drop Ship Address');
    await waitFor(() => shown(document.getElementById('drop-ship-name-' + code)), 8000, 'the drop ship form');
    await sleep(600);
    const want = {
      name: [a.firstName, a.lastName].filter(Boolean).join(' ').slice(0, NAME_MAX),
      address1: a.street1 || '', address2: a.street2 || '',
    };
    const el = (k) => document.getElementById('drop-ship-' + k + '-' + code);
    const wrong = () => Object.entries(want).filter(([k, v]) => !el(k) || el(k).value !== v).map(([k]) => k);
    for (let i = 0; i < 3 && wrong().length; i++) { for (const [k, v] of Object.entries(want)) if (el(k) && el(k).value !== v) typeInto(el(k), v); await sleep(800); }
    if (wrong().length) throw new Error('The drop ship form would not keep ' + wrong().join(', ') + '; fill those by hand and press Save');
    await pickZip(code, zip5(a.zip));
    const state = (el('state') && el('state').value) || '';
    if (state.toUpperCase() !== String(a.state || '').toUpperCase()) throw new Error('Envoy puts zip ' + zip5(a.zip) + ' in ' + state + ', the order says ' + a.state + '; check the address and press Save by hand');
    const city = (el('city') && el('city').value) || '';
    const modal = box(/Add a Drop Ship Address/);
    const saveBtn = await waitFor(() => control(modal, /^Save$/), 8000, 'Save to light up (check the address fields)');
    safeClick(saveBtn, 'Save');
    await waitFor(() => !shown(el('name')), 10000, 'the drop ship form to close');
    // The form's Save only puts the address on the PAGE: measured on the test
    // draft 2026-11-29, Envoy still read "PER ATTACHED LABEL" and isDropShip
    // false after it. "Save and Continue" at the foot of the header (an
    // <input type="submit">) is what stores it; after it the same draft read
    // isDropShip true with the address, still a DRAFT, the exact shape of the
    // 90 submitted drop ships. Then it is read back from Envoy, never trusted.
    const go = await waitFor(() => control(document, /^Save and Continue$/), 8000, 'Save and Continue');
    safeClick(go, 'Save and Continue');
    await waitFor(() => !location.pathname.includes('/details'), 15000, 'the header to save');
    await sleep(1500);
    const s = ((await order(job.orderId)).shipments || []).find((x) => x.code === code) || {};
    const sa = s.shipToAddress || {};
    if (!(s.isDropShip && norm(sa.address1) === norm(want.address1) && String(sa.postalCode || '').startsWith(zip5(a.zip))))
      throw new Error('Envoy did not keep the drop ship address (it shows ' + [sa.name, sa.address1, sa.postalCode].join(', ') + '); add it by hand on the order header and press Save and Continue');
    return [sa.name, sa.address1, sa.city, sa.state, sa.postalCode].filter(Boolean).join(', ') + (norm(city) !== norm(a.city) ? ' (Envoy names the town ' + city + ' from the zip; the order says ' + a.city + ')' : '');
  }

  // ---------- the run, resumable by page ----------
  async function run(job) {
    job.done = job.done || [];
    const show = (now, tone) => banner(job.done.map((d) => '✓ ' + esc(d)).concat(now ? [now] : []), tone);
    const beat = setInterval(() => { job.beat = Date.now(); save(job); }, 2000);
    const finish = async () => { clearInterval(beat); await chrome.storage.local.remove('rhPrepJob'); };
    const go = async (url) => { clearInterval(beat); job.owner = ''; job.beat = 0; await save(job); location.href = url; };
    try {
      if (job.step === 'start') {
        if (job.international || !job.address) throw new Error(job.international ? 'This order ships outside the US. Envoy drop ships to North America only and this account\'s own ship-to is a placeholder, so order it by hand' : 'The order has no shipping address to drop ship to');
        await sleep(1500);
        if ((await account()) !== ACCOUNT) {
          if (job.switched) throw new Error('Envoy is not on account ' + ACCOUNT + ' THERUNHOUSE.COM. Use Switch Account, then press Draft again');
          job.switched = true;
          await go('/envoy/catalogs?a=E&ac=' + ACCOUNT);
          return;
        }
        const c = await cart();
        if ((c.products || []).length) throw new Error('The ' + BRAND.name + ' cart already holds ' + c.products.length + ' item(s). Order or empty them first, then press Draft again');
        show('Checking ' + BRAND.name + '\'s stock...');
        const r = await fillCart(job);
        job.missing = r.missing; job.products = r.products;
        if (!r.products.length) throw new Error('Nothing could be added: ' + r.missing.join('; '));
        await putCart({ ...c, products: r.products });
        const after = await cart();
        if (units(after.products) !== units(r.products)) throw new Error('Envoy shows ' + units(after.products) + ' pair(s) in the cart, expected ' + units(r.products));
        job.done.push('Cart: ' + r.added.join(', '));
        job.before = ((await call('GET', '/api/b2b/orders')) || []).map((o) => o.code || o._id);
        job.step = 'draft';
        await save(job);
        show('Creating the order draft...');
        await createDraft(job.po);
      }
      if (job.step === 'draft') {
        const id = (await waitFor(() => /^\/envoy\/orders\/([0-9a-f-]{36})/.exec(location.pathname), 25000, 'the new order draft'))[1];
        if ((job.before || []).includes(id)) throw new Error('Envoy opened an existing draft, not a new one; nothing more was changed');
        job.orderId = id;
        // "Clear Cart?" is answered No: the cart is emptied below, and only
        // once the draft is known to hold every pair.
        const no = await waitFor(() => { const m = box(/clear your cart/i); return m && control(m, /^No$/); }, 8000, 'the Clear Cart question').catch(() => null);
        if (no) { safeClick(no, 'No'); await sleep(800); }
        const o = await order(id);
        if (o.customerCode !== ACCOUNT || o.status !== 'DRAFT') throw new Error('The new draft is not a ' + ACCOUNT + ' draft; check it by hand');
        if (!sameItems(o, job.products)) throw new Error('The draft does not hold exactly the pairs from the cart; check it by hand (the cart was left as it is)');
        const s = (o.shipments || [])[0] || {};
        job.done.push('Order draft ' + o.orderName + ' (PO ' + s.po + ')');
        const c = await cart();
        await putCart({ ...c, products: [] });
        job.shipment = s.code;
        job.step = 'address';
        await go('/envoy/orders/' + id + '/details?shipment=' + s.code);
        return;
      }
      if (job.step === 'address' && location.pathname.includes('/details')) {
        show('Adding the drop ship address...');
        job.done.push('Drop ship to ' + await dropShip(job));
        await finish();
        banner(job.done.map((d) => '✓ ' + esc(d)).concat([
          job.missing.length ? '<b style="color:#f2c14e">Not added: ' + esc(job.missing.join('; ')) + '. Add by hand or tell the customer.</b>' : '',
          '<b>Ready for you.</b> Check the shoes, sizes, drop ship address and PO, then Review and submit it yourself. Nothing has been submitted.',
        ].filter(Boolean)), job.missing.length ? 'bad' : 'ok');
        return;
      }
      clearInterval(beat);
    } catch (e) {
      await finish();
      banner(job.done.map((d) => '✓ ' + esc(d)).concat(['<b>Stopped:</b> ' + esc(e.message) + '. Nothing was submitted; finish this one by hand.']), 'bad');
    }
  }

  let running = false;
  async function check() {
    if (running) return;
    const { rhPrepJob: job } = await chrome.storage.local.get('rhPrepJob');
    if (!job || job.supplier !== BRAND.key) return;
    if (Date.now() - job.at > MAX_AGE) { await chrome.storage.local.remove('rhPrepJob'); banner(['A draft request from more than 15 minutes ago was ignored. Press Draft in ' + BRAND.name + ' again.'], 'bad'); return; }
    if (job.state === 'pending') {
      running = true;
      const j = { ...job, state: 'running', owner: ME, beat: Date.now(), step: 'start', done: [] };
      await save(j);
      await run(j);
      running = false;
      return;
    }
    if (job.state === 'running' && (job.owner === ME || !job.owner || Date.now() - (job.beat || 0) > 20000)) {
      running = true;
      job.owner = ME; job.beat = Date.now(); await save(job);
      await run(job);
      running = false;
    } else if (job.state === 'running') {
      setTimeout(check, 21000);
    }
  }
  // Envoy changes page without reloading, so watch the address too.
  let last = location.href;
  setInterval(() => { if (location.href !== last) { last = location.href; check(); } }, 1000);
  check();
})();
