// Late orders page. One rule for every brand: an order waiting longer than
// the "Late after" number of days is late. The Worker
// (worker/src/late-orders.js) reads Shopify live; chase notes are stored
// there too, so everyone sees who already asked the rep.
//
// House style: no em dashes. Use commas, periods, or the word "to".
var LO = {
    st: { rows: null, filter: 'late', brand: '', open: null, at: null, prepExt: false },
    LIMITS: [3, 4, 5, 7, 10, 14],
    $: function (id) { return document.getElementById(id); },
    esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },
    H: function () { return { Authorization: 'Bearer ' + CatalogClient.CATALOG_TOKEN, 'X-Write-Secret': CatalogClient.writeSecret(), 'Content-Type': 'application/json' }; },
    get: function (k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    limit: function () { var n = +LO.get('rhLateDays', '5'); return LO.LIMITS.indexOf(n) >= 0 ? n : 5; },
    me: function () { return LO.get('rhStaffName', ''); },

    init: function () {
        LO.$('gate-form').addEventListener('submit', function (e) { e.preventDefault(); CatalogClient.setWriteSecret(LO.$('gate-in').value); LO.load(); });
        LO.$('limit').innerHTML = LO.LIMITS.map(function (n) { return '<option value="' + n + '"' + (n === LO.limit() ? ' selected' : '') + '>' + n + ' days</option>'; }).join('');
        LO.$('limit').onchange = function () { LO.set('rhLateDays', this.value); LO.draw(); };
        LO.$('brand').onchange = function () { LO.st.brand = this.value; LO.draw(); };
        LO.$('refresh').onclick = function () { LO.load(); };
        LO.$('copy').onclick = LO.copy;
        // The Run House Order Prep extension says hello when it is installed
        // (extensions/order-prep). Ask, in case it loaded before this page.
        window.addEventListener('message', LO.onExt);
        window.postMessage({ source: 'rh-staff', type: 'ping' }, location.origin);
        LO.load();
        // Keeps itself current on a screen left open, without a refresh.
        setInterval(function () { if (!document.hidden && LO.st.rows && !LO.st.open) LO.load(true); }, 5 * 60000);
    },

    load: function (quiet) {
        if (!CatalogClient.hasWriteSecret()) return LO.gate('');
        if (!quiet) { LO.$('asof').textContent = 'Loading...'; LO.$('refresh').disabled = true; }
        fetch(CatalogClient._writeBase() + '/orders/late', { headers: LO.H() })
            .then(function (r) { return r.json().then(function (j) { j.__status = r.status; return j; }); })
            .then(function (j) {
                LO.$('refresh').disabled = false;
                if (j.__status === 401 || j.__status === 403) return LO.gate('That write secret was not accepted.');
                LO.$('gate').classList.add('hidden'); LO.$('app').classList.remove('hidden');
                if (j.__status !== 200) { LO.$('out').innerHTML = '<div class="msg bad">' + LO.esc(j.error || ('HTTP ' + j.__status)) + '</div>'; LO.$('asof').textContent = ''; return; }
                LO.st.rows = j.rows; LO.st.at = j.at; LO.draw();
            }).catch(function (e) { LO.$('refresh').disabled = false; LO.gate('Could not reach the Worker: ' + e.message); });
    },

    gate: function (err) { LO.$('app').classList.add('hidden'); LO.$('gate').classList.remove('hidden'); LO.$('gate-err').textContent = err; LO.$('gate-in').focus(); },

    when: function (iso) { var d = new Date(iso); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); },
    isLate: function (r) { return r.days > LO.limit(); },
    // The store spells some brands two ways ("ON Running", "On Running"), so
    // a brand is its lower case name, shown in the spelling most rows use.
    key: function (b) { return String(b || '').trim().toLowerCase(); },
    names: function () {
        var c = {};
        LO.st.rows.forEach(function (r) { r.brands.forEach(function (b) { var k = LO.key(b); c[k] = c[k] || {}; c[k][b] = (c[k][b] || 0) + 1; }); });
        var out = {};
        Object.keys(c).forEach(function (k) { out[k] = Object.keys(c[k]).sort(function (a, b) { return c[k][b] - c[k][a]; })[0]; });
        return out;
    },
    brandOf: function (r) {
        var n = LO.st.names || {}, seen = {};
        return r.brands.map(function (b) { return n[LO.key(b)] || b; }).filter(function (b) { return seen[b] ? false : (seen[b] = true); }).join(' + ') || 'Unknown brand';
    },

    // SUPPLIER STOCK. The Worker reads the dropship count on every waiting line,
    // which is the supplier's stock as of this morning's run. It only matters
    // until the order is placed with the supplier, so an ordered row shows none.
    atRisk: function (r) { return !r.ordered && !!r.stockFlag; },
    rank: function (r) { return !LO.atRisk(r) ? 2 : r.stockFlag === 'out' ? 0 : 1; },
    stockText: function (i) {
        if (!i.flag || !i.stock) return '';
        var waiting = i.stock.committed || 0;
        if (i.flag === 'out') return i.stock.onHand <= 0 ? 'Supplier out' : 'Supplier has ' + i.stock.onHand + ', ' + waiting + ' orders waiting';
        return 'Only ' + i.stock.onHand + ' left at supplier';
    },

    shown: function () {
        var list = LO.st.rows.filter(function (r) {
            var pass = LO.st.filter === 'all' || (LO.st.filter === 'notordered' ? !r.ordered : LO.st.filter === 'stock' ? LO.atRisk(r) : LO.isLate(r));
            return pass && (!LO.st.brand || r.brands.some(function (b) { return LO.key(b) === LO.st.brand; }));
        });
        // Order these first: a supplier about to run out goes to the top, then
        // the usual oldest first. Stable, so equal rows keep the Worker's order.
        return list.map(function (r, n) { return [r, n]; }).sort(function (a, b) { return LO.rank(a[0]) - LO.rank(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
    },

    draw: function () {
        var rows = LO.st.rows, late = rows.filter(LO.isLate);
        LO.$('n-late').textContent = late.length;
        LO.$('n-all').textContent = rows.length;
        LO.$('asof').textContent = 'Updated ' + new Date(LO.st.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
        var notOrdered = rows.filter(function (r) { return !r.ordered; });
        var risk = rows.filter(LO.atRisk);
        LO.$('filters').innerHTML = [['late', 'Late (' + late.length + ')'], ['stock', 'Low stock, order first (' + risk.length + ')'], ['notordered', 'Not ordered yet (' + notOrdered.length + ')'], ['all', 'All waiting (' + rows.length + ')']].map(function (f) {
            return '<button type="button" class="chip' + (LO.st.filter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '</button>';
        }).join('');
        LO.$('filters').querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { LO.st.filter = b.dataset.f; LO.draw(); }; });
        LO.st.names = LO.names();
        var brands = {};
        rows.forEach(function (r) { var ks = {}; r.brands.forEach(function (b) { ks[LO.key(b)] = 1; }); Object.keys(ks).forEach(function (k) { brands[k] = (brands[k] || 0) + 1; }); });
        LO.$('brand').innerHTML = '<option value="">All brands</option>' + Object.keys(brands).sort(function (a, b) { return LO.st.names[a].localeCompare(LO.st.names[b]); }).map(function (k) {
            return '<option value="' + LO.esc(k) + '"' + (LO.st.brand === k ? ' selected' : '') + '>' + LO.esc(LO.st.names[k]) + ' (' + brands[k] + ')</option>';
        }).join('');

        var list = LO.shown();
        LO.$('copy').disabled = !list.length;
        if (!list.length) {
            LO.$('out').innerHTML = '<div class="msg">' + (LO.st.filter === 'stock' ? 'No unordered order is waiting on a supplier that is low or out.' : LO.st.filter === 'late' ? 'Nothing late. Every dropship order has been waiting ' + LO.limit() + ' days or less.' : 'Nothing waiting on a supplier.') + '</div>';
            return;
        }
        LO.$('out').innerHTML = list.map(LO.rowHtml).join('');
        LO.wire();
    },

    rowHtml: function (r) {
        var late = LO.isLate(r), m = r.mail, c = r.chase;
        var mail = !m ? '<span class="sub">No shipping email yet</span>'
            : m.st === 'review' ? '<span class="held">Shipping email held for a person: ' + LO.esc(m.r) + '</span> <a href="tracking.html">Open</a>'
            : m.st === 'skip' ? '<span class="sub">International: tracking to the store ' + LO.esc(m.t) + '</span>'
            : '<span class="seen">Shipping email seen ' + LO.esc(LO.when(m.at)) + ': ' + LO.esc(m.t) + '</span>';
        var open = LO.st.open === r.id, risk = LO.atRisk(r);
        return '<div class="row' + (late ? ' late' : '') + (risk ? ' stock-' + r.stockFlag : '') + '" data-id="' + LO.esc(r.id) + '">' +
            '<div class="days"><b>' + r.days + '</b><span>' + (r.days === 1 ? 'day' : 'days') + '</span></div>' +
            '<div>' +
              '<div class="head"><a href="https://admin.shopify.com/store/therunhouse/orders/' + LO.esc(r.id) + '" target="_blank" rel="noopener"><b>' + LO.esc(r.name) + '</b></a>' +
                '<span class="brand">' + LO.esc(LO.brandOf(r)) + '</span>' +
                '<span class="po">PO ' + LO.esc(r.po) + '</span> <button type="button" class="chip small" data-copy="' + LO.esc(r.po) + '">Copy</button>' +
                '<span class="sub">ordered ' + LO.esc(LO.when(r.at)) + '</span>' +
                (r.ordered ? '<span class="mark ok" title="' + LO.esc('Comment: ' + r.ordered.text) + '">✓ Ordered with supplier ' + LO.esc(LO.when(r.ordered.at)) + '</span>' : '<span class="mark no">Not ordered yet</span>') +
                (risk ? '<span class="mark ' + r.stockFlag + '" title="Supplier stock from this morning\'s stock run. Place this order first.">' + (r.stockFlag === 'out' ? '⚠ Supplier out, check before ordering' : '⚠ Low stock, order first') + '</span>' : '') +
                (r.country && r.country !== 'US' ? '<span class="mark intl" title="International orders ship to the store first">International · ' + LO.esc(r.country) + '</span>' : '') + '</div>' +
              '<ul class="items">' + r.items.map(function (i) { var t = r.ordered ? '' : LO.stockText(i); return '<li>' + LO.esc(i.title) + (i.variant ? ' / ' + LO.esc(i.variant) : '') + (i.qty > 1 ? ' ×' + i.qty : '') + (t ? '<span class="stk ' + i.flag + '">' + LO.esc(t) + '</span>' : '') + '</li>'; }).join('') + '</ul>' +
              '<div class="info">' + mail + '</div>' +
              (c ? '<div class="note">' + LO.esc(c.note) + '<div class="who">' + LO.esc(c.by || 'Someone') + ', ' + LO.esc(LO.when(c.at)) + (c.n > 1 ? ' · ' + c.n + ' notes' : '') + '</div></div>' : '') +
              (open ? '<div class="add"><textarea id="note-in" rows="2" placeholder="What did you do or hear? e.g. Emailed HOKA rep, backorder, ships 11/20"></textarea>' +
                (LO.me() ? '' : '<input id="name-in" placeholder="Your name">') +
                '<div class="btns"><button type="button" class="chip on" id="note-save">Save note</button><button type="button" class="chip" id="note-cancel">Cancel</button></div></div>' : '') +
            '</div>' +
            '<div class="act">' + (open ? '' : '<button type="button" class="chip" data-note="' + LO.esc(r.id) + '">Add note</button>') +
              LO.SUPPLIERS.filter(function (s) { return r.brands.some(function (b) { return s.is(LO.key(b)); }); }).map(function (s) {
                  return '<button type="button" class="chip" style="margin-top:6px;display:block" data-prep="' + LO.esc(r.id) + '" data-supplier="' + s.key + '" title="Opens ' + s.name + ' with this order\'s ' + s.name + ' items, the ship-to address and the PO filled in. You check it and submit it yourself.">Draft in ' + s.name + '</button>';
              }).join('') + '</div>' +
        '</div>';
    },

    wire: function () {
        var out = LO.$('out');
        out.querySelectorAll('[data-copy]').forEach(function (b) { b.onclick = function () { LO.clip(b.dataset.copy, 'Copied PO ' + b.dataset.copy); }; });
        out.querySelectorAll('[data-note]').forEach(function (b) { b.onclick = function () { LO.st.open = b.dataset.note; LO.draw(); var t = LO.$('note-in'); if (t) t.focus(); }; });
        out.querySelectorAll('[data-prep]').forEach(function (b) { b.onclick = function () { LO.prep(b); }; });
        var cancel = LO.$('note-cancel'); if (cancel) cancel.onclick = function () { LO.st.open = null; LO.draw(); };
        var save = LO.$('note-save'); if (save) save.onclick = LO.saveNote;
    },

    saveNote: function () {
        var note = LO.$('note-in').value.trim();
        if (!note) { LO.$('note-in').focus(); return; }
        var nameIn = LO.$('name-in');
        if (nameIn && nameIn.value.trim()) LO.set('rhStaffName', nameIn.value.trim());
        var id = LO.st.open, btn = LO.$('note-save');
        btn.disabled = true; btn.textContent = 'Saving...';
        fetch(CatalogClient._writeBase() + '/orders/late/chase', { method: 'POST', headers: LO.H(), body: JSON.stringify({ id: id, note: note, by: LO.me() }) })
            .then(function (r) { return r.json(); })
            .then(function (j) {
                if (j.error) { btn.disabled = false; btn.textContent = 'Save note'; LO.toast('Not saved: ' + j.error); return; }
                var r = LO.st.rows.filter(function (x) { return x.id === id; })[0], n = j.notes[0];
                if (r) r.chase = { note: n.note, by: n.by, at: n.at, n: j.notes.length };
                LO.st.open = null; LO.draw(); LO.toast('Note saved');
            })
            .catch(function (e) { btn.disabled = false; btn.textContent = 'Save note'; LO.toast('Not saved: ' + e.message); });
    },

    // ---------- Prep in HOKA / ON ----------
    // Which order lines each supplier takes, and how each finds a shoe: HOKA
    // by UPC (its spreadsheet upload), ON by its EAN or by article code and
    // size from our SKU (its quantity grid).
    SUPPLIERS: [
        { key: 'hoka', name: 'HOKA', is: function (k) { return k === 'hoka'; }, findable: function (l) { return /^\d{8,14}$/.test(l.upc); }, why: 'has no UPC in Shopify' },
        { key: 'on', name: 'ON', is: function (k) { return k === 'on running' || k === 'on'; }, findable: function (l) { return /^\d{13}$/.test(l.upc) || /^ON-[0-9A-Z]{11}-/i.test(l.sku || ''); }, why: 'has neither an ON barcode nor an ON SKU in Shopify' },
        // Brooks by style, colour, size and width read off our SKU (brooks.js).
        // ASICS by style, colour and size read off our SKU (asics.js, 2026-11-27).
        { key: 'asics', name: 'ASICS', is: function (k) { return k === 'asics'; }, findable: function (l) { return /^\d{4}[A-Z]\d{3}-\d{3}-\d{1,2}?(55)?(-([A-Z]|\dE))?$/i.test(String(l.sku || '').trim()); }, why: 'has no ASICS SKU in Shopify' },
        // Saucony by UPC, with the style-colour off our SKU (saucony.js, 2026-11-29).
        { key: 'saucony', name: 'Saucony', is: function (k) { return k === 'saucony'; }, findable: function (l) { return /^S\d{5,6}-\d{2,4}(-|$)/i.test(String(l.sku || '').trim()) && /^\d{8,14}$/.test(String(l.upc || '')); }, why: 'has no Saucony SKU and UPC in Shopify' },
        // Merrell the same way on its own Envoy, our SKU being its product code then the size (2026-11-30).
        { key: 'merrell', name: 'Merrell', is: function (k) { return k === 'merrell'; }, findable: function (l) { return /^J\d{6}(\d{2})?[A-Z]{0,2}-\d/i.test(String(l.sku || '').trim()) && /^\d{8,14}$/.test(String(l.upc || '')); }, why: 'has no Merrell SKU and UPC in Shopify' },
        // New Balance by its own size key, which our SKU is (newbalance.js, 2026-12-01).
        { key: 'newbalance', name: 'New Balance', is: function (k) { return k === 'new balance'; }, findable: function (l) { return /^[A-Z0-9]{5,9}\s+[A-Z0-9]{1,3}\s+[0-9]{2,4}$/i.test(String(l.sku || '').trim()); }, why: 'has no New Balance size SKU in Shopify' },
        // Altra by its own stock key, which our SKU is (altra.js, 2026-12-10).
        { key: 'altra', name: 'Altra', is: function (k) { return k === 'altra' || k === 'altra running'; }, findable: function (l) { return /^AL[0-9A-Z]{6}[0-9A-Z]{3}1\d{3}00[MW]$/i.test(String(l.sku || '').trim()); }, why: 'has no Altra stock key SKU in Shopify' },
        // Puma by its own grid key, which our SKU is (puma.js, 2026-12-10).
        { key: 'puma', name: 'Puma', is: function (k) { return k === 'puma'; }, findable: function (l) { return /^\d{6}-\d{2}-[0-9A-Z.]{1,5}$/i.test(String(l.sku || '').trim()); }, why: 'has no Puma SKU in Shopify' },
        { key: 'brooks', name: 'Brooks', is: function (k) { return k === 'brooks' || k === 'brooks running'; }, findable: function (l) { return /^\d{6}\d*-\d{3}-\d+-[A-Z0-9]{1,2}$|^\d{6}\d[A-Z]\d{3}\.\d{3}$|^[23]\d{5}\d*-\d{3}-[A-Z0-9\/]*[A-Z][A-Z0-9\/]*$/i.test(String(l.sku || '').trim()); }, why: 'has no Brooks SKU in Shopify' },
    ],
    // Hands one order to the Run House Order Prep extension, which opens
    // HOKA's cart and fills items, address and PO, then stops for a person to
    // submit. Only the order's HOKA lines are sent.
    onExt: function (e) {
        if (e.source !== window || !e.data || e.data.source !== 'rh-order-prep') return;
        if (e.data.type === 'hello') LO.st.prepExt = true;
        if (e.data.type === 'ack' && LO._ack) LO._ack(e.data);
    },
    prep: function (b) {
        if (!LO.st.prepExt) { LO.toast('Install the Run House Order Draft extension first (extensions/order-prep in the repo).'); return; }
        var row = LO.st.rows.filter(function (x) { return x.id === b.dataset.prep; })[0];
        if (row && row.ordered && b.dataset.armed !== '1') {
            b.dataset.armed = '1'; b.textContent = 'Already ordered. Draft again?';
            LO.toast('This order already has its PO in a comment, so it was ordered. Press again only to order it a second time.');
            return;
        }
        b.disabled = true; var label = b.textContent; b.textContent = 'Drafting...';
        var restore = function () { b.disabled = false; b.textContent = label; };
        fetch(CatalogClient._writeBase() + '/orders/prep?id=' + encodeURIComponent(b.dataset.prep), { headers: LO.H() })
            .then(function (r) { return r.json(); })
            .then(function (p) {
                if (p.error) { restore(); LO.toast(p.error); return; }
                var sup = LO.SUPPLIERS.filter(function (s) { return s.key === (b.dataset.supplier || 'hoka'); })[0];
                var lines = p.lines.filter(function (l) { return sup.is(LO.key(l.vendor)); });
                var noUpc = lines.filter(function (l) { return !sup.findable(l); });
                if (!lines.length) { restore(); LO.toast('No open ' + sup.name + ' items on ' + p.name); return; }
                if (noUpc.length) { restore(); LO.toast(noUpc[0].title + ' ' + sup.why + ', so it cannot be drafted. Add it by hand.'); return; }
                var timer = setTimeout(function () { LO._ack = null; restore(); LO.toast('The extension did not answer. Reload this page and try again.'); }, 4000);
                LO._ack = function (a) {
                    clearTimeout(timer); LO._ack = null; restore();
                    LO.toast(a.ok ? 'Opening ' + sup.name + ' for ' + p.po + '. Check it, then submit it yourself.' : (a.error || 'The extension refused that order.'));
                };
                window.postMessage({ source: 'rh-staff', type: 'order-prep', job: {
                    supplier: sup.key, po: p.po, name: p.name, international: p.international, address: p.address,
                    lines: lines.map(function (l) { return { upc: l.upc, qty: l.qty, sku: l.sku, title: l.title, variant: l.variant }; }),
                } }, location.origin);
            })
            .catch(function (e) { restore(); LO.toast('Could not draft: ' + e.message); });
    },

    // The orders shown, as plain text for an email to the rep.
    copy: function () {
        var list = LO.shown();
        var text = list.map(function (r) {
            return 'PO ' + r.po + ' (' + r.name + ', ordered ' + LO.when(r.at) + ', ' + r.days + ' days)\n' +
                r.items.map(function (i) { return '  - ' + i.title + (i.variant ? ' / ' + i.variant : '') + (i.qty > 1 ? ' x' + i.qty : ''); }).join('\n');
        }).join('\n\n');
        LO.clip(text, 'Copied ' + list.length + ' order' + (list.length === 1 ? '' : 's'));
    },

    clip: function (text, ok) {
        var done = function () { LO.toast(ok); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () { LO.fallbackCopy(text); done(); });
        } else { LO.fallbackCopy(text); done(); }
    },
    fallbackCopy: function (text) {
        var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
        try { document.execCommand('copy'); } catch (e) { /* nothing more to try */ }
        document.body.removeChild(t);
    },
    toast: function (msg) {
        var t = LO.$('toast'); t.textContent = msg; t.classList.remove('hidden');
        clearTimeout(LO._t); LO._t = setTimeout(function () { t.classList.add('hidden'); }, 2200);
    },
};
LO.init();
