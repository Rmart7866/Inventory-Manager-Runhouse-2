// altra.js, The Run House order prep, on Altra's B2B (b2b.altrarunning.com).
// Altra runs on Elastic Suite, the SAME platform as New Balance (the same
// /api/customers, /api/catalogs, /api/orders and /api/documents answers), so
// this is newbalance.js with Altra's account, catalog and SKU. Built
// 2026-12-10 from Altra's own submitted drop ships, read only:
//
//   1. the login must be on Altra's one account, The Run House Store, and the
//      order must have a US address. Unlike New Balance there is no TEAM
//      account to land on by mistake, so the rule is simply "exactly one
//      account, and it is the store";
//   2. a NEW order in the "Fall 26 (US)" catalog, which is where staff placed
//      every Altra drop ship from 2026-09-23 to 2026-12-05 (PO
//      "<order>-<Lastname>"). It must open empty;
//   3. per style and colour: search the style, open that product's Quantity
//      Entry window, find the colour's block by its code, and type each pair
//      into the box under its size heading, then Save. A size with no box, or
//      more than Altra can ship today (the box's max), is listed for a person,
//      never guessed. NOT New Balance's keyed grid: Altra has none;
//   4. Proceed to Checkout twice, which saves the order as a DRAFT;
//   5. Drop Ship Address, Add: the customer's name and address, Save (and
//      Save again when Elastic says it could not match the address);
//   6. the PO into PO#, then Menu, Save;
//   7. the draft is read back from Altra and must hold exactly these pairs,
//      this PO and this address;
//   8. STOP. Place Order is a person's.
//
// The catalog is a SEASON. When Altra moves drop ships to the next one (Spring
// 27, say), CATALOG and CATALOG_KEY change together, and until then any style
// not in Fall 26 is reported as missing rather than looked for elsewhere.
//
// The page steps below are New Balance's, which were each run in code on a
// test draft before that drafter shipped. Altra's screens are the same app,
// but the first real Altra draft is still the first time THIS file has driven
// them, so it stops on anything unexpected and says which step.
//
// House style: no em dashes. Use commas, periods, or the word "to".
(function () {
  const P = window.RHPrep;
  const { sleep, waitFor, esc, banner, FORBIDDEN } = P;
  const STORE = /RUN HOUSE STORE/i;
  const CATALOG = 'Fall 26 (US)';
  const CATALOG_KEY = 'AL_US_F26';
  const NAME_MAX = 35;
  const MAX_AGE = 15 * 60 * 1000;
  const ME = Math.random().toString(36).slice(2);
  const save = (job) => chrome.storage.local.set({ rhPrepJob: job });
  const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const zip5 = (z) => String(z || '').replace(/[^0-9]/g, '').slice(0, 5);
  const shown = (el) => { if (!el || !el.getClientRects().length) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none'; };

  // A dijit control wants the whole pointer and mouse sequence. Same guard as
  // safeClick: nothing whose text reads like Place Order is ever pressed.
  function press(el, what) {
    if (!el) throw new Error('Could not find ' + what);
    const text = ((el.innerText || el.textContent || el.value || '') + ' ' + (el.getAttribute && el.getAttribute('aria-label') || '')).trim();
    if (FORBIDDEN.test(text)) throw new Error('Refused to press "' + text + '": the draft tool never places an order');
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      el.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, { ...o, pointerType: 'mouse', pointerId: 1, isPrimary: true }) : new MouseEvent(t, o));
    }
  }
  const button = (root, re) => [...(root || document).querySelectorAll('[role=button], button, a')].filter(shown).find((b) => re.test((b.innerText || b.value || '').trim())) || null;
  // A dijit text box: the native setter, then the events dijit reads. NOT
  // execCommand, which appended to the old value on New Balance's test draft.
  async function dset(el, v) {
    el.dispatchEvent(new FocusEvent('focus')); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v == null ? '' : String(v));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await sleep(150);
  }
  // The grid's quantity box (a React input): native setter plus input/change.
  function setQty(el, n) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(n));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur')); el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  }
  const header = () => {
    const t = (document.body.innerText || '').replace(/\s+/g, ' ');
    const m = /Elastic Order\s*(?:•\s*(\d+))?/.exec(t), u = /(\d+)\s*Units?\s*\/\s*\$[\d,.]+/.exec(t);
    return { open: !!m, number: (m && m[1]) || null, units: u ? +u[1] : null, inCatalog: t.includes(CATALOG + ' •') };
  };
  async function api(path) {
    const r = await fetch(path, { credentials: 'include', headers: { Accept: 'application/json' } });
    if (r.status === 401) throw new Error('Altra says you are logged out. Log in to b2b.altrarunning.com in this Chrome, then press Draft again');
    if (!r.ok) throw new Error('Altra answered ' + r.status + ' for ' + path.split('?')[0]);
    return r.json();
  }
  async function menu(item) {
    press(document.querySelector('[data-testid="nav-menu-btn"]'), 'the Menu');
    const mi = await waitFor(() => [...document.querySelectorAll('.dijitMenuItem')].filter(shown).find((e) => (e.innerText || '').trim() === item), 5000, 'Menu, ' + item);
    press(mi, 'Menu, ' + item);
  }

  // ---------- steps ----------
  async function newOrder() {
    // Inside an order the Menu has New Order; the home page has no Menu, and
    // its catalog list is the same place New Order goes (#explore,catalogList).
    if (shown(document.querySelector('[data-testid="nav-menu-btn"]'))) await menu('New Order');
    else location.hash = 'explore,catalogList';
    const tile = await waitFor(() => [...document.querySelectorAll('p, a, span, div')].filter(shown).find((e) => e.children.length === 0 && (e.innerText || '').trim() === CATALOG), 20000, 'the ' + CATALOG + ' catalog');
    tile.click();
    // Altra opens a catalog in View Catalog: product cards, each with its own
    // Quantity Entry link. There is NO grid of keyed size boxes, which is what
    // New Balance's drop ship catalog shows, and waiting for one is what timed
    // out on the first real Altra draft, 2026-12-10.
    await waitFor(() => document.querySelector('[data-testid^="quantity-entry-link-"]') && header().open, 25000, 'the ' + CATALOG + ' catalog to open');
    await sleep(1000);
    const h = header();
    if (h.number || h.units !== 0 || !h.inCatalog) throw new Error('Altra did not open a new, empty ' + CATALOG + ' order (it shows ' + (h.number ? 'order ' + h.number + ', ' : '') + h.units + ' units); nothing was changed');
  }

  // ---------- one style: its Quantity Entry window ----------
  // Measured on the live Fall 26 catalog, 2026-12-10, on W TORIN 9:
  //   - each card's link is [data-testid="quantity-entry-link-<style>"], so the
  //     right product is opened exactly even though the search is fuzzy
  //     ("AL0A85UJ" returns 29 results);
  //   - the window holds one block per colour, labelled by a <span> carrying
  //     just the colour code ("72C"); climbing from that span to the first
  //     ancestor with number inputs gives that colour's block and no other
  //     (14 boxes, 14 headings, only its own code);
  //   - each block has size headings "5.5 MED" ... "12 MED" and, under each, a
  //     number box whose max is what Altra can ship today. The boxes carry no
  //     key, so a box is tied to its heading by POSITION: same horizontal
  //     centre, which measured identical to the pixel (545, 607, 669 ...);
  //   - typing with the native setter registers (the window's unit counter
  //     moved 0 to 1), Save adds to the cart and Cancel leaves it untouched.
  // Position is the weakest link in this file, so the read back at the end
  // checks every stock key Altra actually saved against our SKUs: a pair typed
  // into the wrong box comes back as the wrong key and the run stops.
  const HEAD = /^\s*(\d{1,2}(?:\.5)?)\s*(MED|WIDE|M|W)\s*$/i;
  const cx = (e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2; };
  function colourBlock(code) {
    const sp = [...document.querySelectorAll('span')].find((e) => shown(e) && (e.textContent || '').trim() === code);
    let b = sp;
    while (b && b.querySelectorAll('input[type=number]').length === 0) b = b.parentElement;
    return b || null;
  }
  function boxFor(block, size, width) {
    const heads = [...block.querySelectorAll('div')].filter((e) => shown(e) && HEAD.test(e.textContent || '') && ![...e.children].some((c) => HEAD.test(c.textContent || '')));
    const head = heads.find((e) => { const m = HEAD.exec(e.textContent); return Number(m[1]) === size && m[2][0].toUpperCase() === width; });
    if (!head) return null;
    const x = cx(head);
    const near = [...block.querySelectorAll('input[type=number]')].filter((i) => shown(i) && Math.abs(cx(i) - x) < 8);
    return near.length === 1 ? near[0] : null;
  }
  const modalButton = (re) => [...document.querySelectorAll('button')].filter(shown).find((b) => re.test((b.innerText || '').trim())) || null;

  async function addStyle(g) {
    const s = await waitFor(() => { const i = document.getElementById('keyword'); return shown(i) ? i : null; }, 10000, 'Search Products');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, g.style);
    s.dispatchEvent(new Event('input', { bubbles: true }));
    s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    s.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    const missing = [], added = [];
    const named = (p) => (g.title || g.prefix) + ' ' + p.size + (p.width === 'W' ? ' Wide' : '');
    const link = await waitFor(() => document.querySelector('[data-testid="quantity-entry-link-' + g.style + '"]'), 15000, g.style + ' in ' + CATALOG).catch(() => null);
    if (!link) { for (const p of g.pairs) missing.push(named(p) + ' (not in the ' + CATALOG + ' catalog)'); return { missing, added }; }
    const unitsBefore = header().units;
    press(link, 'Quantity Entry for ' + g.style);
    const block = await waitFor(() => modalButton(/^Cancel$/) && colourBlock(g.colour), 15000, 'colour ' + g.colour + ' in the Quantity Entry window').catch(() => null);
    if (!block) {
      for (const p of g.pairs) missing.push(named(p) + ' (colour ' + g.colour + ' is not in ' + CATALOG + ')');
      const c = modalButton(/^Cancel$/); if (c) { press(c, 'Cancel'); await sleep(800); }
      return { missing, added };
    }
    await sleep(500);
    for (const p of g.pairs) {
      const label = named(p);
      const el = boxFor(block, p.size, p.width);
      if (!el) { missing.push(label + ' (no box: not sold in that size or width)'); continue; }
      const have = Number(el.max || 0);
      if (have < p.qty) { missing.push(label + ' (Altra has ' + have + ' today)'); continue; }
      setQty(el, p.qty);
      await sleep(400);
      if (String(el.value) !== String(p.qty)) { missing.push(label + ' (the box would not take ' + p.qty + ')'); continue; }
      added.push({ key: p.key, qty: p.qty, label: label + (p.qty > 1 ? ' x' + p.qty : '') });
    }
    if (!added.length) { press(modalButton(/^Cancel$/), 'Cancel'); await sleep(800); return { missing, added }; }
    press(modalButton(/^Save$/), 'Save');
    const want = (unitsBefore || 0) + added.reduce((t, x) => t + x.qty, 0);
    await waitFor(() => !modalButton(/^Cancel$/) && header().units === want, 10000, 'the cart to show ' + want + ' unit(s) after ' + g.style);
    return { missing, added };
  }

  async function toCheckout() {
    // Altra's catalog page has NO Proceed to Checkout (New Balance's does,
    // which is what timed out on the second real draft, 2026-12-10). The Cart
    // button in the header opens the overview, #builder,cart,overview, and
    // Proceed to Checkout is there. Measured on an unsaved order, nothing saved.
    press(await waitFor(() => { const c = document.querySelector('[data-testid="nav-cart-btn"]'); return shown(c) ? c : null; }, 10000, 'the Cart button'), 'the Cart button');
    await waitFor(() => /cart,overview/.test(location.hash), 15000, 'the order overview');
    await sleep(1000);
    press(await waitFor(() => button(document, /^Proceed to Checkout$/), 10000, 'Proceed to Checkout on the overview'), 'Proceed to Checkout');
    await waitFor(() => /cart,checkout/.test(location.hash) && document.querySelector('input[id$="_poNumber_input"]'), 20000, 'the checkout page');
    await sleep(1200);
    const got = button(document, /^GOT IT!?$/i);
    if (got) { press(got, 'Got it'); await sleep(600); }
  }

  async function dropShip(a) {
    press(await waitFor(() => button(document, /^Add$/), 10000, 'Drop Ship Address, Add'), 'Drop Ship Address, Add');
    const dlg = await waitFor(() => { const d = document.querySelector('.modalDropShip'); return shown(d) && d.querySelector('input[name="name"]') ? d : null; }, 8000, 'the Shipping Address form');
    await sleep(500);
    const want = {
      name: [a.firstName, a.lastName].filter(Boolean).join(' ').slice(0, NAME_MAX),
      address1: a.street1 || '', address2: a.street2 || '', city: a.city || '', zip: zip5(a.zip),
    };
    const f = (n) => dlg.querySelector('input[name="' + n + '"]');
    for (const [k, v] of Object.entries(want)) { if (!f(k)) throw new Error('Could not find the ' + k + ' box'); await dset(f(k), v); }
    const wrong = Object.entries(want).filter(([k, v]) => f(k).value !== v).map(([k]) => k);
    if (wrong.length) throw new Error('The address form would not keep ' + wrong.join(', ') + '; fill it by hand');
    const stateName = P.US_STATES[String(a.state || '').toUpperCase()];
    if (!stateName) throw new Error('Unknown state "' + a.state + '"; pick it by hand');
    const sel = dlg.querySelector('[id$="_state"]');
    const holder = (sel && (sel.closest('table') || sel.parentElement)) || dlg;
    press(sel, 'the State picker');
    const item = await waitFor(() => [...document.querySelectorAll('.dijitMenuItem')].filter((e) => shown(e) && !e.closest('.dijitSelect')).find((e) => (e.innerText || '').trim() === stateName), 5000, stateName + ' in the State list');
    item.scrollIntoView({ block: 'center' });
    await sleep(200);
    press(item, stateName);
    await waitFor(() => (holder.innerText || '').includes(stateName), 4000, 'the State to read ' + stateName);
    const saveBtn = () => [...dlg.querySelectorAll('[role=button].dijitButtonContents')].filter(shown).find((e) => /^Save$/.test(e.innerText.trim()));
    press(saveBtn(), 'Save');
    await sleep(2000);
    let unverified = false;
    // Elastic's own words for an address it cannot match: "If the above
    // address is confirmed, please click Save to continue." The address is the
    // customer's own from the order, so it is confirmed, and noted.
    if (shown(dlg) && /could not find a match/i.test(dlg.innerText)) { unverified = true; press(saveBtn(), 'Save'); await sleep(2000); }
    if (shown(dlg)) throw new Error('The Shipping Address form did not close; check the fields and press Save by hand');
    return { want, unverified };
  }

  async function findDraft(po, before) {
    for (let i = 0; i < 10; i++) {
      const os = ((await api('/api/orders')).orders || []).filter((o) => !before.includes(o._id) && o.state === 'draft' && o.catalog_name === CATALOG);
      const hit = os.find((o) => (o.po_numbers || []).includes(po)) || (os.length === 1 ? os[0] : null);
      if (hit) return hit._id;
      await sleep(1500);
    }
    throw new Error('Could not find the new draft in Orders; check Orders for ' + po);
  }

  function sameItems(doc, added) {
    const got = new Map();
    for (const pg of doc.pages || []) for (const pp of pg.page_products || []) for (const it of pp.page_items || []) if (it.quantity > 0) got.set(it.stock_item_key, (got.get(it.stock_item_key) || 0) + it.quantity);
    const want = new Map(added.map((x) => [x.key, x.qty]));
    return got.size === want.size && [...want].every(([k, q]) => got.get(k) === q);
  }

  // ---------- the run: one page, Elastic never reloads between steps ----------
  async function run(job) {
    job.done = [];
    const show = (now, tone) => banner(job.done.map((d) => '✓ ' + esc(d)).concat(now ? [now] : []), tone);
    const beat = setInterval(() => { job.beat = Date.now(); save(job); }, 2000);
    const finish = async () => { clearInterval(beat); await chrome.storage.local.remove('rhPrepJob'); };
    try {
      if (job.international || !job.address) throw new Error(job.international ? 'This order ships outside the US. Drop ships here are domestic only, so order it by hand' : 'The order has no shipping address to drop ship to');
      const groups = P.altraGroups(job.lines);
      await sleep(1500);
      const accts = (await api('/api/customers')).results || [];
      if (accts.length !== 1 || !STORE.test(accts[0].name || '')) throw new Error('This Altra login shows ' + (accts.map((c) => c.name).join(', ') || 'no account') + ', not The Run House Store alone; nothing was changed');
      const account = accts[0].number;
      const before = ((await api('/api/orders')).orders || []).map((o) => o._id);
      show('Starting a new ' + esc(CATALOG) + ' order...');
      await newOrder();
      const missing = [], added = [];
      for (const g of groups) {
        show('Adding ' + esc(g.title || g.prefix) + '...');
        const r = await addStyle(g);
        missing.push(...r.missing); added.push(...r.added);
      }
      if (!added.length) throw new Error('Nothing could be added: ' + missing.join('; ') + '. The empty order was not saved');
      const want = added.reduce((t, x) => t + x.qty, 0);
      await sleep(1000);
      if (header().units !== want) throw new Error('The cart shows ' + header().units + ' unit(s), expected ' + want + '; nothing was saved, check the grid by hand');
      job.done.push('Items: ' + added.map((x) => x.label).join(', '));
      show('Saving the draft...');
      await toCheckout();
      show('Adding the drop ship address...');
      const ds = await dropShip(job.address);
      const po = await waitFor(() => document.querySelector('input[id$="_poNumber_input"]'), 8000, 'the PO# box');
      await dset(po, job.po);
      if (po.value !== job.po) throw new Error('The PO# box would not keep ' + job.po + '; type it by hand and use Menu, Save');
      await menu('Save');
      await sleep(3000);
      // Read back from Altra, never trusted from the page.
      const id = await findDraft(job.po, before);
      const doc = await api('/api/documents/' + id);
      const pg = (doc.pages || [])[0] || {}, sa = pg.drop_ship_address || {};
      const bad = [];
      if (doc.state !== 'draft') bad.push('state ' + doc.state);
      if (doc.catalog_key !== CATALOG_KEY || String(doc.customer) !== String(account)) bad.push('catalog or account');
      if ((doc.pages || []).length !== 1) bad.push((doc.pages || []).length + ' shipments');
      if (pg.purchase_order !== job.po) bad.push('PO "' + pg.purchase_order + '"');
      if (norm(sa.name) !== norm(ds.want.name) || norm(sa.address1) !== norm(ds.want.address1) || zip5(sa.zip) !== ds.want.zip) bad.push('drop ship address');
      if (!sameItems(doc, added)) bad.push('the pairs');
      if (bad.length) throw new Error('Order ' + (doc.number || '') + ' was saved but Altra shows a different ' + bad.join(', ') + '; check it by hand');
      job.done.push('Draft ' + doc.number + ', PO ' + pg.purchase_order);
      job.done.push('Drop ship to ' + [sa.name, sa.address1, sa.address2, sa.city, sa.state, sa.zip].filter(Boolean).join(', ') + (ds.unverified ? ' (Altra could not match this address and kept it as the order has it)' : ''));
      await finish();
      banner(job.done.map((d) => '✓ ' + esc(d)).concat([
        missing.length ? '<b style="color:#f2c14e">Not added: ' + esc(missing.join('; ')) + '. Add by hand or tell the customer.</b>' : '',
        '<b>Ready for you.</b> Check the shoes, sizes, drop ship address and PO, then press Place Order yourself. Nothing has been placed.',
      ].filter(Boolean)), missing.length || ds.unverified ? 'bad' : 'ok');
    } catch (e) {
      await finish();
      banner(job.done.map((d) => '✓ ' + esc(d)).concat(['<b>Stopped:</b> ' + esc(e.message) + '. Nothing was placed; finish this one by hand.']), 'bad');
    }
  }

  let running = false;
  async function check() {
    if (running) return;
    const { rhPrepJob: job } = await chrome.storage.local.get('rhPrepJob');
    if (!job || job.supplier !== 'altra') return;
    if (Date.now() - job.at > MAX_AGE) { await chrome.storage.local.remove('rhPrepJob'); banner(['A draft request from more than 15 minutes ago was ignored. Press Draft in Altra again.'], 'bad'); return; }
    if (job.state === 'pending') {
      running = true;
      const j = { ...job, state: 'running', owner: ME, beat: Date.now() };
      await save(j);
      await run(j);
      running = false;
    } else if (job.state === 'running' && job.owner !== ME && Date.now() - (job.beat || 0) > 20000) {
      // The page reloaded mid run. Elastic keeps no step to resume from, so
      // say so rather than start a second order.
      await chrome.storage.local.remove('rhPrepJob');
      banner(['<b>Stopped:</b> the Altra page reloaded during the draft. Check Menu, Orders for a part-made draft before pressing Draft again. Nothing was placed.'], 'bad');
    }
  }
  // On page load only, like the other suppliers: the background opens (or
  // reloads) this tab for a new job, so a job is never picked up mid page.
  check();
})();
