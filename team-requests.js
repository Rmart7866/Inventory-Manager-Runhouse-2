// team-requests.js, The Run House. The staff side of Build Your Team Store.
//
// Lists the requests customers file on the storefront (stored by the Worker,
// see worker/src/teamreq.js), and lets staff fix them before anything is
// made: change products and colours, set sizes and prices, replace a bad
// logo, drag the logo to where it should sit, then build the whole store as
// Shopify DRAFTS in one go.
//
// Three rules this page keeps:
//   - The customer's original is never edited. Staff edit a working copy,
//     and the Original tab always shows what was actually asked for.
//   - Saving is optimistic but never blind. Every save carries the version it
//     was loaded from, and the Worker refuses a save over someone else's.
//   - Build is dry run first. The plan is shown, then confirmed, then made,
//     and everything is created as a draft.
//
// House style: no em dashes. Use commas, periods, or the word "to".

var TR = {
    st: { list: [], rec: null, dirty: false, filter: 'open', q: '', tab: 'products', D: null, P: {}, CAT: {}, logoSrc: {}, plan: null, busy: false, costs: {}, SUP: {}, SUPL: {} },
    PROOF_PAGE: 'https://rmart7866.github.io/Inventory-Manager-Runhouse-2/proof.html',
    APPROVAL: { approved: 'Customer approved', changes: 'Customer asked for changes', stale: 'Changed since the customer answered' },
    U: TeamReqUtils,
    STATUS: { new: 'New', progress: 'In progress', waiting: 'Waiting on customer', done: 'Done', archived: 'Archived' },
    ADMIN: 'https://admin.shopify.com/store/therunhouse',

    $: function (id) { return document.getElementById(id); },
    esc: function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); },

    // ---------- Worker calls ----------
    api: function (path, opts) {
        opts = opts || {};
        var h = { 'Authorization': 'Bearer ' + CatalogClient.CATALOG_TOKEN, 'X-Write-Secret': CatalogClient.writeSecret() };
        var body = opts.form || (opts.body != null ? JSON.stringify(opts.body) : undefined);
        if (opts.body != null) h['Content-Type'] = 'application/json';
        return fetch(CatalogClient._writeBase() + path, { method: opts.method || (body ? 'POST' : 'GET'), headers: h, body: body })
            .then(function (res) {
                return res.json().catch(function () { return { error: 'HTTP ' + res.status }; })
                    .then(function (j) { j.__status = res.status; return j; });
            });
    },

    // ---------- start ----------
    init: function () {
        TR.$('gate-form').addEventListener('submit', function (e) {
            e.preventDefault();
            CatalogClient.setWriteSecret(TR.$('gate-in').value);
            TR.start();
        });
        TR.$('filters').addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b) return;
            TR.st.filter = b.dataset.f;
            TR.$('filters').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
            TR.renderList();
        });
        TR.$('q').addEventListener('input', function () { TR.st.q = this.value.toLowerCase(); TR.renderList(); });
        TR.$('home-back').addEventListener('click', function () { TR.home(); });
        TR.$('home-h').addEventListener('click', function () { TR.home(); });
        TR.$('home-tab').addEventListener('click', function () { TR.home(); });
        TR.$('stores-open').addEventListener('click', TR.showStores);
        TR.$('new-store').addEventListener('click', function () { TR.showCreate(null); });
        TR.$('me').value = TR.myName();
        TR.$('me').addEventListener('change', function () { try { localStorage.setItem('rhStaffName', this.value.trim()); } catch (e) { /* private mode */ } TR.renderList(); });
        // The list refreshes itself: every minute, and when you come back to
        // the tab. No Refresh button to remember.
        setInterval(function () { if (!document.hidden && CatalogClient.hasWriteSecret()) TR.loadList(); }, 60000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden && CatalogClient.hasWriteSecret()) TR.loadList(); });
        TR.$('cal-open').addEventListener('click', TR.showCalendar);
        TR.$('sales-open').addEventListener('click', TR.showSales);
        TR.$('place-open').addEventListener('click', TR.showPlacements);
        window.addEventListener('beforeunload', function (e) { if (TR.st.dirty) { e.preventDefault(); e.returnValue = ''; } });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') TR.closePlacement();
        });
        TR.start();
    },

    start: function () {
        if (!CatalogClient.hasWriteSecret()) { TR.showGate(''); return; }
        TR.api('/team-requests').then(function (j) {
            if (j.__status === 403 || j.__status === 401) {
                CatalogClient.setWriteSecret('');
                TR.showGate(j.reason || j.error || 'That secret was not accepted.');
                return;
            }
            if (j.__status !== 200) { TR.showGate('The Worker answered ' + j.__status + ': ' + (j.error || '')); return; }
            TR.$('gate').classList.add('hidden');
            TR.$('app').classList.remove('hidden');
            TR.st.list = j.requests || [];
            TR.renderList();
            TR.loadCatalog();
            TR.api('/team-requests/costs').then(function (c) { TR.st.costs = (c && c.costs) || {}; });
            TR.api('/team-requests/placements').then(function (c) { TR.st.TPL = (c && c.placements) || {}; if (TR.st.rec) TR.renderDetail(); TR.renderPlacements(); });
            // ?tab= opens a tab straight from the staff home page.
            var h = location.hash.replace('#', '');
            var tab = { stores: TR.showStores, sales: TR.showSales, cal: TR.showCalendar, place: TR.showPlacements }[new URLSearchParams(location.search).get('tab')];
            if (h) TR.open(h); else if (tab) tab();
        }).catch(function (e) { TR.showGate('Could not reach the Worker: ' + e.message); });
    },

    showGate: function (err) {
        TR.$('app').classList.add('hidden');
        TR.$('gate').classList.remove('hidden');
        TR.$('gate-err').textContent = err || '';
        TR.$('gate-in').focus();
    },

    loadCatalog: function () {
        if (TR.st.D) return Promise.resolve(TR.st.D);
        return fetch(TR.U.CATALOG_URL).then(function (r) { return r.json(); }).then(function (D) {
            D.cats.forEach(function (c) {
                c.p.forEach(function (p) {
                    // BACK LOGO EVERYWHERE THERE IS A BACK (owner, 2026-11-23). 20
                    // styles have a back photo but no Back spot in the catalog (the
                    // 5629 hoodie, the J850 jacket...), so no back logo could be
                    // chosen. They get the spot the catalog gives its tees, upper
                    // back, 40% wide. Bottoms are left out: a back logo is not a
                    // thing on a pair of joggers. Staff only; the customer
                    // builder reads its own catalog.
                    if (!(p.loc && p.loc.Back) && c.name !== 'Bottoms' && p.c.some(function (k) { return k.length > 6 && k[6]; })) {
                        p.loc = p.loc || {}; p.loc.Back = ['b', [0.3, 0.1, 0.4, 0.32]]; p.backAdded = true;
                    }
                    p.img = TR.U.expand(p.img);
                    p.c.forEach(function (k) { k[1] = TR.U.expand(k[1]); k[2] = TR.U.expand(k[2]); if (k.length > 6) k[6] = TR.U.expand(k[6]); });
                    TR.st.P[p.s] = p; TR.st.CAT[p.s] = c.name;
                });
            });
            TR.st.D = D;
            if (TR.st.rec) TR.renderDetail();
            TR.renderPlacements();
            return D;
        });
    },

    loadList: function () {
        return TR.api('/team-requests').then(function (j) { TR.st.list = j.requests || []; TR.renderList(); });
    },

    // ---------- list ----------
    // The home screen is the list on its own, the whole page, and a request
    // opens beside a narrow copy of it. The calendar, sales and placements
    // screens keep the narrow copy too, so the way back is always one click.
    isHome: function () { return !TR.st.rec && (!TR.st.view || TR.st.view === 'home' || TR.st.view === 'detail'); },

    home: function () {
        if (TR.st.dirty && TR.st.rec && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.rec = null; TR.st.dirty = false; TR.st.view = 'home';
        history.replaceState(null, '', location.pathname);
        TR.$('detail').innerHTML = '';
        TR.renderList();
        window.scrollTo(0, 0);
    },

    flashHome: function (text) { TR.st.homeMsg = text; },

    FILTERS: {
        open: function (r) { return ['new', 'progress', 'waiting'].indexOf(r.s) >= 0; },
        unclaimed: function (r) { return ['new', 'progress', 'waiting'].indexOf(r.s) >= 0 && !String(r.a || '').trim(); },
        mine: function (r, me) { return !!me && String(r.a || '').trim().toLowerCase() === me && ['done', 'archived'].indexOf(r.s) < 0; },
        done: function (r) { return r.s === 'done'; },
        archived: function (r) { return r.s === 'archived'; },
        all: function () { return true; },
    },

    // Who has a request, as a coloured initial and a name, so it reads at a
    // glance down a long list. The colour comes from the name, so one person
    // is always the same colour.
    badge: function (name) {
        var h = 0;
        for (var k = 0; k < name.length; k++) h = (h * 31 + name.toLowerCase().charCodeAt(k)) >>> 0;
        var col = ['#4c9bff', '#3fd28b', '#ffb547', '#c3a6ff', '#ff7a90', '#34e0ff', '#f5e663', '#9fe870'][h % 8];
        var ini = name.split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
        return '<i style="background:' + col + '">' + TR.esc(ini) + '</i>';
    },

    whoHtml: function (name) {
        name = String(name || '').trim();
        if (!name) return '<span class="who none">Not claimed</span>';
        var me = TR.myName().trim().toLowerCase();
        return '<span class="who">' + TR.badge(name) + (name.toLowerCase() === me ? 'You' : TR.esc(name)) + '</span>';
    },

    tagsHtml: function (r, dups) {
        var tags = [];
        if (r.ap) tags.push('<span class="tag ' + r.ap + '">' + TR.APPROVAL[r.ap] + '</span>');
        var cd = TR.daysUntil(r.cl);
        if (cd != null && cd >= 0 && cd <= 7 && ['done', 'archived'].indexOf(r.s) < 0) tags.push('<span class="tag closing">Closes ' + (cd === 0 ? 'today' : cd === 1 ? 'tomorrow' : 'in ' + cd + ' days') + '</span>');
        if (dups[r.id]) tags.push('<span class="tag dup">Possible duplicate</span>');
        if (r.m === 'update') tags.push('<span class="tag">Add to store</span>');
        if (r.st) tags.push('<span class="tag">Started by staff</span>');
        if (r.b) tags.push('<span class="tag">Build it for me</span>');
        return tags.length ? '<div class="tags">' + tags.join('') + '</div>' : '';
    },

    // One click to take a request: sets "Handled by" to your name and, if it
    // was still New, moves it to In progress. Same conflict check as Save.
    claim: function (id) {
        var me = TR.myName().trim();
        if (!me) { var m = TR.$('me'); m.focus(); m.placeholder = 'Type your name first'; return; }
        var r = TR.st.list.filter(function (x) { return x.id === id; })[0]; if (!r) return;
        var patch = { work: { assignee: me } };
        if (r.s === 'new') patch.status = 'progress';
        TR.api('/team-requests/update', { body: { id: id, base: r.u, patch: patch } }).then(function (j) {
            if (j.__status === 409) { TR.flashHome('Someone changed ' + (r.t || 'that request') + ' a moment ago, so it was not claimed. Have a look and try again.'); }
            else if (j.__status !== 200) { TR.flashHome(j.error || ('Could not claim it, HTTP ' + j.__status)); }
            TR.loadList();
        });
    },

    renderList: function () {
        var f = TR.st.filter, q = TR.st.q, me = TR.myName().trim().toLowerCase();
        var home = TR.isHome(), v = TR.st.rec ? 'home' : ({ cal: 'cal', sales: 'sales', place: 'place', stores: 'stores' }[TR.st.view] || 'home');
        document.body.classList.toggle('home', home);
        document.body.classList.toggle('full', v !== 'home');
        document.querySelectorAll('#toptabs [data-v]').forEach(function (b) { b.setAttribute('aria-current', String(b.dataset.v === v)); });
        var dups = TR.duplicates();
        var match = function (r) { return !q || (String(r.t) + ' ' + String(r.e) + ' ' + String(r.a || '')).toLowerCase().indexOf(q) >= 0; };
        // counts on the tabs, so an empty Unclaimed tab is news in itself
        TR.$('filters').querySelectorAll('button').forEach(function (b) {
            var n = TR.st.list.filter(function (r) { return TR.FILTERS[b.dataset.f](r, me); }).length;
            var label = b.dataset.label || (b.dataset.label = b.textContent);
            b.innerHTML = TR.esc(label) + (b.dataset.f === 'all' ? '' : '<span class="n">' + n + '</span>');
        });
        var rows = TR.st.list.filter(function (r) { return TR.FILTERS[f](r, me) && match(r); });
        var empty = '<p class="empty">' + (f === 'mine' && !me ? 'Type your name in "You are" to see the requests you have claimed.' : TR.st.list.length ? 'Nothing here.' : 'No requests yet. They appear here when a customer presses Send on the builder.') + '</p>';
        var msg = TR.st.homeMsg ? '<p class="msg warn" style="margin:0 0 10px">' + TR.esc(TR.st.homeMsg) + '</p>' : '';
        TR.st.homeMsg = null;
        if (!home) {
            var cur = TR.st.rec && TR.st.rec.id;
            TR.$('list').innerHTML = rows.length ? rows.map(function (r) {
                var bits = [r.n + (r.n === 1 ? ' product' : ' products'), TR.ago(r.c)];
                if (r.r) bits.push('releases ' + TR.esc(TR.fmtDate(r.r)));
                else if (r.d) bits.push('asked for ' + TR.esc(TR.fmtDate(r.d)));
                return '<button type="button" class="row' + (r.id === cur ? ' on' : '') + '" data-id="' + r.id + '">' +
                    '<div class="t"><span>' + TR.esc(r.t || '(no name)') + '</span><span class="pill ' + r.s + '">' + TR.STATUS[r.s] + '</span></div>' +
                    '<div class="m">' + bits.join(' · ') + '</div>' + TR.whoHtml(r.a) + TR.tagsHtml(r, dups) + '</button>';
            }).join('') : empty;
            TR.$('list').querySelectorAll('.row').forEach(function (b) { b.onclick = function () { TR.open(b.dataset.id); }; });
            return;
        }
        var table = function (rs) {
            return '<table class="rtable"><thead><tr><th>Team</th><th>Claimed by</th><th>Status</th><th class="opt">Products</th><th class="opt">Opens</th><th class="opt">Came in</th></tr></thead><tbody>' +
                rs.map(function (r) {
                    var claimBtn = !String(r.a || '').trim() && ['done', 'archived'].indexOf(r.s) < 0 ? '<button type="button" class="btn claim" data-claim="' + r.id + '">Claim</button>' : '';
                    var opens = r.r ? TR.esc(TR.fmtDate(r.r)) : r.d ? '<span class="dim">asked for ' + TR.esc(TR.fmtDate(r.d)) + '</span>' : '<span class="dim">not set</span>';
                    return '<tr data-id="' + r.id + '"><td><div class="tn">' + TR.esc(r.t || '(no name)') + '</div><div class="te">' + TR.esc(r.e || '') + '</div>' + TR.tagsHtml(r, dups) + '</td>' +
                        '<td>' + TR.whoHtml(r.a) + claimBtn + '</td>' +
                        '<td><span class="pill ' + r.s + '">' + TR.STATUS[r.s] + '</span></td>' +
                        '<td class="opt">' + r.n + '</td><td class="opt">' + opens + '</td><td class="opt dim">' + TR.ago(r.c) + '</td></tr>';
                }).join('') + '</tbody></table>';
        };
        var html;
        if (!rows.length) html = empty;
        else if (f === 'open') {
            // Grouped by who has it: nobody first, then you, then everyone else.
            var groups = {}, order = [];
            rows.forEach(function (r) {
                var k = String(r.a || '').trim(), key = k.toLowerCase();
                if (!groups[key]) { groups[key] = { name: k, rows: [] }; order.push(key); }
                groups[key].rows.push(r);
            });
            order.sort(function (a, b) {
                var rank = function (k) { return k === '' ? 0 : k === me ? 1 : 2; };
                return rank(a) - rank(b) || a.localeCompare(b);
            });
            html = order.map(function (k) {
                var g = groups[k], n = g.rows.length;
                var title = k === '' ? 'Not claimed yet' : k === me ? 'Yours' : TR.esc(g.name);
                return '<h3 class="rgroup">' + (k === '' ? '' : '<span class="who">' + TR.badge(g.name) + '</span>') + title + ' <span class="c">' + n + (n === 1 ? ' request' : ' requests') + '</span></h3>' + table(g.rows);
            }).join('');
        } else html = table(rows);
        TR.$('list').innerHTML = msg + html;
        TR.$('list').querySelectorAll('tr[data-id]').forEach(function (tr) { tr.onclick = function () { TR.open(tr.dataset.id); }; });
        TR.$('list').querySelectorAll('[data-claim]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); b.disabled = true; TR.claim(b.dataset.claim); }; });
    },

    // This browser's staff name, for the Mine filter. Per browser on purpose:
    // the page has no logins, so it cannot know who is looking.
    myName: function () { try { return localStorage.getItem('rhStaffName') || ''; } catch (e) { return ''; } },

    daysUntil: function (iso) {
        var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return null;
        var t = new Date(); t.setHours(0, 0, 0, 0);
        return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - t) / 86400000);
    },

    // A likely resend: within a week, and either the same team name (letters
    // and digits only) or the same email AND the same first word of the team
    // ("Walpole T&F" against "Walpole Track & Field"). The same email alone is
    // NOT enough: one athletic director files a store per sport, and calling
    // those duplicates would teach staff to ignore the flag. Those are
    // returned separately as "same contact", a note rather than a warning.
    duplicates: function () { return TR.related().dup; },

    related: function () {
        var dup = {}, contact = {}, L = TR.st.list.filter(function (r) { return r.s !== 'archived'; });
        var norm = function (t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
        var first = function (t) { return (String(t || '').toLowerCase().match(/[a-z0-9]+/) || [''])[0]; };
        var add = function (m, a, b) { (m[a.id] = m[a.id] || []).push(b.id); (m[b.id] = m[b.id] || []).push(a.id); };
        for (var i = 0; i < L.length; i++) for (var j = i + 1; j < L.length; j++) {
            var a = L[i], b = L[j];
            if (Math.abs(new Date(a.c) - new Date(b.c)) >= 7 * 86400000) continue;
            var sameEmail = a.e && a.e.toLowerCase() === String(b.e || '').toLowerCase();
            if ((norm(a.t) && norm(a.t) === norm(b.t)) || (sameEmail && first(a.t) && first(a.t) === first(b.t))) add(dup, a, b);
            else if (sameEmail) add(contact, a, b);
        }
        return { dup: dup, contact: contact };
    },

    ago: function (iso) {
        var d = new Date(iso), s = (Date.now() - d) / 1000;
        if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago';
        if (s < 86400) return Math.round(s / 3600) + ' h ago';
        if (s < 86400 * 14) { var dd = Math.round(s / 86400); return dd === 1 ? 'yesterday' : dd + ' days ago'; }
        return d.toLocaleDateString();
    },

    // ---------- one request ----------
    open: function (id) {
        if (TR.st.dirty && TR.st.rec && TR.st.rec.id !== id) {
            if (!window.confirm('You have unsaved changes on this request. Leave them?')) return;
        }
        TR.api('/team-requests/one?id=' + encodeURIComponent(id)).then(function (rec) {
            if (rec.__status !== 200) { TR.$('detail').innerHTML = '<p class="msg bad">' + TR.esc(rec.error || 'Could not load') + '</p>'; return; }
            delete rec.__status;
            TR.st.rec = rec; TR.st.dirty = false; TR.st.plan = null; TR.st.tab = TR.st.tab || 'products'; TR.st.view = 'detail';
            history.replaceState(null, '', '#' + id);
            TR.renderList();
            TR.$('detail').innerHTML = '<p class="empty">Loading logos...</p>';
            TR.prepLogos().then(function () { if (TR.st.rec && TR.st.rec.id === rec.id) TR.renderDetail(); });
        });
    },

    touch: function () {
        TR.st.dirty = true; TR.st.plan = null;
        var s = TR.$('save'); if (s) s.disabled = false;
        var n = TR.$('dirty'); if (n) n.textContent = 'Unsaved changes';
    },

    save: function (extra) {
        var r = TR.st.rec;
        var patch = Object.assign({ work: r.work, notes: r.notes }, extra || {});
        return TR.api('/team-requests/update', { body: { id: r.id, base: r.updated, patch: patch } }).then(function (j) {
            if (j.__status === 409) { TR.flash('Someone else saved this request since you opened it. Reload it to see their change, then redo yours.', 'bad'); return false; }
            if (j.__status !== 200) { TR.flash(j.error || j.reason || ('Save failed, HTTP ' + j.__status), 'bad'); return false; }
            TR.st.rec = j.rec; TR.st.dirty = false;
            TR.loadList();
            TR.renderDetail();
            return true;
        });
    },

    // ---------- revert to the customer's request (2026-11-23) ----------
    // rec.req is what the customer sent and never changes, so staff can always
    // go back to it: one product, or everything. The Worker rebuilds it
    // (revertWork in teamreq.js) and keeps what is ours (costs, codes, dates).
    hasCustomerVersion: function (r) { return !!(r && r.source !== 'staff' && r.req && (r.req.items || []).length); },
    origItem: function (style) {
        var r = TR.st.rec; if (!TR.hasCustomerVersion(r)) return null;
        return (r.req.items || []).find(function (x) { return String(x.style) === String(style); }) || null;
    },
    // What staff changed on a product, in words, against the customer's line.
    itemDiff: function (it, o) {
        var d = [], p = TR.st.P[it.style];
        var same = function (a, b) { return JSON.stringify((a || []).slice().sort()) === JSON.stringify((b || []).slice().sort()); };
        if (!same(it.colors, o.colors)) d.push('colours');
        if (Number(it.price) !== Number(o.price)) d.push('price');
        if (String(it.placement || '') !== String(o.placement || '')) d.push('logo spot');
        var spots = function (x) { return TR.U.extrasOf(x).map(function (e) { return e.at; }).join('|'); };
        if (spots(it) !== spots(o)) d.push(TR.U.extrasOf(it).length > 1 ? 'extra logos' : 'second logo');
        if (TR.U.logoCharges(it) !== TR.U.logoCharges(o)) d.push('logo charge');
        if (it.boxes && Object.keys(it.boxes).length) d.push('logo moved');
        if ((it.boxes2 && Object.keys(it.boxes2).length) || (it.more || []).some(function (m) { return m.boxes && Object.keys(m.boxes).length; })) d.push('extra logo moved');
        var on = !!(it.names && it.names.on), was = !!(o.names && o.names.on);
        if (on !== was || (on && (it.names.where !== (o.names.where || 'Left sleeve')))) d.push('names');
        if (p && it.sizes && !same(it.sizes, TR.U.sizesFor(p, TR.st.CAT[p.s]))) d.push('sizes');
        return d;
    },
    revert: function (what) {
        var r = TR.st.rec;
        return TR.api('/team-requests/update', { body: { id: r.id, base: r.updated, patch: { revert: what } } }).then(function (j) {
            if (j.__status === 409) { TR.flash('Someone else saved this request since you opened it. Reload it first.', 'bad'); return; }
            if (j.__status !== 200) { TR.flash(j.error || ('Revert failed, HTTP ' + j.__status), 'bad'); return; }
            TR.st.rec = j.rec; TR.st.dirty = false; TR.st.plan = null;
            TR.loadList();
            TR.prepLogos().then(function () { TR.renderDetail(); TR.flash(what === 'all' ? 'Back to what the customer sent.' : what + ' is back to what the customer sent.', 'ok'); });
        });
    },

    flash: function (text, kind) {
        var m = TR.$('flash'); if (!m) return;
        m.className = 'msg ' + (kind || 'ok'); m.textContent = text; m.classList.remove('hidden');
    },

    // Who the proof goes to: what staff set on the working copy, field by
    // field, else what the customer sent. Same rule as contactOf in teamreq.js.
    contactOf: function (r) {
        var a = (r && r.work && r.work.contact) || {}, b = (r && r.req && r.req.contact) || {};
        return { name: a.name || b.name || '', email: a.email || b.email || '', phone: a.phone || b.phone || '' };
    },

    renderDetail: function () {
        var r = TR.st.rec; if (!r) return;
        TR.loadSupplier(((r.work && r.work.items) || []).map(function (it) { return it.style; }));
        var q = r.req || {}, w = r.work || {}, c = TR.contactOf(r);
        var staff = r.source === 'staff';
        // Only what changes how staff handle the request is a flag. The rest
        // is one quiet line of facts.
        var flags = [];
        if (q.mode === 'update') flags.push('<span class="flag hot">Add to existing store: ' + TR.esc(q.store && q.store.name) + '</span>');
        if (q.build_for_me) flags.push('<span class="flag hot">Build it for me</span>');
        if (r.build && r.build.at) flags.push('<span class="flag">Drafts built ' + TR.ago(r.build.at) + '</span>');
        var facts = [];
        if (q.group) facts.push(TR.esc(q.group));
        if (q.team_colors && q.team_colors.main) facts.push(TR.esc(q.team_colors.main + (q.team_colors.second ? ' + ' + q.team_colors.second : '')));
        if (q.fundraising_pct) facts.push('fundraising ' + TR.esc(q.fundraising_pct) + '%');

        TR.$('detail').innerHTML =
            '<div class="dhead"><div>' +
                '<div class="team"><input type="text" id="d-team" value="' + TR.esc(w.team) + '" aria-label="Team name"></div>' +
                (staff
                    // Started on this page: the contact is ours to fill in, and the proof email needs it.
                    ? '<div class="who">Started by staff' + (q.staff && q.staff.by ? ' (' + TR.esc(q.staff.by) + ')' : '') + ' · ' + TR.ago(r.created) + '</div>' +
                      '<div class="rel"><label for="d-cname">Contact</label><input type="text" id="d-cname" value="' + TR.esc(c.name) + '" placeholder="Name" style="width:120px">' +
                      '<input type="email" id="d-cemail" value="' + TR.esc(c.email) + '" placeholder="Email, for the proof" style="width:190px">' +
                      '<input type="text" id="d-cphone" value="' + TR.esc(c.phone) + '" placeholder="Phone" style="width:105px"></div>'
                    : '<div class="who">' + TR.esc(c.name || '') + ' · <a href="mailto:' + TR.esc(c.email) + '">' + TR.esc(c.email) + '</a>' + (c.phone ? ' · ' + TR.esc(c.phone) : '') + ' · sent ' + TR.ago(r.created) + '</div>') +
                '<div class="rel"><label for="d-rel">Release</label><input type="date" id="d-rel" value="' + TR.esc(w.release || '') + '">' +
                    // No "Orders close" date: owner, 2026-11-23, most stores never
                    // close and nothing acted on it. A request that already has one
                    // keeps it (the calendar still shows it); there is no field to set one.
                    '<label for="d-who">Handled by</label><input type="text" id="d-who" list="who-list" value="' + TR.esc(w.assignee || '') + '" placeholder="Name" style="width:130px">' +
                    '<datalist id="who-list">' + TR.names().map(function (n) { return '<option value="' + TR.esc(n) + '">'; }).join('') + '</datalist></div>' +
                (q.date ? '<div class="sub" style="margin-top:6px">Customer asked for ' + TR.esc(TR.fmtDate(q.date)) + (w.release ? '' : ', shown on the calendar until you set a release date') + '.</div>' : '') +
                (facts.length ? '<div class="sub" style="margin-top:6px">' + facts.join(' · ') + '</div>' : '') +
                (flags.length ? '<div class="flags">' + flags.join('') + '</div>' : '') +
                TR.nextHtml(r) + TR.checklistHtml(r) +
            '</div><div class="acts">' +
                '<select id="d-status" aria-label="Status">' + Object.keys(TR.STATUS).map(function (k) { return '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + TR.STATUS[k] + '</option>'; }).join('') + '</select>' +
                '<button class="btn" type="button" id="d-mail">Email the proof</button>' +
                '<button class="btn" type="button" id="d-pdf">Proof PDF</button>' +
                '<button class="btn pri" type="button" id="save"' + (TR.st.dirty ? '' : ' disabled') + '>Save</button>' +
                '<span class="dirty-note" id="dirty">' + (TR.st.dirty ? 'Unsaved changes' : '') + '</span>' +
            '</div></div>' +
            '<div id="flash" class="msg hidden"></div>' +
            TR.approvalHtml(r) + TR.dupHtml(r) +
            (w.close && w.release && w.close < w.release ? '<div class="msg warn"><b>Orders close before the store opens.</b> Close ' + TR.esc(TR.fmtDate(w.close)) + ', opens ' + TR.esc(TR.fmtDate(w.release)) + '. One of the dates is probably wrong.</div>' : '') +
            (q.notes ? '<div class="msg warn"><b>Customer note:</b> ' + TR.esc(q.notes) + '</div>' : '') +
            '<div class="tabs" role="tablist">' + [['products', 'Products (' + (w.items || []).length + ')'], ['logos', 'Logos (' + Object.keys(w.logos || {}).length + ')'], ['build', 'Build'], ['orig', 'History']].map(function (t) {
                return '<button type="button" role="tab" data-t="' + t[0] + '" class="' + (TR.st.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>';
            }).join('') + '</div><div id="pane"></div>';

        TR.$('d-team').addEventListener('input', function () { w.team = this.value; TR.touch(); });
        TR.$('d-rel').addEventListener('change', function () { w.release = this.value; TR.touch(); });
        TR.$('d-who').addEventListener('input', function () { w.assignee = this.value; TR.touch(); });
        if (staff) [['d-cname', 'name'], ['d-cemail', 'email'], ['d-cphone', 'phone']].forEach(function (p) {
            TR.$(p[0]).addEventListener('input', function () { w.contact = Object.assign({}, TR.contactOf(r), w.contact || {}); w.contact[p[1]] = this.value; TR.touch(); });
        });
        TR.$('d-mail').addEventListener('click', function () { TR.emailProof(this); });
        TR.$('detail').querySelectorAll('[data-open]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); TR.open(a.dataset.open); }; });
        var nx = TR.$('next-go'); if (nx) nx.onclick = function () { TR.st.tab = nx.dataset.tab; TR.renderDetail(); };
        TR.$('detail').querySelectorAll('.ckl[data-ck]').forEach(function (b) { if (b.dataset.ck) b.onclick = function () { TR.st.tab = b.dataset.ck; TR.renderDetail(); }; });
        TR.$('d-status').addEventListener('change', function () { TR.save({ status: this.value }); });
        TR.$('save').addEventListener('click', function () { TR.save(); });
        TR.$('d-pdf').addEventListener('click', function () { TR.proofPdf(this); });
        TR.$('detail').querySelectorAll('.tabs button').forEach(function (b) {
            b.onclick = function () { TR.st.tab = b.dataset.t; TR.renderDetail(); };
        });
        ({ products: TR.paneProducts, logos: TR.paneLogos, build: TR.paneBuild, orig: TR.paneOrig })[TR.st.tab]();
    },


    // ONE line that says what to do next, so anyone can pick a request up
    // without knowing the process. Worked out from the request itself.
    nextStep: function (r) {
        var w = r.work || {}, items = w.items || [];
        if (r.live && r.live.at) return { done: true, text: 'Live' + (r.live.collection && r.live.collection.handle ? '' : '.'), href: r.live.collection && r.live.collection.handle ? TR.STORE_URL + r.live.collection.handle : null };
        if (!items.length) return { text: 'Add products', tab: 'products' };
        var bad = items.some(function (it) {
            var p = TR.st.P[it.style]; if (!p) return true;
            return !it.colors.length || TR.unknownColors(it, p).length || !(it.sizes || TR.U.sizesFor(p, TR.st.CAT[p.s])).length || !(it.price > 0);
        });
        if (TR.st.D && bad) return { text: 'Finish the products: every one needs colours, sizes and a price', tab: 'products' };
        if (TR.st.D && !w.noCodes && TR.codeProblems().length) return { text: 'Add the logo codes', tab: 'logos' };
        if (TR.st.D && !w.lowStockOk && !(r.build && r.build.at) && TR.stockProblems().length) return { text: 'Some colours are low at the supplier: swap them, or build anyway', tab: 'products' };
        if (TR.st.D && !Object.keys(w.logos || {}).length) return { text: 'Upload the team\'s logo', tab: 'logos' };
        if (r.build && r.build.at) return { text: 'Check the drafts in Shopify, then Go live', tab: 'build' };
        if (r.approval && r.approval.state === 'changes' && !r.approval.stale) return { text: 'The customer asked for changes: make them, then create the drafts', tab: 'products' };
        return { text: 'Create the drafts', tab: 'build' };
    },

    // ---------- the checklist (2026-11-23) ----------
    // Every request, the same ten lines, each worked out from the request
    // itself so nobody ticks anything by hand except "approved another way".
    // The ones marked req must be done before drafts can be created; the
    // Worker enforces the approval line again on its side.
    approvedForBuild: function (r) {
        if (r && r.approval && r.approval.state === 'approved' && !r.approval.stale) return { ok: true, via: 'proof' };
        var o = r && r.work && r.work.approvedOther;
        if (o && String(o.how || '').trim()) return { ok: true, via: 'staff', how: o.how, by: o.by || '' };
        return { ok: false };
    },
    checklist: function (r) {
        var w = r.work || {}, items = w.items || [], D = !!TR.st.D, out = [];
        var add = function (k, label, state, note, tab, req) { out.push({ k: k, label: label, state: state, note: note || '', tab: tab || null, req: !!req }); };
        var badItems = D ? items.filter(function (it) {
            var p = TR.st.P[it.style]; if (!p) return true;
            return !it.colors.length || TR.unknownColors(it, p).length || !(it.sizes || TR.U.sizesFor(p, TR.st.CAT[p.s])).length || !(it.price > 0);
        }) : [];
        add('products', 'Products', !items.length ? 'todo' : badItems.length ? 'todo' : 'ok',
            !items.length ? 'None yet' : badItems.length ? badItems.length + ' need colours, sizes or a price' : items.length + (items.length === 1 ? ' product' : ' products') + ', all priced', 'products', true);
        var nLogos = Object.keys(w.logos || {}).length;
        add('logo', 'Logo', nLogos ? 'ok' : 'todo', nLogos ? nLogos + (nLogos === 1 ? ' file' : ' files') : 'None uploaded', 'logos', true);
        var codes = D && !w.noCodes ? TR.codeProblems().length : 0;
        add('codes', 'Logo codes', w.noCodes ? 'ok' : codes ? 'todo' : 'ok', w.noCodes ? 'Building without codes' : codes ? codes + ' missing' : 'Every logo has its code', 'logos', true);
        var stock = D ? TR.stockProblems().length : 0;
        add('stock', 'Supplier stock', TR.stockChecking() ? 'wait' : stock && !w.lowStockOk ? 'todo' : 'ok',
            TR.stockChecking() ? 'Checking' : stock ? stock + ' short' + (w.lowStockOk ? ', building anyway' : '') : 'Nothing short', 'products', true);
        var named = items.filter(function (it) { return it.names && it.names.on; }).length;
        add('names', 'Names', 'info', named ? 'Offered on ' + named + (named === 1 ? ' product' : ' products') : 'Not offered', 'products', false);
        var c = TR.contactOf(r), ap = TR.approvedForBuild(r);
        add('contact', 'Contact email', c.email ? 'ok' : 'info', c.email || 'Optional, only for emailing a proof', null, false);
        var sent = !!r.approval || r.status === 'waiting' || (r.log || []).some(function (l) { return /proof/i.test(l.what); });
        add('proof', 'Proof sent', sent ? 'ok' : 'info', sent ? 'Sent' : 'Optional', null, false);
        var stale = r.approval && r.approval.state === 'approved' && r.approval.stale;
        add('approved', 'Customer approved', ap.ok ? 'ok' : 'info',
            ap.via === 'proof' ? 'On the proof' : ap.via === 'staff' ? 'Another way: ' + ap.how + (ap.by ? ' (' + ap.by + ')' : '')
                : stale ? 'They approved, then the products changed' : r.approval && r.approval.state === 'changes' ? 'They asked for changes' : 'Optional', 'build', false);
        add('built', 'Drafts built', r.build && r.build.at ? 'ok' : 'todo', r.build && r.build.at ? (r.build.products || []).length + ' drafts, ' + TR.ago(r.build.at) : 'Not yet', 'build', false);
        add('live', 'Live', r.live && r.live.at ? 'ok' : 'todo', r.live && r.live.at ? 'Published ' + TR.ago(r.live.at) : 'Not yet', 'build', false);
        return out;
    },
    // The required lines still open, as the reasons Build is blocked.
    buildBlockers: function (r) {
        return TR.checklist(r).filter(function (x) { return x.req && x.state !== 'ok'; });
    },
    checklistHtml: function (r) {
        var MARK = { ok: ['Done', 'var(--ok, #3fd28b)'], todo: ['To do', 'var(--warn, #ffb547)'], wait: ['...', 'var(--muted)'], info: ['', 'var(--muted)'] };
        return '<div class="checklist" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px 16px;margin:10px 0 4px;font-size:12.5px">' +
            TR.checklist(r).map(function (x) {
                var m = MARK[x.state] || MARK.info;
                if (x.state === 'todo' && !x.req) m = ['', 'var(--line-2, #3a4558)'];
                return '<button type="button" class="ckl" data-ck="' + (x.tab || '') + '" style="all:unset;cursor:' + (x.tab ? 'pointer' : 'default') + ';display:flex;gap:8px;align-items:baseline;padding:2px 0">' +
                    '<span style="flex:none;width:9px;height:9px;background:' + (x.state === 'info' ? 'transparent;border:1px solid var(--line-2)' : m[1]) + ';display:inline-block;transform:translateY(1px)"></span>' +
                    '<span><b style="color:var(--text, inherit)">' + TR.esc(x.label) + '</b>' + (x.req && x.state !== 'ok' ? ' <span style="color:' + m[1] + '">' + m[0] + '</span>' : '') +
                    '<span class="sub" style="display:block">' + TR.esc(x.note) + '</span></span></button>';
            }).join('') + '</div>';
    },

    // Build tab: is the store approved, and if not, the recorded alternative.
    approvalBoxHtml: function (r) {
        var ap = TR.approvedForBuild(r), o = (r.work && r.work.approvedOther) || null;
        if (ap.via === 'proof') return '<div class="msg ok"><b>Approved by the customer</b> on the proof' + (r.approval.at ? ', ' + TR.ago(r.approval.at) : '') + '.</div>';
        var on = !!o;
        return '<div class="msg' + (ap.ok ? ' ok' : '') + '">' +
            (ap.ok ? '<b>Approved another way</b>: ' + TR.esc(o.how) + (o.by ? ' (' + TR.esc(o.by) + (o.at ? ', ' + TR.ago(o.at) : '') + ')' : '') + '.'
                : '<b>A proof is optional.</b> You can create the drafts now. If the customer did approve, you can note how below so it is in the history.') +
            '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:8px 0 0"><input type="checkbox" id="b-apo"' + (on ? ' checked' : '') + '> Note how the customer approved (phone, in person, an email reply)</label>' +
            (on ? '<input type="text" id="b-apo-how" value="' + TR.esc(o.how || '') + '" placeholder="How, e.g. Coach K approved on the phone 11/23" style="width:100%;max-width:520px;margin-top:6px">' +
                '<div class="sub" style="margin-top:4px">Recorded with your name in the history. Save to apply.</div>' : '') + '</div>';
    },
    wireApprovalBox: function (r) {
        var w = r.work, cb = TR.$('b-apo'), how = TR.$('b-apo-how');
        if (cb) cb.onchange = function () { w.approvedOther = this.checked ? { how: '', by: TR.myName().trim() } : null; TR.touch(); TR.paneBuild(); };
        if (how) how.oninput = function () { w.approvedOther = { how: this.value, by: TR.myName().trim() }; TR.touch(); };
    },

    nextHtml: function (r) {
        var n = TR.nextStep(r);
        if (n.done) return '<div class="nextstep"><b>Live.</b>' + (n.href ? ' <a target="_blank" rel="noopener" href="' + TR.esc(n.href) + '">Open the store</a>' : '') + '</div>';
        return '<div class="nextstep">Next: ' + (n.tab ? '<button type="button" id="next-go" data-tab="' + n.tab + '">' + TR.esc(n.text) + '</button>' : '<b>' + TR.esc(n.text) + '</b>') + '</div>';
    },

    names: function () {
        var seen = {}, out = [];
        TR.st.list.concat([{ a: TR.myName() }]).forEach(function (r) { var n = String(r.a || '').trim(); if (n && !seen[n.toLowerCase()]) { seen[n.toLowerCase()] = 1; out.push(n); } });
        return out.sort();
    },

    // The customer's answer, at the top where it cannot be missed. A stale
    // approval says so plainly: the yes was for a store that has since changed.
    approvalHtml: function (r) {
        var a = r.approval; if (!a) return '';
        var when = new Date(a.at).toLocaleString(), by = a.by ? ' (' + TR.esc(a.by) + ')' : '';
        if (a.stale) return '<div class="msg warn"><b>Changed since the customer answered.</b> They ' + (a.state === 'approved' ? 'approved' : 'asked for changes') + ' on ' + when + by + ', before your latest edits. Send the link again so they see the current store.</div>';
        if (a.state === 'approved') return '<div class="msg ok"><b>Customer approved</b> on ' + when + by + '.' + (a.message ? ' They added: ' + TR.esc(a.message) : '') + '</div>';
        return '<div class="msg warn"><b>Customer asked for changes</b> on ' + when + by + ': ' + TR.esc(a.message) + '</div>';
    },

    dupHtml: function (r) {
        var rel = TR.related(), d = rel.dup[r.id], c = rel.contact[r.id];
        var links = function (ids) {
            return ids.map(function (id) {
                var o = TR.st.list.filter(function (x) { return x.id === id; })[0];
                return '<a href="#' + id + '" data-open="' + id + '">' + TR.esc(o ? o.t : id) + ', sent ' + (o ? TR.ago(o.c) : '') + '</a>';
            }).join(', ');
        };
        return (d ? '<div class="msg warn"><b>Possible duplicate</b> of ' + links(d) + '. Archive one if it is a resend.</div>' : '') +
            (c ? '<div class="msg"><b>Same contact</b> also sent ' + links(c) + '.</div>' : '');
    },

    // ---------- approval link ----------
    go: function (url) { window.location.href = url; },

    linkFor: function (id, t) { return TR.PROOF_PAGE + '?id=' + encodeURIComponent(id) + '&t=' + encodeURIComponent(t); },

    getLink: function (renew) {
        var r = TR.st.rec;
        return TR.api('/team-requests/proof-link', { body: { id: r.id, renew: !!renew } }).then(function (j) {
            if (j.__status !== 200) throw new Error(j.error || j.reason || ('HTTP ' + j.__status));
            TR.st.rec = j.rec;
            return TR.linkFor(j.id, j.t);
        });
    },

    showLink: function (renew) {
        if (TR.st.dirty) { TR.flash('Save your changes first, so the link shows them.', 'warn'); return; }
        TR.getLink(renew).then(function (url) {
            TR.renderDetail();
            TR.flash('', 'ok');
            var m = TR.$('flash');
            m.innerHTML = '<b>Approval link</b> for the customer. Anyone with it can see this store and answer, so send it only to them.' +
                '<div class="linkrow"><input type="text" readonly id="lk" value="' + TR.esc(url) + '"><button class="btn" type="button" id="lk-copy">Copy</button>' +
                '<a class="btn" href="' + TR.esc(url) + '" target="_blank" rel="noopener">Open</a><button class="btn quiet" type="button" id="lk-new">Make a new link</button></div>' +
                '<div class="sub">A new link stops the old one working. Use it if this one went to the wrong person.</div>';
            TR.$('lk').addEventListener('focus', function (e) { e.target.select(); });
            TR.$('lk-copy').onclick = function () {
                var b = this;
                (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { b.textContent = 'Copied'; }, function () { TR.$('lk').select(); b.textContent = 'Press Cmd+C'; });
            };
            TR.$('lk-new').onclick = function () { TR.showLink(true); };
        }).catch(function (e) { TR.flash('Could not make the link: ' + e.message, 'bad'); });
    },

    // ---------- email the proof ----------
    // Downloads the proof PDF and opens an email to the customer. The PDF is
    // the whole proof: owner's call, the email carries no link, and the
    // customer answers by replying. An email link cannot attach a file, so
    // the message is written for the PDF that just downloaded to be attached.
    emailProof: function (btn) {
        var r = TR.st.rec, c = TR.contactOf(r);
        if (TR.st.dirty) { TR.flash('Save your changes first, so the proof shows them.', 'warn'); return; }
        if (!c.email) { TR.flash(r.source === 'staff' ? 'Add the customer\'s email under Contact at the top, Save, then email the proof.' : 'This request has no customer email.', 'bad'); return; }
        var w = r.work, first = String(c.name || '').split(/\s+/)[0];
        var body = (first ? 'Hi ' + first + ',' : 'Hi,') + '\n\n' +
            'Attached is the proof for the ' + w.team + ' team store. It shows every product in each colour, with the sizes, prices and where your logo will go.' +
            (w.release ? ' We are planning to open the store on ' + TR.fmtDate(w.release) + '.' : '') + '\n\n' +
            'Please reply to this email to approve it, or tell us what you would like changed and we will send you an updated proof. Nothing goes live until you approve.\n\n' +
            'Thanks,\nThe Run House\nteamstores@therunhouse.com';
        var href = 'mailto:' + encodeURIComponent(c.email) + '?subject=' + encodeURIComponent('Your ' + w.team + ' team store proof') + '&body=' + encodeURIComponent(body);
        TR.proofPdf(TR.$('d-pdf'), function () {
            TR.go(href);
            // Sent to the customer, so it is now waiting on them.
            TR.save({ status: r.status === 'new' || r.status === 'progress' ? 'waiting' : r.status }).then(function () {
                TR.flash('The proof PDF downloaded and your email opened. Attach the PDF, then send. Status is now Waiting on customer.', 'ok');
            });
        });
    },

    // "2026-12-01" to "Tue, Dec 1, 2026", read as a calendar day, never as
    // UTC midnight, which would show the day before in Massachusetts.
    fmtDate: function (iso) {
        var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return String(iso || '');
        return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    },

    // Every removal asks "are you sure" the same way: the first click turns
    // the button red and says what will happen, a second click within four
    // seconds does it. Not a browser dialog, because those block the page.
    arm: function (b, sure, fn) {
        var t = null, was = b.innerHTML;
        b.onclick = function (e) {
            if (e) e.stopPropagation();
            if (!b.classList.contains('arm')) {
                b.classList.add('arm'); b.textContent = sure;
                t = setTimeout(function () { b.classList.remove('arm'); b.innerHTML = was; }, 4000);
                return;
            }
            clearTimeout(t);
            fn();
        };
    },

    armDelete: function (b) {
        TR.arm(b, 'Click again to delete for good', function () {
            var r = TR.st.rec;
            TR.api('/team-requests/delete', { body: { id: r.id } }).then(function (j) {
                if (j.__status !== 200) { TR.flash(j.error || ('Delete failed, HTTP ' + j.__status), 'bad'); return; }
                TR.st.rec = null; TR.st.dirty = false; TR.st.view = 'home';
                history.replaceState(null, '', location.pathname);
                TR.$('detail').innerHTML = '';
                TR.flashHome('Deleted.');
                TR.loadList();
            });
        });
    },

    // ---------- garment + logo, as the builder draws it ----------
    logoSlotSrc: function (slot) {
        var L = TR.st.rec && TR.st.rec.work.logos && TR.st.rec.work.logos[slot];
        if (!L) return Promise.resolve(null);
        if (L.url) return Promise.resolve(L.url);
        if (!L.key) return Promise.resolve(null);
        if (TR.st.logoSrc[L.key]) return Promise.resolve(TR.st.logoSrc[L.key]);
        // Staff uploads live behind the write secret, so they are fetched with
        // it and shown from a blob url.
        return fetch(CatalogClient._writeBase() + '/team-requests/logo-file?key=' + encodeURIComponent(L.key), {
            headers: { 'Authorization': 'Bearer ' + CatalogClient.CATALOG_TOKEN, 'X-Write-Secret': CatalogClient.writeSecret() }
        }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); })
            .then(function (b) { var u = URL.createObjectURL(b); TR.st.logoSrc[L.key] = u; return u; })
            .catch(function () { return null; });
    },

    // Load and clean every logo on the request once: white backgrounds
    // knocked out, trimmed, and colour samples taken for the per colour pick
    // (TeamReqUtils.loadLogo, the back office renderer's rule). Everything
    // that draws a logo reads TR.st.L afterwards, so it is synchronous.
    prepLogos: function () {
        var logos = (TR.st.rec && TR.st.rec.work.logos) || {};
        TR.st.L = {};
        return Promise.all(Object.keys(logos).map(function (k) {
            if (!TR.isImageLogo(k)) return null;
            return TR.logoSlotSrc(k).then(function (src) { return src ? TR.U.loadLogo(src) : null; })
                .then(function (o) { if (o) TR.st.L[k] = o; }).catch(function () { /* drawn as missing */ });
        }));
    },

    // Every box lookup goes through the style's saved template (Placements
    // screen) so the preview, mockups, PDF and build agree.
    tplOf: function (p) { return (TR.st.TPL || {})[p && p.s] || null; },
    boxFor: function (it, p, color) { return TR.U.boxFor(it, p, color, TR.tplOf(p)); },
    // The colour is optional: given, that colour's own spot wins (boxes2[colour]).
    loc2: function (it, p, color) { return TR.U.loc2(it, p, TR.tplOf(p), color); },
    // Every extra logo (second, third ...), each { name, side, box, which }.
    locs: function (it, p, color) { return TR.U.locsOf(it, p, TR.tplOf(p), color); },
    locOf: function (it, p, color, which) { return TR.U.locOf(it, p, TR.tplOf(p), color, which); },
    styleBox: function (it, p) { return TR.U.templateBox(TR.tplOf(p), p, it.placement) || TR.U.defaultBox(p, it.placement); },

    // ---------- supplier stock and photos (SanMar) ----------
    // Which supplier a style comes from: where its swatches are hosted. 145
    // catalog styles are SanMar's, 16 Charles River's. The Worker says "login
    // not set" for a supplier it cannot reach, which reads as not checked,
    // never as out.
    supOf: function (p) {
        if (!p) return null;
        if (p.c.some(function (c) { return /cdnm\.sanmar\.com/.test(c[1] || ''); })) return 'sanmar';
        if (p.c.some(function (c) { return /charlesriverapparel\.com/.test(c[1] || ''); })) return 'cra';
        // Styles added 2026-11-23 use our own photos as swatches, so their
        // supplier comes from the brand: Charles River is Charles River's,
        // every other brand in the catalog is distributed by SanMar.
        if (/charles river/i.test(p.b || '')) return 'cra';
        // ASICS (the Rival II singlets, 2026-11-24) is bought from ASICS, not a
        // distributor this page can ask, so it has no stock check at all.
        if (/asics/i.test(p.b || '')) return null;
        if (p.b) return 'sanmar';
        return null;
    },
    SUP_NAME: { sanmar: 'SanMar', cra: 'Charles River' },
    supName: function (p) { return TR.SUP_NAME[TR.supOf(p)] || 'the supplier'; },

    // Once per style per page load; the Worker caches for 30 minutes.
    loadSupplier: function (styles) {
        var S = TR.st.SUP, L = TR.st.SUPL;
        var want = (styles || []).filter(function (s, i, a) { return a.indexOf(s) === i && TR.supOf(TR.st.P[s]) && !S[s] && !L[s]; });
        if (!want.length) return;
        want.forEach(function (s) { L[s] = 1; });
        var by = function (k) { return want.filter(function (s) { return TR.supOf(TR.st.P[s]) === k; }).join(','); };
        TR.api('/team-requests/supplier?styles=' + encodeURIComponent(by('sanmar')) + '&cra=' + encodeURIComponent(by('cra'))).then(function (j) {
            want.forEach(function (s) { delete L[s]; S[s] = (j.styles && j.styles[s]) || { error: j.error || ('HTTP ' + j.__status) }; });
            TR.paintStock();
        }).catch(function (e) { want.forEach(function (s) { delete L[s]; S[s] = { error: e.message }; }); TR.paintStock(); });
    },

    stockChecking: function () {
        return ((TR.st.rec && TR.st.rec.work.items) || []).some(function (it) { return TR.st.SUPL[it.style]; });
    },

    itemSizes: function (it, p) { return it.sizes && it.sizes.length ? it.sizes : TR.U.sizesFor(p, TR.st.CAT[p.s]); },

    // A chip's class and tooltip for one colour.
    stockState: function (it, p, n) {
        var sup = TR.st.SUP[p.s];
        if (!sup || sup.error) return { cls: '', title: '' };
        var sizes = TR.itemSizes(it, p), s = TR.U.stockOf(sup, n, sizes);
        if (s.state === 'unknown') return { cls: '', title: 'No ' + TR.supName(p) + ' data for this colour. ' };
        var list = sizes.filter(function (z) { return s.q[z] != null; }).map(function (z) { return z + ' ' + s.q[z]; }).join(', ');
        return { cls: s.state === 'ok' ? '' : 'st-' + s.state, title: TR.supName(p) + ' stock: ' + list + '. ' };
    },

    stockHtml: function (it, p) {
        var nm = TR.supName(p);
        if (!TR.supOf(p)) return '<span class="sub">' + (/asics/i.test(p.b || '') ? 'Ordered from ASICS, so its stock is not checked here. ASICS availability is on the B2B site.' : 'Stock not checked for this style.') + '</span>';
        var sup = TR.st.SUP[p.s];
        if (!sup) return '<span class="sub">Checking ' + nm + ' stock...</span>';
        if (sup.error) return '<span class="sub">' + nm + ' stock not checked (' + TR.esc(sup.error) + ').</span>';
        var sizes = TR.itemSizes(it, p), bad = [], unk = [];
        it.colors.forEach(function (n) {
            var s = TR.U.stockOf(sup, n, sizes);
            if (s.state === 'unknown') unk.push(n);
            else if (s.state !== 'ok') bad.push('<b class="st-' + s.state + '">' + TR.esc(n) + (s.state === 'out' ? ' out' : ' low') + '</b> (' + s.short.map(function (z) { return TR.esc(z[0]) + ' ' + z[1]; }).join(', ') + ')');
        });
        return nm + ' stock, checked ' + TR.ago(sup.at) + ': ' + (bad.length ? bad.join(' · ') : !it.colors.length ? 'no colours yet' : unk.length === it.colors.length ? 'nothing to compare' : unk.length ? 'the others are in stock in the core sizes' : 'every colour in stock in the core sizes') +
            (unk.length ? '. <span class="sub">No ' + nm + ' data for ' + TR.esc(unk.join(', ')) + '.</span>' : '');
    },

    stockProblems: function () {
        var out = [];
        ((TR.st.rec && TR.st.rec.work.items) || []).forEach(function (it) {
            var p = TR.st.P[it.style], sup = p && TR.st.SUP[p.s];
            if (!sup || sup.error) return;
            var sizes = TR.itemSizes(it, p);
            it.colors.forEach(function (n) {
                var s = TR.U.stockOf(sup, n, sizes);
                if (s.state === 'out' || s.state === 'low') out.push(p.n + ' in ' + n + ' is ' + (s.state === 'out' ? 'out of stock' : 'low') + ' at ' + TR.supName(p) + ' (' + s.short.map(function (z) { return z[0] + ' ' + z[1]; }).join(', ') + ')');
            });
        });
        return out;
    },

    // Supplier data arrives after the request is drawn. Update the stock
    // lines and chips IN PLACE, so it never steals focus from a field being
    // typed in; the Build tab is redrawn because its gate depends on it.
    paintStock: function () {
        var r = TR.st.rec; if (!r) return;
        if (TR.st.tab === 'build') {
            var a = document.activeElement;
            if (!(a && a.id === 'b-tag')) TR.paneBuild();
            return;
        }
        (r.work.items || []).forEach(function (it, i) {
            var p = TR.st.P[it.style], el = TR.$('stock-' + i); if (!p || !el) return;
            el.innerHTML = TR.stockHtml(it, p);
            var card = el.closest('.item'); if (!card) return;
            card.querySelectorAll('.chip.on[data-col]').forEach(function (b) {
                var st = TR.stockState(it, p, b.dataset.col);
                b.classList.remove('st-low', 'st-out'); if (st.cls) b.classList.add(st.cls);
                b.title = (TR.hasColor(p, b.dataset.col) ? '' : 'Not a colour of this product. ') + st.title + 'Click to remove';
            });
        });
        var nx = document.querySelector('.nextstep'); if (nx) nx.outerHTML = TR.nextHtml(r);
        var go = TR.$('next-go'); if (go) go.onclick = function () { TR.st.tab = go.dataset.tab; TR.renderDetail(); };
    },

    // SanMar's own photo of this colour, about three times sharper, for the
    // mockups. Used ONLY when it is the same shot as our catalog photo, because
    // Dan's boxes were measured on that one. Measured 2026-11-06 over 22
    // colours on 13 styles: our 420 px photos are shrunken copies of these,
    // trimmed shapes within 0.1%, outlines overlapping 99.1 to 100%. Any other
    // answer, or any failure, falls back to the catalog photo.
    photoUrl: function (u) { return CatalogClient._writeBase() + '/team-requests/photo?u=' + encodeURIComponent(u); },

    // The garment's own box, render_mockups.py's rule: R+G+B under 735.
    trimImg: function (img) {
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        var x = cv.getContext('2d'); x.drawImage(img, 0, 0);
        var d = x.getImageData(0, 0, w, h).data, x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (var y = 0; y < h; y++) {
            for (var i = 0; i < w; i++) {
                var k = (y * w + i) * 4;
                if (d[k] + d[k + 1] + d[k + 2] < 735) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            }
        }
        if (x1 < 0) return cv;
        var o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
        o.getContext('2d').drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
        return o;
    },

    hiRes: function (p, colorName, back) {
        var rec = TR.U.supplierColor(TR.st.SUP[p.s], colorName), url = rec && (back ? rec.b : rec.f);
        var c = p.c[TR.colorIdx(p, colorName)], cat = c && (back ? c[6] : c[2]);
        // ASICS has no supplier photo service, so its sharp copy sits beside the
        // catalog photo as "<name>-hi.jpg" (the same trim at full resolution,
        // 2026-11-24). The shape check below still decides whether it is used.
        var direct = false;
        if (!url && cat && /asics/i.test(p.b || '')) { url = String(cat).replace(new RegExp('[.]jpg([?]|$)'), '-hi.jpg$1'); direct = true; }
        if (!url || !cat) return Promise.resolve(null);
        // SanMar's photos come through the Worker (no CORS on their CDN); our
        // own Shopify files allow it, so they load straight.
        return Promise.all([TR.loadImg(direct ? url : TR.photoUrl(url)), TR.loadImg(cat)]).then(function (a) {
            var hi = TR.trimImg(a[0]), lo = TR.trimImg(a[1]);
            var r1 = hi.width / hi.height, r2 = lo.width / lo.height;
            return Math.abs(r1 - r2) / r2 <= 0.015 ? hi : null;
        }).catch(function () { return null; });
    },

    hexOf: function (p, color) { var c = p.c[TR.colorIdx(p, color)]; return c ? c[5] : '#888888'; },

    // Which logo goes on this colour: the customer's per colour pick, the
    // item's fixed choice, else whichever shows best. which 'f' front, 'x' second.
    logoOf: function (it, p, color, which) { return TR.U.resolveLogo(it, color, which, TR.st.L || {}, TR.hexOf(p, color)); },
    logoUrl: function (k) { return k && TR.st.L && TR.st.L[k] ? TR.st.L[k].url : null; },

    isImageLogo: function (slot) {
        var L = TR.st.rec.work.logos[slot]; if (!L) return false;
        var n = String(L.name || L.url || L.key || '') + ' ' + String(L.type || '');
        return !/\.(pdf|ai|eps)\b|application\/(pdf|postscript|illustrator)/i.test(n);
    },

    lbHtml: function (box, src, id) {
        var st = 'left:' + (box[0] * 100) + '%;top:' + (box[1] * 100) + '%;width:' + (box[2] * 100) + '%;height:' + (box[3] * 100) + '%' + (box[4] ? ';transform:rotate(' + box[4] + 'deg)' : '');
        return '<div class="lb"' + (id ? ' id="' + id + '"' : '') + ' style="' + st + '">' + (src ? '<img alt="" src="' + TR.esc(src) + '">' : '<span>LOGO</span>') + (id ? '<div class="h" id="' + id + '-h"></div>' : '') + '</div>';
    },

    // The front of a garment: its logo, plus every extra logo that prints on
    // the front (a sleeve, or both).
    mkHtml: function (p, colorName, box, logoSrc, id, extras) {
        var ci = TR.colorIdx(p, colorName), c = p.c[ci] || p.c[0];
        var lb = box ? TR.lbHtml(box, logoSrc, id) : '';
        (extras || []).forEach(function (e) { if (e && e.box) lb += TR.lbHtml(e.box, e.src, null); });
        return '<span class="mk"><img class="g" crossorigin="anonymous" alt="' + TR.esc(p.n + ' in ' + (c ? c[0] : '')) + '" src="' + TR.esc(c ? c[2] : p.img) + '">' + lb + '</span>';
    },

    // The back, with every back and back neck logo. Null when the colour has
    // no back photo, or the catalog marks it as one that takes no back logo.
    backHtml: function (it, p, colorName) {
        var ls = TR.locs(it, p, colorName).filter(function (l) { return l.side === 'b'; }), c = p.c[TR.colorIdx(p, colorName)];
        var spot = TR.nameSpot(it, p, colorName), nameBack = spot && spot.side === 'b';
        if ((!ls.length && !nameBack) || !c || !c[6]) return null;
        var lb = c[7] ? '' : ls.map(function (l) { var src = TR.logoUrl(TR.logoOf(it, p, colorName, l.which)); return src ? TR.lbHtml(l.box, src, null) : ''; }).join('');
        return '<span class="mk"><img class="g" crossorigin="anonymous" alt="' + TR.esc(p.n + ' in ' + c[0] + ', back') + '" src="' + TR.esc(c[6]) + '">' +
            lb + (nameBack ? TR.nameHtml(spot, TR.hexOf(p, colorName)) : '') + '</span>';
    },

    // The front preview of one colour, with everything that prints on it.
    frontOf: function (it, p, colorName, id, boxOverride) {
        var extras = TR.locs(it, p, colorName).filter(function (l) { return l.side === 'f'; })
            .map(function (l) { return { box: l.box, src: TR.logoUrl(TR.logoOf(it, p, colorName, l.which)) }; });
        var html = TR.mkHtml(p, colorName, boxOverride || TR.boxFor(it, p, colorName), TR.logoUrl(TR.logoOf(it, p, colorName, 'f')), id, extras);
        var spot = TR.nameSpot(it, p, colorName);
        return spot && spot.side === 'f' ? html.replace(/<\/span>$/, TR.nameHtml(spot, TR.hexOf(p, colorName)) + '</span>') : html;
    },

    // NAME PREVIEW (2026-11-23): where an offered name prints, drawn on the
    // staff mockup as an example name so it is obvious at a glance. Preview
    // only: the photos Build uploads never carry it. Boxes come from the same
    // placement zones as the logos; the right sleeve mirrors the sleeve box.
    nameSpot: function (it, p, colorName) {
        var n = it.names && it.names.on ? it.names : null; if (!n) return null;
        var spot = TR.nameSpotDefault(it, p, colorName, n);
        spot.color = (n.colorBy && n.colorBy[colorName]) || n.color || '#ffffff';
        // NAME unless staff typed a sample (owner, 2026-11-23: not SMITH on everything).
        spot.text = String(n.sample || 'NAME').toUpperCase();
        // Where staff dragged it ("Move name"), for the spot it was dragged for.
        var own = n.boxBy && n.boxBy[colorName];
        if (own && (n.boxWhereBy || {})[colorName] === n.where) spot.box = own;
        else if (n.box && n.boxWhere === n.where) spot.box = n.box;
        return spot;
    },
    nameSpotDefault: function (it, p, colorName, n) {
        var where = String(n.where || '').toLowerCase();
        var sl = TR.liveBox(p, 'sl'), bk = TR.liveBox(p, 'bk'), bn = TR.liveBox(p, 'bn'), fr = TR.boxFor(it, p, colorName);
        var c = p.c[TR.colorIdx(p, colorName)], hasBack = !!(c && c[6]);
        // A sleeve name runs DOWN the sleeve, so its box is a tall strip from
        // the sleeve logo's spot, which turns the text on its side.
        if (sl) var strip = [sl[0], sl[1], sl[2], Math.min(0.5, Math.max(sl[3], sl[2] * 2.8))];
        if (where === 'left sleeve' && sl) return { side: 'f', box: strip, where: n.where };
        if (where === 'right sleeve' && sl) return { side: 'f', box: [Math.max(0, 1 - strip[0] - strip[2]), strip[1], strip[2], strip[3]], where: n.where };
        // A style with a back photo but no back box in the catalog still gets
        // the name drawn, at the usual spots: across the shoulders, or just
        // under the collar.
        if (where === 'back neck' && hasBack) return { side: 'b', box: bn || [0.4, 0.1, 0.2, 0.05], where: n.where };
        if (where === 'back' && hasBack) {
            // ABOVE the back logo when there is one (owner, 2026-11-23), else
            // across the shoulders, a little way into the back box. Staff can
            // drag it anywhere with Move name.
            var bl = TR.locs(it, p, colorName).filter(function (l) { return l.side === 'b' && l.box; });
            var l2 = bl.filter(function (l) { return l.name === 'Back'; })[0] || bl[0];
            if (l2) { var nh = Math.max(0.06, l2.box[3] * 0.24); return { side: 'b', box: [l2.box[0], Math.max(0.02, l2.box[1] - nh - 0.015), l2.box[2], nh], where: n.where }; }
            if (bk) return { side: 'b', box: [bk[0], bk[1] + bk[3] * 0.15, bk[2], bk[3] * 0.26], where: n.where };
            if (bn) return { side: 'b', box: [0.3, bn[1] + bn[3] + 0.04, 0.4, 0.08], where: n.where };
            return { side: 'b', box: [0.28, 0.2, 0.44, 0.09], where: n.where };
        }
        if (where === 'front' && fr) return { side: 'f', box: [fr[0], Math.min(0.88, fr[1] + fr[3] + 0.03), fr[2], Math.max(0.05, fr[3] * 0.22)], where: n.where };
        // No box for that spot on this style: say where in a corner tag.
        return { side: 'f', box: null, where: n.where };
    },
    isDark: function (hex) {
        var h = String(hex || '#888').replace('#', ''); if (h.length === 3) h = h.replace(/(.)/g, '$1$1');
        var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
        return (0.299 * r + 0.587 * g + 0.114 * b) < 140;
    },
    nameHtml: function (spot, hex) {
        if (!spot.box) return '<span class="nmtag">Name: ' + TR.esc(String(spot.where).toLowerCase()) + '</span>';
        var b = spot.box, tall = b[3] > b[2] * 1.4;
        var st = 'left:' + (b[0] * 100) + '%;top:' + (b[1] * 100) + '%;width:' + (b[2] * 100) + '%;height:' + (b[3] * 100) + '%';
        // Back names print in Winner Bold, all caps (owner, 2026-11-23).
        var html = '<span class="nmlb' + (tall ? ' tall' : '') + (spot.side === 'b' ? ' winner' : '') + '" style="' + st + ';color:' + TR.esc(spot.color || '#ffffff') + '" title="Example name, ' + TR.esc(String(spot.where).toLowerCase()) + '"><i>' + TR.esc(spot.text || 'NAME') + '</i></span>';
        // A narrow spot is hard to find on a thumbnail, so an arrow tag points at it.
        if (b[2] < 0.14) {
            var right = b[0] + b[2] / 2 > 0.5, cy = (b[1] + b[3] / 2) * 100;
            html += '<span class="nmcall" style="top:' + cy + '%;' + (right ? 'right:' + ((1 - b[0]) * 100 + 1) + '%' : 'left:' + ((b[0] + b[2]) * 100 + 1) + '%') + '">' + (right ? 'Name &#9654;' : '&#9664; Name') + '</span>';
        }
        return html;
    },

    // colorIdx falls back to the first colour, which is right for a preview
    // and WRONG for a build: a colour the product does not carry would be
    // created as its first colour under the requested name, a black hoodie
    // called Kelly Green. So a build checks membership with these first.
    hasColor: function (p, name) { return p.c.some(function (c) { return c[0] === name; }); },
    unknownColors: function (it, p) { return it.colors.filter(function (n) { return !TR.hasColor(p, n); }); },

    colorIdx: function (p, name) {
        for (var i = 0; i < p.c.length; i++) if (p.c[i][0] === name) return i;
        return 0;
    },

    // ---------- products ----------
    paneProducts: function () {
        var w = TR.st.rec.work, pane = TR.$('pane');
        if (!TR.st.D) { pane.innerHTML = '<p class="empty">Loading the product catalog...</p>'; return; }
        var bfm = TR.st.rec.req && TR.st.rec.req.build_for_me;
        // Adding to a live store: what it carries already, for reference. A
        // style it carries is still built (owner, 2026-11-24), as its own
        // product named by its logo codes, never over the existing one.
        var st = TR.st.rec.req && TR.st.rec.req.mode === 'update' && TR.st.rec.req.store;
        var have = st && Array.isArray(st.existing_styles) ? st.existing_styles.map(function (s) { return String(s).toUpperCase(); }) : [];
        var dupes = (w.items || []).filter(function (it) { return have.indexOf(String(it.style).toUpperCase()) >= 0; }).map(function (it) { return it.style; });
        var haveHtml = st ? '<div class="msg">Adding to <b>' + TR.esc(st.name) + '</b>. ' +
            (have.length ? 'It already carries ' + have.length + (have.length === 1 ? ' style' : ' styles') + ': ' + have.map(function (s) { var p = TR.st.P[s]; return TR.esc(s + (p ? ' (' + p.n + ')' : '')); }).join(', ') + '.' : 'It carries no styles this page can read yet.') +
            (dupes.length ? ' Also in the store already: ' + TR.esc(dupes.join(', ')) + '. Build makes these as separate products, named by their logo codes.' : '') + '</div>' : '';
        // The starter set is a whole new store's worth of products, so it is
        // not offered when adding to a store that already exists.
        // The way back to what the customer sent, shown only once staff have
        // changed something (or removed one of their products).
        var r0 = TR.st.rec, changedAny = false;
        if (TR.hasCustomerVersion(r0)) {
            var styles = (w.items || []).map(function (it) { return String(it.style); });
            changedAny = (r0.req.items || []).some(function (o) { return styles.indexOf(String(o.style)) < 0; }) ||
                (w.items || []).some(function (it) { var o = TR.origItem(it.style); return !o || TR.itemDiff(it, o).length; });
        }
        var revertAll = changedAny ? '<div class="origbar"><span class="sub">You have changed this store from what the customer sent.</span>' +
            '<button type="button" class="btn" id="revert-all">Revert to customer\'s request</button></div>' : '';
        pane.innerHTML = TR.logoStripHtml() + revertAll + haveHtml + ((!w.items.length && !st) || bfm ? '<div class="msg">' + (bfm ? '<b>Build it for me:</b> the customer left the products to us. ' : '') +
                'Fill from the starter set for their group (' + TR.esc((TR.st.rec.req && TR.st.rec.req.group) || 'School sports team') + '): six proven styles in their main colour plus a neutral, priced with their fundraising. ' +
                '<button class="btn" type="button" id="fill-starter">Fill from starter set</button></div>' : '') +
            (w.items || []).map(function (it, i) { return TR.itemHtml(it, i); }).join('') +
            '<datalist id="pl-words"><option value="Full chest"><option value="Left chest"><option value="Front"><option value="Full back"><option value="Sleeve"></datalist>' +
            '<div class="adder"><label class="f" for="add-q">Add a product</label><input type="search" id="add-q" placeholder="Search by name or style code, e.g. hoodie or DT6100" autocomplete="off"><div class="res hidden" id="add-res"></div></div>';
        (w.items || []).forEach(function (it, i) { TR.wireItem(it, i); });
        TR.wireAdder();
        TR.wireUploads(pane);
        var tl = TR.$('to-logos'); if (tl) tl.onclick = function () { TR.st.tab = 'logos'; TR.renderDetail(); };
        // Both ask twice: a revert throws away staff edits (the history keeps the record).
        var ra = TR.$('revert-all'); if (ra) TR.arm(ra, 'Sure? Undo every change', function () { TR.revert('all'); });
        pane.querySelectorAll('[data-orig]').forEach(function (b) { TR.arm(b, 'Sure? Undo changes', function () { TR.revert(b.dataset.orig); }); });
        var fs = TR.$('fill-starter'); if (fs) fs.onclick = TR.fillStarter;
        // Keep the colour list open across the redraw a toggle causes.
        if (TR.st.openCols != null) {
            var oc = document.querySelector('.item[data-i="' + TR.st.openCols + '"] [data-more]');
            TR.st.openCols = null;
            if (oc) oc.click();
        }
    },

    itemHtml: function (it, i) {
        var p = TR.st.P[it.style];
        if (!p) {
            return '<div class="item"><div></div><div><div class="name">' + TR.esc(it.style) + '</div><p class="bad">This style is no longer in the builder catalog, so it cannot be previewed or built. Remove it or swap it for a current style.</p><div class="bar"><button class="btn danger" type="button" data-rm="' + i + '">Remove</button></div></div></div>';
        }
        var cat = TR.st.CAT[it.style];
        if (it.sizes == null) it.sizes = TR.U.sizesFor(p, cat);
        if (!it.cost && TR.st.costs[it.style]) it.cost = TR.st.costs[it.style];
        var first = TR.selColor(it) || it.colors[0] || (p.c[0] && p.c[0][0]);
        var problems = [];
        if (!it.colors.length) problems.push('Pick at least one colour.');
        var unknown = TR.unknownColors(it, p);
        if (unknown.length) problems.push('Not a colour this product comes in: ' + unknown.map(TR.esc).join(', ') + '. Remove it and pick the right one from + colour.');
        if (!it.sizes.length) problems.push('The catalog does not say which sizes this comes in. Type them in.');
        var slots = Object.keys(TR.st.rec.work.logos || {});
        return '<div class="item" data-i="' + i + '">' +
            '<div><div class="thumbs" id="thumb-' + i + '">' + TR.frontOf(it, p, first) + (TR.backHtml(it, p, first) || '') + '</div>' +
                '<div class="thumbcap">' + TR.esc(first || '') + (TR.selColor(it) ? '' : (it.colors.length > 1 ? ' (first colour)' : '')) + '</div></div>' +
            '<div><div class="itemhead"><div class="name">' + TR.esc(p.n) + ' <span class="sub">' + TR.esc(p.s) + ' · ' + TR.esc(cat) + (p.z ? ' · ' + TR.esc(p.z) : '') + '</span></div>' +
                '<button class="btn danger quiet" type="button" data-rm="' + i + '">Remove</button></div>' +
            '<div class="sec"><h4>Colours</h4>' + TR.colorTabsHtml(it, i) + TR.colorStripHtml(it, p) +
                '<div class="wide"><label class="f">Colours</label><div class="chips">' + it.colors.map(function (n) {
                    var known = TR.hasColor(p, n), c = known ? p.c[TR.colorIdx(p, n)] : null, st = TR.stockState(it, p, n);
                    return '<button type="button" class="chip on' + (known ? '' : ' unk') + (st.cls ? ' ' + st.cls : '') + '" data-col="' + TR.esc(n) + '" title="' + TR.esc((known ? '' : 'Not a colour of this product. ') + st.title + 'Click to remove') + '"><i style="background:' + (c ? c[5] : 'transparent') + '"></i>' + TR.esc(n) + ' ×</button>';
                }).join('') + '<button type="button" class="chip" data-more="1">+ colour</button></div><div class="stockline" id="stock-' + i + '">' + TR.stockHtml(it, p) + '</div><div class="allcols hidden" id="allcols-' + i + '"></div></div>' +
            '</div>' +
            '<div class="sec"><h4>Sizes and price</h4><div class="grid">' +
                '<div><label class="f" for="sz-' + i + '">Sizes</label><input type="text" id="sz-' + i + '" value="' + TR.esc(it.sizes.join(', ')) + '" style="width:100%"></div>' +
                '<div><label class="f" for="pr-' + i + '">Price</label><input type="number" min="0" step="0.01" id="pr-' + i + '" value="' + (it.price || '') + '" style="width:100%"></div>' +
                '<div><label class="f" for="co-' + i + '">Our cost</label><input type="number" min="0" step="0.01" id="co-' + i + '" value="' + (it.cost || '') + '" placeholder="' + (TR.st.costs[it.style] ? TR.st.costs[it.style] : '') + '" style="width:100%"></div>' +
            '</div>' +
            '<div class="money" id="mo-' + i + '">' + TR.moneyHtml(it) + '</div></div>' +
            (problems.length ? '<p class="bad">' + problems.join(' ') + '</p>' : '') +
            // One line per logo: where it sits, the button that moves it, and
            // the logo picker when there is more than one logo to pick from.
            '<div class="sec"><h4>Logos</h4>' +
            '<div class="bar"><span class="where">Front: <b>' + TR.esc(it.placement || 'default placement') + '</b>' + TR.tiltNote(it) + '</span>' +
            '<button class="btn" type="button" data-place="' + i + '">Move logo</button>' +
            (slots.length > 1 ? TR.logoSelect('lg-' + i, (TR.selColor(it) && ((it.logoBy || {})[TR.selColor(it)] || {}).f) || it.logo, 'Front logo') : '') + '</div>' +
            TR.extrasHtml(it, i, p, slots) +
            (it.logoBy && Object.keys(it.logoBy).length ? '<p class="sub" style="margin:6px 0 0">The customer picked which logo goes on each colour. Choosing a logo above replaces their picks.</p>' : '') +
            '</div>' +
            '<div class="sec"><h4>Names</h4>' + TR.namesHtml(it, i) + '</div>' +
            TR.origLineHtml(it, i) +
            '</div></div>';
    },

    // ---------- extra logos (owner, 2026-12-10) ----------
    // Any number of extra logos per product, on any spot, the same spot as
    // often as staff like: front, back, back neck, sleeve, the other sleeve. No charge unless staff type one, and a charge
    // is added to what every unit sells for (TR.U.sellPrice).
    extrasHtml: function (it, i, p, slots) {
        var spots = TR.U.extraSpots(p); if (!spots.length) return '';
        var ex = TR.U.extrasOf(it), sel = TR.selColor(it);
        var rows = ex.map(function (e, n) {
            var m = TR.U.moreOf(it, e.which);
            var pick = e.which === 'x' ? (sel && ((it.logoBy || {})[sel] || {}).x) || it.logo2 : (sel && m.by && m.by[sel]) || m.logo;
            var id = i + '-' + e.which, ch = TR.U.chargeOf(it, e.which);
            return '<div class="bar"><span class="where">' + (n ? 'Logo ' + (n + 2) : 'Second logo') + '</span>' +
                '<select id="lat-' + id + '" aria-label="Where this logo prints">' + spots
                    .map(function (k) { return '<option' + (k === e.at ? ' selected' : '') + '>' + TR.esc(k) + '</option>'; }).join('') + '</select>' +
                '<button class="btn" type="button" data-placex="' + TR.esc(e.which) + '">Move</button>' +
                (slots.length > 1 ? TR.logoSelect('lx-' + id, pick, e.at) : '') +
                '<label class="sub" for="lch-' + id + '">Charge $</label><input type="number" min="0" step="0.01" id="lch-' + id + '" value="' + (ch || '') + '" placeholder="0" style="width:70px" title="Added to the price of every unit. Blank or 0 is no charge.">' +
                '<button class="btn" type="button" data-rmx="' + TR.esc(e.which) + '">Remove</button></div>';
        }).join('');
        // Every spot, every time: a spot can carry more than one logo. The
        // Worker keeps the second logo plus six more (teamreq.js), so the page
        // stops offering at seven rather than let an eighth vanish on save.
        var MAX = 7, free = ex.length < MAX ? spots : [];
        if (!free.length) return rows + '<p class="sub" style="margin:6px 0 0">' + MAX + ' extra logos is the most one product can carry.</p>';
        var add = free.length ? '<div class="bar"><span class="where">' + (ex.length ? 'Another logo' : 'Second logo') + '</span><select id="ladd-' + i + '" aria-label="Add a logo"><option value="">' + (ex.length ? 'Add a logo...' : 'None') + '</option>' +
            free.map(function (k) { return '<option>' + TR.esc(k) + '</option>'; }).join('') + '</select>' +
            (ex.length ? '' : '<span class="sub">no charge unless you set one</span>') + '</div>' : '';
        return rows + add;
    },
    addExtra: function (it, at) {
        if (!it.second_logo) { it.second_logo = at; it.logo2 = 'auto'; it.boxes2 = {}; it.charge2 = 0; return; }
        it.more = (it.more || []).concat([{ at: at, logo: 'auto', boxes: {}, by: {}, charge: 0 }]);
    },
    // Removing the second logo promotes the next one into its place, with
    // its own logo, moves, per colour picks and charge, so nothing else moves.
    removeExtra: function (it, which) {
        if (which !== 'x') { var j = Number(which.slice(1)); if (it.more) it.more.splice(j, 1); return; }
        var m = (it.more || []).shift();
        Object.keys(it.logoBy || {}).forEach(function (c) { it.logoBy[c].x = m && m.by && m.by[c] || ''; });
        it.second_logo = m ? m.at : ''; it.logo2 = m ? m.logo || 'auto' : 'auto';
        it.boxes2 = m ? m.boxes || {} : {}; it.charge2 = m ? Number(m.charge) || 0 : 0;
    },
    wireExtras: function (card, it, i) {
        TR.U.extrasOf(it).forEach(function (e) {
            var id = i + '-' + e.which, m = TR.U.moreOf(it, e.which);
            var at = TR.$('lat-' + id);
            // A new spot starts from that spot's own box, not the old one's.
            if (at) at.addEventListener('change', function () {
                if (e.which === 'x') { it.second_logo = this.value; it.boxes2 = {}; } else { m.at = this.value; m.boxes = {}; }
                TR.touch(); TR.paneProducts();
            });
            var lx = TR.$('lx-' + id);
            if (lx) lx.addEventListener('change', function () {
                var c = TR.selColor(it), v = this.value;
                if (e.which === 'x') {
                    if (c) { it.logoBy = it.logoBy || {}; it.logoBy[c] = it.logoBy[c] || {}; it.logoBy[c].x = v === 'auto' ? '' : v; }
                    else { it.logo2 = v; Object.keys(it.logoBy || {}).forEach(function (k) { it.logoBy[k].x = ''; }); }
                } else if (c) { m.by = m.by || {}; m.by[c] = v === 'auto' ? '' : v; }
                else { m.logo = v; m.by = {}; }
                TR.touch(); TR.paneProducts();
            });
            var ch = TR.$('lch-' + id);
            if (ch) ch.addEventListener('input', function () {
                var v = Math.max(0, Number(this.value) || 0);
                if (e.which === 'x') it.charge2 = v; else m.charge = v;
                TR.touch(); TR.$('mo-' + i).innerHTML = TR.moneyHtml(it);
            });
        });
        card.querySelectorAll('[data-placex]').forEach(function (b) { b.onclick = function () { TR.openPlacement2(i, b.dataset.placex); }; });
        card.querySelectorAll('[data-rmx]').forEach(function (b) { b.onclick = function () { TR.removeExtra(it, b.dataset.rmx); TR.touch(); TR.paneProducts(); }; });
        var add = TR.$('ladd-' + i);
        if (add) add.addEventListener('change', function () { if (this.value) { TR.addExtra(it, this.value); TR.touch(); TR.paneProducts(); } });
    },

    // One quiet line per product: what staff changed from the customer's
    // request and the way back, or that staff added it.
    origLineHtml: function (it, i) {
        if (!TR.hasCustomerVersion(TR.st.rec)) return '';
        var o = TR.origItem(it.style);
        if (!o) return '<div class="origline"><span class="tag">Added by staff</span></div>';
        var d = TR.itemDiff(it, o);
        if (!d.length) return '';
        return '<div class="origline"><span class="sub">Changed from the customer\'s request: ' + TR.esc(d.join(', ')) + '</span>' +
            '<button type="button" class="btn" data-orig="' + TR.esc(it.style) + '" style="padding:2px 8px">Customer\'s version</button></div>';
    },

    // ---------- per colour settings (owner, 2026-11-23) ----------
    // Each product card has colour tabs. "All colours" edits the product;
    // a colour tab edits that colour only: front logo spot and logo, second
    // logo spot and logo, name colour and spot. Kept by style so removing a
    // product does not move another card's tab.
    selColor: function (it) {
        var c = (TR.st.cardColor || {})[it.style];
        return c && it.colors.indexOf(c) >= 0 ? c : null;
    },
    colorOwn: function (it, c) {
        var n = it.names || {}, by = (it.logoBy || {})[c] || {};
        var more = (it.more || []).some(function (m) { return (m.boxes && m.boxes[c]) || (m.by && m.by[c]); });
        return !!((it.boxes && it.boxes[c]) || (it.boxes2 && it.boxes2[c]) || by.f || by.x || more || (n.colorBy && n.colorBy[c]) || (n.boxBy && n.boxBy[c]));
    },
    clearColor: function (it, c) {
        if (it.boxes) delete it.boxes[c];
        if (it.boxes2) delete it.boxes2[c];
        (it.more || []).forEach(function (m) { if (m.boxes) delete m.boxes[c]; if (m.by) delete m.by[c]; });
        if (it.logoBy) delete it.logoBy[c];
        if (it.names && it.names.colorBy) delete it.names.colorBy[c];
        if (it.names && it.names.boxBy) delete it.names.boxBy[c];
        if (it.names && it.names.boxWhereBy) delete it.names.boxWhereBy[c];
    },
    // EVERY COLOUR AT ONCE (owner, 2026-11-23: "I should be able to see both
    // colors"). A small front, and back when something prints there, per
    // colour, each with everything that colour carries; click to edit it.
    colorStripHtml: function (it, p) {
        var cols = it.colors.filter(function (n) { return TR.hasColor(p, n); });
        if (!cols.length) return '';
        var sel = TR.selColor(it), many = cols.length > 1, main = TR.mainOf(it, p);
        return '<div class="cstrip">' + cols.map(function (n) {
            var back = TR.hasBack(it, p, n);
            var btn = function (isBack, label) {
                var on = main.color === n && !!main.back === isBack;
                return '<button type="button" class="mbtn' + (on ? ' on' : '') + '" data-main="' + TR.esc(n) + '" data-mback="' + (isBack ? 1 : 0) + '"' + (on ? ' aria-pressed="true"' : '') + '>' + label + '</button>';
            };
            return '<div class="cst' + (sel === n ? ' on' : '') + (main.color === n ? ' ismain' : '') + '">' +
                (many ? '<button type="button" class="cpick" data-ctab="' + TR.esc(n) + '" title="Edit ' + TR.esc(n) + '">' : '<div class="cpick">') +
                '<span class="cpics">' + TR.frontOf(it, p, n) + (TR.backHtml(it, p, n) || '') + '</span><span class="cname">' + TR.esc(n) + (TR.colorOwn(it, n) ? ' <i class="own"></i>' : '') + '</span>' +
                (many ? '</button>' : '</div>') +
                '<div class="cmain"><span>Main photo</span>' + btn(false, 'Front') + (back ? btn(true, 'Back') : '') + '</div></div>';
        }).join('') + '</div>';
    },
    // The picture Build puts first: staff's pick while it still exists, else
    // the first colour's front, which is what Shopify would show anyway.
    mainOf: function (it, p) {
        var m = it.main;
        if (m && it.colors.indexOf(m.color) >= 0 && (!m.back || TR.hasBack(it, p, m.color))) return { color: m.color, back: !!m.back };
        return { color: it.colors[0], back: false };
    },
    colorTabsHtml: function (it, i) {
        if (it.colors.length < 2) return '';
        var sel = TR.selColor(it);
        return '<div class="coltabs" role="tablist" aria-label="Edit which colour">' +
            '<button type="button" class="ctab' + (sel ? '' : ' on') + '" data-ctab="">All colours</button>' +
            it.colors.map(function (c) { return '<button type="button" class="ctab' + (sel === c ? ' on' : '') + '" data-ctab="' + TR.esc(c) + '">' + TR.esc(c) + (TR.colorOwn(it, c) ? ' <i class="own" title="Has its own settings"></i>' : '') + '</button>'; }).join('') +
            (sel && TR.colorOwn(it, sel) ? '<button type="button" class="btn" id="csame-' + i + '" style="padding:2px 8px;margin-left:6px">Same as all colours</button>' : '') +
            (sel ? '<span class="sub" style="margin-left:6px">Changes below apply to ' + TR.esc(sel) + ' only</span>' : '') + '</div>';
    },

    // NAMES (2026-11-23): an optional name on the garment, typed by each buyer
    // at checkout. Build gives the product the same option and page template
    // as the live Canton parkas. Off by default; the customer may have asked.
    NAME_WHERE: ['Left sleeve', 'Right sleeve', 'Back', 'Back neck', 'Front', 'Left leg'],
    namesHtml: function (it, i) {
        var n = it.names && it.names.on ? it.names : null;
        return '<div class="bar"><label class="where" style="display:flex;gap:6px;align-items:center" title="Each buyer types their name when they order"><input type="checkbox" id="nm-' + i + '"' + (n ? ' checked' : '') + '> Names</label>' +
            (n ? '<select id="nmw-' + i + '" aria-label="Where the name prints">' + TR.NAME_WHERE.concat(TR.NAME_WHERE.indexOf(n.where) < 0 ? [n.where] : []).map(function (w) {
                    return '<option' + (w === n.where ? ' selected' : '') + '>' + TR.esc(w) + '</option>'; }).join('') + '</select>' +
                '<label class="sub" style="display:flex;gap:4px;align-items:center">+$<input type="number" min="0" step="0.01" id="nmp-' + i + '" value="' + n.price + '" style="width:64px" aria-label="Extra for a name"></label>' +
                '<input type="text" id="nms-' + i + '" value="' + TR.esc(n.sample || '') + '" placeholder="Sample" maxlength="20" style="width:110px;text-transform:uppercase" aria-label="Sample name for the preview" title="A sample name for the preview, e.g. the coach">' +
                '<button class="btn" type="button" id="nmm-' + i + '">Move name</button>' +
                // Colour: white by default; white and black one click away, any other from the picker.
                '<span class="nmcols" role="group" aria-label="Name colour"><span class="sub">Colour</span>' + [['#ffffff', 'White'], ['#111111', 'Black']].map(function (c) {
                    return '<button type="button" class="nmsw' + (TR.nameColorOf(it) === c[0] ? ' on' : '') + '" data-nmc="' + c[0] + '" title="' + c[1] + '" style="background:' + c[0] + '"></button>';
                }).join('') + '<label class="nmother" title="Any other colour">Other<input type="color" id="nmc-' + i + '" value="' + TR.esc(TR.nameColorOf(it)) + '" aria-label="Other name colour"></label></span>' : '') + '</div>';
    },
    // The name colour on the tab being edited: that colour's own, else the product's, else white.
    nameColorOf: function (it) {
        var n = it.names || {}, sel = TR.selColor(it);
        return (sel && n.colorBy && n.colorBy[sel]) || n.color || '#ffffff';
    },
    wireNames: function (it, i) {
        var box = TR.$('nm-' + i); if (!box) return;
        box.onchange = function () { it.names = this.checked ? { on: true, price: 15, where: 'Left sleeve' } : null; TR.touch(); TR.paneProducts(); };
        var w = TR.$('nmw-' + i); if (w) w.onchange = function () { it.names.where = this.value; TR.touch(); TR.paneProducts(); };
        var p = TR.$('nmp-' + i); if (p) p.oninput = function () { it.names.price = Math.max(0, Number(this.value) || 0); TR.touch(); };
        var mv = TR.$('nmm-' + i); if (mv) mv.onclick = function () { TR.openNameMove(i); };
        var sm = TR.$('nms-' + i);
        if (sm) sm.onchange = function () { it.names.sample = this.value.trim(); if (!it.names.sample) delete it.names.sample; TR.touch(); TR.paneProducts(); };
        var setColor = function (c) {
            var sel = TR.selColor(it);
            if (sel) { it.names.colorBy = it.names.colorBy || {}; it.names.colorBy[sel] = c; } else it.names.color = c;
            TR.touch(); TR.paneProducts();
        };
        var bar = box.closest('.bar');
        bar.querySelectorAll('[data-nmc]').forEach(function (b) { b.onclick = function () { setColor(b.dataset.nmc); }; });
        var cp = TR.$('nmc-' + i); if (cp) cp.onchange = function () { setColor(this.value.toLowerCase()); };
    },

    // A logo is called by its Logo Master Folder code (owner, 2026-11-23):
    // "D055", not "Main logo" or "logo2". Until it has one, "Logo 1",
    // "Logo 2"... in upload order, so it is still clear which is which.
    logoName: function (k) {
        var logos = (TR.st.rec && TR.st.rec.work && TR.st.rec.work.logos) || {}, L = logos[k];
        if (L && L.code) return String(L.code).toUpperCase();
        var i = Object.keys(logos).indexOf(k);
        return 'Logo ' + (i >= 0 ? i + 1 : '?');
    },
    logoSelect: function (id, value, label) {
        var logos = TR.st.rec.work.logos || {};
        return '<select id="' + id + '" aria-label="' + label + '"><option value="auto"' + (!value || value === 'auto' ? ' selected' : '') + '>' + label + ': auto, best on each colour</option>' +
            Object.keys(logos).map(function (k) { return '<option value="' + k + '"' + (k === value ? ' selected' : '') + '>' + label + ': ' + TR.esc(TR.logoName(k)) + '</option>'; }).join('') + '</select>';
    },

    // The price check. The builder adds the team's fundraising percentage on
    // top of the base price, so the team's share comes off the top before
    // our margin. Cost is ours and never leaves this page or the Worker.
    moneyHtml: function (it) {
        // The store sells at the garment price plus any extra logo charges.
        var price = TR.U.sellPrice(it), cost = Number(it.cost) || 0, lc = TR.U.logoCharges(it);
        var sells = lc && price ? 'Sells at $' + price.toFixed(2) + ' (with $' + lc.toFixed(2) + ' for logos) · ' : '';
        var pct = Number((TR.st.rec.req || {}).fundraising_pct) || 0;
        var team = pct ? price - price / (1 + pct / 100) : 0;
        if (!price) return '<span class="sub">Set a price to see the margin.</span>';
        if (!cost) return sells + (pct ? 'Team fundraising $' + team.toFixed(2) + ' (' + pct + '%) · ' : '') + '<span class="sub">Add our cost to see the margin.</span>';
        var m = price - team - cost, mp = m / price * 100;
        var cls = m <= 0 ? 'neg' : mp < 25 ? 'thin' : 'okm';
        return sells + (pct ? 'Team fundraising $' + team.toFixed(2) + ' · ' : '') + '<span class="' + cls + '">Our margin $' + m.toFixed(2) + ' (' + mp.toFixed(0) + '%)</span>' + (m <= 0 ? ' · <b>selling at a loss</b>' : mp < 25 ? ' · thin' : '');
    },

    // ", moved" or ", tilted 8 degrees", so the card says what was changed
    // without opening the editor.
    tiltNote: function (it) {
        var b = it.boxes || {}, keys = Object.keys(b);
        if (!keys.length) return '';
        var t = keys.map(function (k) { return b[k][4] || 0; }).filter(function (a) { return a; });
        return t.length ? ', moved and tilted ' + Math.abs(t[0]) + '\u00b0' : ', moved';
    },

    wireItem: function (it, i) {
        var card = document.querySelector('.item[data-i="' + i + '"]') || document.querySelector('[data-rm="' + i + '"]').closest('.item');
        var rm = card.querySelector('[data-rm]');
        if (rm) TR.arm(rm, 'Sure? Remove it', function () { TR.st.rec.work.items.splice(i, 1); TR.touch(); TR.paneProducts(); });
        var p = TR.st.P[it.style]; if (!p) return;
        card.querySelectorAll('.chip.on').forEach(function (b) {
            TR.arm(b, 'Remove ' + b.dataset.col + '?', function () { it.colors = it.colors.filter(function (n) { return n !== b.dataset.col; }); if (it.boxes) delete it.boxes[b.dataset.col]; TR.touch(); TR.paneProducts(); });
        });
        card.querySelector('[data-more]').onclick = function () {
            var box = TR.$('allcols-' + i);
            if (!box.classList.contains('hidden')) { box.classList.add('hidden'); return; }
            box.innerHTML = '<div class="chips">' + p.c.filter(function (c) { return !c[4]; }).map(function (c) {
                var on = it.colors.indexOf(c[0]) >= 0, st = TR.stockState(it, p, c[0]);
                return '<button type="button" class="chip' + (on ? ' on' : '') + (st.cls ? ' ' + st.cls : '') + '" title="' + TR.esc(st.title) + '" data-add="' + TR.esc(c[0]) + '"><i style="background:' + c[5] + '"></i>' + TR.esc(c[0]) + '</button>';
            }).join('') + '</div>';
            box.classList.remove('hidden');
            box.querySelectorAll('[data-add]').forEach(function (b) {
                b.onclick = function () {
                    var n = b.dataset.add, k = it.colors.indexOf(n);
                    if (k >= 0) it.colors.splice(k, 1); else it.colors.push(n);
                    TR.st.openCols = i; TR.touch(); TR.paneProducts();
                };
            });
        };
        TR.wireNames(it, i);
        TR.$('sz-' + i).addEventListener('change', function () {
            it.sizes = this.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); TR.touch(); TR.paneProducts();
        });
        TR.$('pr-' + i).addEventListener('input', function () { it.price = Number(this.value) || 0; TR.touch(); TR.$('mo-' + i).innerHTML = TR.moneyHtml(it); });
        TR.$('co-' + i).addEventListener('input', function () { it.cost = Number(this.value) || 0; TR.touch(); TR.$('mo-' + i).innerHTML = TR.moneyHtml(it); });
        // A staff choice applies to every colour, so it replaces the
        // customer's per colour picks for that logo position.
        var clearBy = function (which) { Object.keys(it.logoBy || {}).forEach(function (c) { it.logoBy[c][which] = ''; }); };
        // On a colour tab the choice is that colour's own (logoBy); on All
        // colours it is the product's, and replaces the per colour picks.
        var setBy = function (which, v) { var c = TR.selColor(it); it.logoBy = it.logoBy || {}; it.logoBy[c] = it.logoBy[c] || {}; it.logoBy[c][which] = v === 'auto' ? '' : v; };
        var lg = TR.$('lg-' + i);
        if (lg) lg.addEventListener('change', function () { if (TR.selColor(it)) setBy('f', this.value); else { it.logo = this.value; clearBy('f'); } TR.touch(); TR.paneProducts(); });
        var lx = TR.$('lx-' + i);
        if (lx) lx.addEventListener('change', function () { if (TR.selColor(it)) setBy('x', this.value); else { it.logo2 = this.value; clearBy('x'); } TR.touch(); TR.paneProducts(); });
        // colour tabs
        card.querySelectorAll('[data-ctab]').forEach(function (b) {
            b.onclick = function () { TR.st.cardColor = TR.st.cardColor || {}; TR.st.cardColor[it.style] = b.dataset.ctab || null; TR.paneProducts(); };
        });
        var cs = TR.$('csame-' + i); if (cs) cs.onclick = function () { TR.clearColor(it, TR.selColor(it)); TR.touch(); TR.paneProducts(); };
        card.querySelectorAll('[data-main]').forEach(function (b) {
            b.onclick = function () { it.main = { color: b.dataset.main, back: b.dataset.mback === '1' }; TR.touch(); TR.paneProducts(); };
        });
        TR.wireExtras(card, it, i);
        card.querySelector('[data-place]').onclick = function () { TR.openPlacement(i); };
    },

    // ---------- starter sets (the back office runbook, step 2) ----------
    STARTER: {
        'Track & XC': ['PC380', 'ST350LS', 'DT6100', '9904', 'DT1800', 'C402'],
        'School sports team': ['NL6010', 'DT6100', 'S6000', 'DT6107', 'C402', '92001'],
        'Run club': ['ST350', 'LST350', 'ST350LS', 'LST356', 'ST850', 'NKFB6444'],
        'School or PTO': ['PC380', 'PC380Y', 'DT6100', 'PC78YH', 'DT1800', 'BP60'],
        'Business or organization': ['BC3001CVC', 'DT6100', 'ST850', 'K500', 'F223', 'C402'],
        'Charity, race or event': ['PC450', 'PC380', 'DT6100', 'DT6104', 'ST850', 'C402'],
    },

    // The colour family code of the team's main colour. A colour that was
    // not listed arrives as "NOT LISTED: <name> ~ closest <family>".
    mainFamily: function () {
        var q = TR.st.rec.req || {}, name = String((q.team_colors && q.team_colors.main) || ''), m = name.match(/closest (.+)$/);
        if (m) name = m[1];
        var f = (TR.st.D.fam || []).filter(function (x) { return x[1].toLowerCase() === name.trim().toLowerCase(); })[0];
        return f ? f[0] : '';
    },

    fillStarter: function () {
        var w = TR.st.rec.work, q = TR.st.rec.req || {};
        var styles = TR.STARTER[q.group] || TR.STARTER['School sports team'];
        var fam = TR.mainFamily(), pct = Number(q.fundraising_pct) || 0;
        // A light logo reads on black, a dark one on white or grey heather.
        var main = TR.st.L && (TR.st.L.main || TR.st.L[Object.keys(TR.st.L)[0]]), light = false;
        if (main && main.samples.length) {
            var lum = main.samples.reduce(function (a, s) { return a + (0.299 * s[0] + 0.587 * s[1] + 0.114 * s[2]) / 255; }, 0) / main.samples.length;
            light = lum > 0.6;
        }
        var neutrals = light ? ['BK'] : ['WH', 'GH'];
        var best = function (p, codes) {
            var pool = p.c.filter(function (c) { return !c[4] && codes.indexOf(c[8]) >= 0; });
            pool.sort(function (a, b) { return codes.indexOf(a[8]) - codes.indexOf(b[8]) || (a[9] || 0) - (b[9] || 0); });
            return pool[0] ? pool[0][0] : null;
        };
        var added = [], missing = [];
        styles.forEach(function (st) {
            var p = TR.st.P[st]; if (!p) { missing.push(st); return; }
            if (w.items.some(function (it) { return it.style === st; })) return;
            var cat = TR.st.CAT[st], one = /Headwear|Bags/.test(cat || '');
            var cols = [];
            var a = fam ? best(p, [fam]) : null; if (a) cols.push(a);
            if (!one || !cols.length) { var n = best(p, neutrals); if (n && cols.indexOf(n) < 0) cols.push(n); }
            if (!cols.length && p.c[0]) cols.push(p.c[0][0]);
            w.items.push({
                style: st, colors: one ? cols.slice(0, 1) : cols, placement: p.ch || p.pm === 'fc' ? 'Full chest' : 'Front',
                second_logo: '', price: Math.ceil((p.m || 0) * (1 + pct / 100)), sizes: null, boxes: {}, logo: 'auto', logo2: 'auto', logoBy: {},
            });
            added.push(p.n);
        });
        TR.touch(); TR.paneProducts();
        TR.flash('Added ' + added.length + ' from the ' + (q.group || 'School sports team') + ' starter set' + (fam ? '' : ', with neutral colours only because the main colour did not match a family') + '.' + (missing.length ? ' Not in the catalog: ' + missing.join(', ') + '.' : '') + ' Check them, then Save.', missing.length ? 'warn' : 'ok');
    },

    wireAdder: function () {
        var q = TR.$('add-q'), res = TR.$('add-res');
        q.addEventListener('input', function () {
            var s = this.value.trim().toLowerCase();
            if (s.length < 2) { res.classList.add('hidden'); return; }
            // Letters and digits only on both sides, so "pack n go" finds
            // "Pack-N-Go®" and "posicharge" finds "PosiCharge®". Every word
            // typed must appear; order does not matter.
            var flat = function (t) { return String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
            var words = flat(s).split(' ').filter(Boolean);
            var hits = [];
            Object.keys(TR.st.P).forEach(function (k) {
                var p = TR.st.P[k], hay = flat(p.n + ' ' + p.s + ' ' + TR.st.CAT[k]), tight = hay.replace(/ /g, '');
                if (words.every(function (w) { return hay.indexOf(w) >= 0 || tight.indexOf(w) >= 0; }) || tight.indexOf(words.join('')) >= 0) hits.push(p);
            });
            hits.sort(function (a, b) { return (b.u || 0) - (a.u || 0); });
            res.innerHTML = hits.slice(0, 14).map(function (p) {
                return '<button type="button" data-s="' + TR.esc(p.s) + '"><img alt="" src="' + TR.esc(p.img) + '"><span><b>' + TR.esc(p.n) + '</b><br><span class="sub">' + TR.esc(p.s) + ' · ' + TR.esc(TR.st.CAT[p.s]) + ' · $' + p.m + '</span></span></button>';
            }).join('') || '<p class="empty">No match.</p>';
            res.classList.remove('hidden');
            res.querySelectorAll('button').forEach(function (b) {
                b.onclick = function () {
                    var p = TR.st.P[b.dataset.s];
                    // The same price the customer builder shows: the catalog list price
                    // plus the team's fundraising markup, rounded up to a dollar.
                    var pct = Number((TR.st.rec.req || {}).fundraising_pct) || 0;
                    TR.st.rec.work.items.push({ style: p.s, colors: [], placement: p.ch ? 'Full chest' : 'Front', second_logo: '', price: Math.ceil((p.m || 0) * (1 + pct / 100)), sizes: null, boxes: {}, logo: 'main' });
                    TR.st.openCols = TR.st.rec.work.items.length - 1;
                    TR.touch(); TR.paneProducts();
                    var cards = document.querySelectorAll('.item'); var last = cards[cards.length - 1];
                    if (last) last.scrollIntoView({ block: 'center' });
                };
            });
        });
    },

    // ---------- placement editor ----------
    // Drag the box to move the logo, drag the corner to size it. The box is
    // stored in fractions of the photo, the same units as the catalog's own
    // print boxes, so it means the same thing on the mockup and in the builder.
    openPlacement: function (i) {
        var it = TR.st.rec.work.items[i], p = TR.st.P[it.style];
        var colors = it.colors.length ? it.colors : [p.c[0][0]];
        var sel = TR.selColor(it), c0 = sel || colors[0];
        var pe = { i: i, color: c0, box: TR.box5(TR.boxFor(it, p, c0) || [0.3, 0.25, 0.4, 0.3]), scope: sel || (it.boxes && it.boxes[c0]) ? 'one' : 'all' };
        TR.st.pe = pe;
        var el = TR.$('pe');
        el.classList.remove('hidden');
        Promise.resolve(TR.logoUrl(TR.logoOf(it, p, colors[0], 'f'))).then(function (src) {
            pe.src = src;
            el.innerHTML = '<div class="box"><div class="stage" id="pe-stage"></div><div class="side">' +
                '<h3 id="pe-h">Move the logo</h3><p>' + TR.esc(p.n) + '. Drag the box to move it, drag the blue corner to resize, and tilt it with the slider. The logo keeps its shape inside the box.</p>' +
                '<label class="f">Preview colour</label><div class="chips" id="pe-cols">' + colors.map(function (n) {
                    var c = p.c[TR.colorIdx(p, n)];
                    return '<button type="button" class="chip' + (n === pe.color ? ' on' : '') + '" data-c="' + TR.esc(n) + '"><i style="background:' + (c ? c[5] : '#888') + '"></i>' + TR.esc(n) + '</button>';
                }).join('') + '</div>' +
                '<label class="f" style="margin-top:12px" for="pe-tilt">Tilt <span id="pe-tilt-v"></span></label>' +
                '<input type="range" id="pe-tilt" min="-45" max="45" step="1" value="' + pe.box[4] + '" style="width:100%">' +
                '<label class="f" style="margin-top:12px" for="pe-words">Placement, as the colour option says it</label>' +
                '<input type="text" id="pe-words" list="pl-words" value="' + TR.esc(it.placement || '') + '" placeholder="e.g. Left chest" style="width:100%">' +
                '<label class="f" style="margin-top:12px">Apply to</label><select id="pe-scope" style="width:100%"><option value="all"' + (pe.scope === 'all' ? ' selected' : '') + '>Every colour of this product</option><option value="one"' + (pe.scope === 'one' ? ' selected' : '') + '>This colour only</option></select>' +
                '<div class="readout" id="pe-read"></div>' +
                '<div class="row2"><button class="btn" type="button" id="pe-reset">Style default</button></div>' +
                '<div class="row2"><button class="btn" type="button" id="pe-cancel">Cancel</button><button class="btn pri" type="button" id="pe-save">Use this placement</button></div>' +
                (src ? '' : '<p class="msg warn">This logo cannot be drawn here (a PDF or AI file, or missing), so the box is shown empty. Replace it on the Logos tab with a PNG to see it.</p>') +
                '</div></div>';
            TR.drawPlacement();
            TR.$('pe-cols').querySelectorAll('button').forEach(function (b) {
                b.onclick = function () {
                    pe.color = b.dataset.c;
                    pe.box = TR.box5(TR.boxFor(it, p, pe.color) || pe.box);
                    TR.$('pe-tilt').value = pe.box[4];
                    TR.$('pe-cols').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
                    TR.drawPlacement();
                };
            });
            TR.$('pe-scope').onchange = function () { pe.scope = this.value; };
            TR.$('pe-reset').onclick = function () { pe.box = TR.box5(TR.styleBox(it, p) || pe.box); TR.$('pe-tilt').value = pe.box[4]; TR.drawPlacement(); };
            // Tilt turns the box about its centre, the same rotation the
            // preview (CSS) and the mockup (canvas) both apply.
            TR.$('pe-tilt').oninput = function () { pe.box[4] = Number(this.value) || 0; TR.drawPlacement(); };
            TR.$('pe-cancel').onclick = TR.closePlacement;
            TR.$('pe-save').onclick = function () {
                it.boxes = it.boxes || {};
                var b = pe.box.slice(0, 4).map(function (v) { return Math.round(v * 10000) / 10000; });
                if (pe.box[4]) b.push(pe.box[4]);
                // The words in the colour option ("Navy w/ Left Chest Logo").
                // Moving the box does not rewrite them: only a person knows
                // whether a box near the heart is "left chest" or a small full chest.
                it.placement = TR.$('pe-words').value.trim();
                if (pe.scope === 'all') { it.boxes = { '*': b }; } else { it.boxes[pe.color] = b; }
                TR.closePlacement(); TR.touch(); TR.paneProducts();
            };
        });
    },

    // MOVE THE SECOND LOGO (owner, 2026-11-23: "I can't move the back logo").
    // The same drag box as Move logo, on the photo the second logo prints on:
    // the back photo for back and back neck, the front for a sleeve. Saved as
    // item.boxes2 for every colour of this product; Style default clears it.
    openPlacement2: function (i, which) {
        var it = TR.st.rec.work.items[i], p = TR.st.P[it.style];
        which = which || 'x';
        var colors = it.colors.length ? it.colors : [p.c[0][0]];
        var sel = TR.selColor(it), c0 = sel || colors[0];
        var l2 = TR.locOf(it, p, c0, which); if (!l2) return;
        var m = TR.U.moreOf(it, which);
        // Where this logo's moves live: boxes2 for the second, its own entry after.
        var store = function () { if (which === 'x') { it.boxes2 = it.boxes2 || {}; return it.boxes2; } m.boxes = m.boxes || {}; return m.boxes; };
        var pe = { i: i, color: c0, box: TR.box5(l2.box || [0.3, 0.1, 0.4, 0.32]), side: l2.side };
        TR.st.pe2 = pe;
        var el = TR.$('pe');
        el.classList.remove('hidden');
        var photo = function () {
            var c = p.c[TR.colorIdx(p, pe.color)] || p.c[0];
            return pe.side === 'b' ? (c[6] || c[2]) : c[2];
        };
        var draw = function () {
            var stage = TR.$('pe-stage');
            var src = TR.logoUrl(TR.logoOf(it, p, pe.color, which));
            stage.innerHTML = '<span class="mk"><img class="g" crossorigin="anonymous" alt="" src="' + TR.esc(photo()) + '">' + TR.lbHtml(pe.box, src, 'pe-lb') + '</span>';
            TR.$('pe-read').textContent = 'Left ' + Math.round(pe.box[0] * 100) + '%, top ' + Math.round(pe.box[1] * 100) + '%, ' + Math.round(pe.box[2] * 100) + '% wide' + (pe.box[4] ? ', tilted ' + pe.box[4] + ' degrees' : '');
            TR.wireBoxEditor({ stage: stage, id: 'pe-lb', get: function () { return pe.box; }, set: function (b) { pe.box = b; }, moved: function () {}, redraw: draw, tilt: TR.$('pe-tilt') });
        };
        el.innerHTML = '<div class="box"><div class="stage" id="pe-stage"></div><div class="side">' +
            '<h3 id="pe-h">Move the ' + TR.esc(String(l2.name).toLowerCase()) + ' logo</h3><p>' + TR.esc(p.n) + '. Drag to move, drag the blue corner to resize. Applies to ' + (sel ? TR.esc(sel) + ' only' : 'every colour of this product') + '.</p>' +
            '<label class="f">Preview colour</label><div class="chips" id="pe-cols">' + colors.map(function (n) {
                var c = p.c[TR.colorIdx(p, n)];
                return '<button type="button" class="chip' + (n === pe.color ? ' on' : '') + '" data-c="' + TR.esc(n) + '"><i style="background:' + (c ? c[5] : '#888') + '"></i>' + TR.esc(n) + '</button>';
            }).join('') + '</div>' +
            '<label class="f" style="margin-top:12px" for="pe-tilt">Tilt</label><input type="range" id="pe-tilt" min="-45" max="45" step="1" value="' + pe.box[4] + '" style="width:100%">' +
            '<div class="readout" id="pe-read"></div>' +
            '<div class="row2"><button class="btn" type="button" id="pe-reset">Style default</button></div>' +
            '<div class="row2"><button class="btn" type="button" id="pe-cancel">Cancel</button><button class="btn pri" type="button" id="pe-save">Use this placement</button></div></div></div>';
        draw();
        TR.$('pe-cols').querySelectorAll('button').forEach(function (b) {
            b.onclick = function () { pe.color = b.dataset.c; TR.$('pe-cols').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
        });
        TR.$('pe-tilt').oninput = function () { pe.box[4] = Number(this.value) || 0; draw(); };
        // Back to the style's own spot for this product: clear and close.
        TR.$('pe-reset').onclick = function () { var bx = store(); if (sel) delete bx[sel]; else delete bx['*']; TR.st.pe2 = null; TR.closePlacement(); TR.touch(); TR.paneProducts(); };
        TR.$('pe-cancel').onclick = function () { TR.st.pe2 = null; TR.closePlacement(); };
        TR.$('pe-save').onclick = function () {
            var b = pe.box.slice(0, 4).map(function (v) { return Math.round(v * 10000) / 10000; });
            if (pe.box[4]) b.push(pe.box[4]);
            store()[sel || '*'] = b;
            TR.st.pe2 = null; TR.closePlacement(); TR.touch(); TR.paneProducts();
        };
    },

    // MOVE THE NAME (owner, 2026-11-23). The same drag box as the logos, on
    // the photo the name prints on, with the logos drawn for reference. Saved
    // as names.box for the spot it was dragged on (boxWhere); Default spot
    // clears it.
    openNameMove: function (i) {
        var it = TR.st.rec.work.items[i], p = TR.st.P[it.style], n = it.names; if (!n || !n.on) return;
        var colors = it.colors.length ? it.colors : [p.c[0][0]];
        var sel = TR.selColor(it), c0 = sel || colors[0];
        var first = TR.nameSpot(it, p, c0);
        var pe = { color: c0, side: first.side, box: TR.box5(first.box || [0.3, 0.3, 0.4, 0.08]) };
        var el = TR.$('pe'); el.classList.remove('hidden');
        var readout = function () {
            var r = TR.$('pe-read'), q = pe.box;
            if (r) r.textContent = 'Left ' + Math.round(q[0] * 100) + '%, top ' + Math.round(q[1] * 100) + '%, ' + Math.round(q[2] * 100) + '% wide, ' + Math.round(q[3] * 100) + '% tall';
        };
        var draw = function () {
            var c = p.c[TR.colorIdx(p, pe.color)] || p.c[0], stage = TR.$('pe-stage');
            var html = pe.side === 'b' ? TR.backHtml(it, p, pe.color) : TR.frontOf(it, p, pe.color);
            if (!html) html = '<span class="mk"><img class="g" alt="" src="' + TR.esc(pe.side === 'b' ? (c[6] || c[2]) : c[2]) + '"></span>';
            // The saved name comes out of the reference picture; the editable one replaces it.
            html = html.replace(/<span class="nmlb[^"]*"[^>]*><i>[^<]*<\/i><\/span>/, '').replace(/<span class="nmcall"[^>]*>[^<]*<\/span>/, '');
            var b = pe.box, tall = b[3] > b[2] * 1.4;
            var st = 'left:' + (b[0] * 100) + '%;top:' + (b[1] * 100) + '%;width:' + (b[2] * 100) + '%;height:' + (b[3] * 100) + '%';
            stage.innerHTML = html.replace(/<\/span>$/, '<div class="lb nmbox' + (tall ? ' tall' : '') + (pe.side === 'b' ? ' winner' : '') + '" id="pe-lb" style="' + st + '"><i style="color:' + TR.esc((n.colorBy && n.colorBy[pe.color]) || n.color || '#ffffff') + '">' + TR.esc(String(n.sample || 'NAME').toUpperCase()) + '</i><div class="h" id="pe-lb-h"></div></div></span>');
            readout();
            TR.wireBoxEditor({ stage: stage, id: 'pe-lb', get: function () { return pe.box; }, set: function (x) { pe.box = x; }, moved: readout, redraw: draw });
        };
        el.innerHTML = '<div class="box"><div class="stage" id="pe-stage"></div><div class="side">' +
            '<h3 id="pe-h">Move the name</h3><p>' + TR.esc(p.n) + ', ' + TR.esc(String(n.where).toLowerCase()) + '. Drag to move, drag the blue corner to resize. Applies to ' + (sel ? TR.esc(sel) + ' only' : 'every colour of this product') + '.</p>' +
            '<label class="f">Preview colour</label><div class="chips" id="pe-cols">' + colors.map(function (c0) {
                var c = p.c[TR.colorIdx(p, c0)];
                return '<button type="button" class="chip' + (c0 === pe.color ? ' on' : '') + '" data-c="' + TR.esc(c0) + '"><i style="background:' + (c ? c[5] : '#888') + '"></i>' + TR.esc(c0) + '</button>';
            }).join('') + '</div>' +
            '<div class="readout" id="pe-read"></div>' +
            '<div class="row2"><button class="btn" type="button" id="pe-reset">Default spot</button></div>' +
            '<div class="row2"><button class="btn" type="button" id="pe-cancel">Cancel</button><button class="btn pri" type="button" id="pe-save">Use this placement</button></div></div></div>';
        draw();
        TR.$('pe-cols').querySelectorAll('button').forEach(function (b) {
            b.onclick = function () { pe.color = b.dataset.c; TR.$('pe-cols').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); draw(); };
        });
        TR.$('pe-reset').onclick = function () { if (sel) { if (n.boxBy) delete n.boxBy[sel]; if (n.boxWhereBy) delete n.boxWhereBy[sel]; } else { delete n.box; delete n.boxWhere; } TR.closePlacement(); TR.touch(); TR.paneProducts(); };
        TR.$('pe-cancel').onclick = TR.closePlacement;
        TR.$('pe-save').onclick = function () {
            var nb = pe.box.slice(0, 4).map(function (v) { return Math.round(v * 10000) / 10000; });
            if (sel) { n.boxBy = n.boxBy || {}; n.boxWhereBy = n.boxWhereBy || {}; n.boxBy[sel] = nb; n.boxWhereBy[sel] = n.where; }
            else { n.box = nb; n.boxWhere = n.where; }
            TR.closePlacement(); TR.touch(); TR.paneProducts();
        };
    },

    // Every box carries a tilt in degrees as its fifth number, 0 if level.
    box5: function (b) { var o = (b || []).slice(0, 5); o[4] = Number(o[4]) || 0; return o; },

    closePlacement: function () { var el = TR.$('pe'); if (el) { el.classList.add('hidden'); el.innerHTML = ''; } TR.st.pe = null; },

    drawPlacement: function () {
        var pe = TR.st.pe; if (!pe) return;
        var it = TR.st.rec.work.items[pe.i], p = TR.st.P[it.style];
        var stage = TR.$('pe-stage');
        // The logo that actually goes on the colour being previewed.
        pe.src = TR.logoUrl(TR.logoOf(it, p, pe.color, 'f'));
        stage.innerHTML = TR.mkHtml(p, pe.color, pe.box, pe.src, 'pe-lb');
        TR.readout();
        TR.wireBoxEditor({ stage: stage, id: 'pe-lb', get: function () { return pe.box; }, set: function (b) { pe.box = b; }, moved: TR.readout, redraw: TR.drawPlacement, tilt: TR.$('pe-tilt') });
    },

    // ONE box editor, used by a store's "Move logo" and by the Placements
    // screen: drag the box to move it, drag the corner to size it, arrow keys
    // nudge by half a percent (shift sizes), [ and ] tilt by a degree.
    // opts: stage, id (the .lb element id), get() and set(box), moved() after
    // every change, redraw() for a full redraw, tilt (the range input).
    wireBoxEditor: function (o) {
        var lb = TR.$(o.id), handle = TR.$(o.id + '-h'), mk = o.stage.querySelector('.mk');
        if (!lb || !handle || !mk) return;
        var start = null;
        var down = function (mode) {
            return function (e) {
                e.preventDefault(); e.stopPropagation();
                var r = mk.getBoundingClientRect();
                start = { mode: mode, x: e.clientX, y: e.clientY, box: o.get().slice(), W: r.width, H: r.height };
                (e.target.setPointerCapture ? e.target : lb).setPointerCapture(e.pointerId);
            };
        };
        var move = function (e) {
            if (!start) return;
            var dx = (e.clientX - start.x) / start.W, dy = (e.clientY - start.y) / start.H, b = start.box.slice();
            if (start.mode === 'move') {
                b[0] = Math.min(Math.max(0, b[0] + dx), 1 - b[2]);
                b[1] = Math.min(Math.max(0, b[1] + dy), 1 - b[3]);
            } else {
                b[2] = Math.min(Math.max(0.03, b[2] + dx), 1 - b[0]);
                b[3] = Math.min(Math.max(0.03, b[3] + dy), 1 - b[1]);
            }
            o.set(b);
            lb.style.left = b[0] * 100 + '%'; lb.style.top = b[1] * 100 + '%'; lb.style.width = b[2] * 100 + '%'; lb.style.height = b[3] * 100 + '%';
            if (o.moved) o.moved();
        };
        var up = function () { start = null; };
        lb.addEventListener('pointerdown', down('move'));
        handle.addEventListener('pointerdown', down('size'));
        [lb, handle].forEach(function (x) { x.addEventListener('pointermove', move); x.addEventListener('pointerup', up); x.addEventListener('pointercancel', up); });
        lb.tabIndex = 0;
        lb.setAttribute('aria-label', 'Logo position. Arrow keys move it, shift and arrow keys resize it, [ and ] tilt it.');
        lb.addEventListener('keydown', function (e) {
            var b = o.get().slice();
            if (e.key === '[' || e.key === ']') {
                e.preventDefault();
                b[4] = Math.max(-45, Math.min(45, (b[4] || 0) + (e.key === ']' ? 1 : -1)));
                o.set(b); if (o.tilt) o.tilt.value = b[4]; o.redraw(); TR.$(o.id).focus(); return;
            }
            var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return;
            e.preventDefault();
            var st = 0.005;
            if (e.shiftKey) { b[2] = Math.max(0.03, b[2] + k[0] * st); b[3] = Math.max(0.03, b[3] + k[1] * st); }
            else { b[0] = Math.max(0, Math.min(1 - b[2], b[0] + k[0] * st)); b[1] = Math.max(0, Math.min(1 - b[3], b[1] + k[1] * st)); }
            o.set(b); o.redraw(); TR.$(o.id).focus();
        });
    },

    readout: function () {
        var b = TR.st.pe && TR.st.pe.box, el = TR.$('pe-read'); if (!b || !el) return;
        el.textContent = 'left ' + (b[0] * 100).toFixed(1) + '%  top ' + (b[1] * 100).toFixed(1) + '%  width ' + (b[2] * 100).toFixed(1) + '%  height ' + (b[3] * 100).toFixed(1) + '%  tilt ' + (b[4] || 0) + '\u00b0';
        var tv = TR.$('pe-tilt-v'); if (tv) tv.textContent = (b[4] || 0) + '\u00b0';
    },

    // ---------- logos ----------
    paneLogos: function () {
        var w = TR.st.rec.work, slots = Object.keys(w.logos || {});
        var pane = TR.$('pane');
        // The customer's store banner (builder step 3, 2026-11-11). Build sets
        // it as the collection image on a new store; an existing store keeps
        // its own. Older records only have it on the original request.
        var bn = w.banner || (TR.st.rec.req && TR.st.rec.req.banner_file) || '';
        if (bn && bn.indexOf('//') === 0) bn = 'https:' + bn;
        var bnHtml = bn ? '<h3 style="margin:0 0 6px;font-size:15px">Store banner</h3>' +
            '<img src="' + TR.esc(bn) + '" alt="" style="display:block;width:100%;max-width:720px;aspect-ratio:4/1;object-fit:cover;background:#eef3f9">' +
            '<p class="sub" style="margin:6px 0 4px">Becomes the collection image when you Build a new store.</p>' +
            '<a class="btn" style="text-decoration:none;display:inline-flex;align-items:center;margin-bottom:18px" target="_blank" rel="noopener" href="' + TR.esc(bn) + '">Open file</a>' : '';
        pane.innerHTML = bnHtml + (slots.length ? '<div class="logos">' + slots.map(function (k) {
            var L = w.logos[k];
            return '<div class="logo" data-k="' + k + '"><div class="checker" id="lg-pv-' + k + '"><span>Loading</span></div>' +
                '<b>' + TR.esc(TR.logoName(k)) + '</b>' + (L.code ? '' : ' <span class="sub">add its code below</span>') + '<div class="sub">' + TR.esc(L.name || (L.url ? L.url.split('/').pop().split('?')[0] : '')) + ' · ' + (L.from === 'staff' ? 'replaced by staff' : 'from the customer') + '</div>' +
                '<div id="lg-warn-' + k + '"></div>' +
                (TR.st.L && TR.st.L[k] && TR.st.L[k].cleaned ? '<p class="sub" style="margin:4px 0">White background removed automatically for the mockups.</p>' : '') +
                '<label class="f" for="cd-' + k + '" style="margin-top:8px">Logo Master Folder code</label><input type="text" id="cd-' + k + '" data-code="' + k + '" value="' + TR.esc(L.code || '') + '" placeholder="e.g. D055" style="width:120px;text-transform:uppercase">' +
                '<div class="bar" style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><label class="btn" style="display:inline-flex;align-items:center">Replace<input type="file" accept=".png,.jpg,.jpeg,.svg,.webp,.pdf,.ai,.eps" data-up="' + k + '" class="hidden"></label>' +
                '<button type="button" class="btn" data-drive="' + k + '">Replace from Drive</button>' +
                (L.url ? '<a class="btn" style="text-decoration:none;display:inline-flex;align-items:center" target="_blank" rel="noopener" href="' + TR.esc(L.url) + '">Open file</a>' : '') + '</div></div>';
        }).join('') + '</div>' : TR.logoDropHtml() + (TR.st.rec.req && TR.st.rec.req.logos ? '<p class="sub">The customer said: ' + TR.esc(TR.st.rec.req.logos) + '</p>' : '')) +
            '<div class="bar" style="margin-top:14px;display:flex;gap:8px;align-items:center"' + (slots.length ? '' : ' hidden') + '><label class="btn" style="display:inline-flex;align-items:center">Add another logo<input type="file" accept=".png,.jpg,.jpeg,.svg,.webp,.pdf,.ai,.eps" data-up="__new" class="hidden"></label><button type="button" class="btn" data-drive="__new">Add from Drive</button><span class="sub">A replaced logo keeps the original in the history, and every preview and mockup switches to the new file.</span></div>' +
            (slots.length ? '<h3 style="margin:22px 0 6px;font-size:15px">Print files</h3><p class="sub" style="max-width:720px">300 dpi PNGs for every place each logo prints, named like <b>D055 (FC).png</b>, ready for the Logo Master Folder.</p>' +
                '<div class="bar" style="display:flex;gap:8px;align-items:center"><button class="btn pri" type="button" id="pf-go">Download print files</button><span class="sub" id="pf-msg"></span></div>' : '');
        slots.forEach(function (k) { TR.checkLogo(k); });
        pane.querySelectorAll('[data-code]').forEach(function (inp) {
            inp.addEventListener('input', function () { w.logos[inp.dataset.code].code = this.value.trim().toUpperCase(); TR.touch(); });
        });
        var pf = TR.$('pf-go'); if (pf) pf.onclick = function () { TR.printFiles(pf); };
        TR.wireUploads(pane);
    },

    // ---------- logo upload, from the Products tab or the Logos tab ----------
    // One path for every upload. The first logo on a request is the MAIN
    // logo (the slot every product uses by default); later ones are extras.
    LOGO_ACCEPT: '.png,.jpg,.jpeg,.svg,.webp,.pdf,.ai,.eps',
    uploadLogo: function (f, slot) {
        var w = TR.st.rec.work; w.logos = w.logos || {};
        if (!f) return;
        if (slot === '__new') {
            if (!Object.keys(w.logos).length) slot = 'main';
            else { var n = 2; while (w.logos['logo' + n]) n++; slot = 'logo' + n; }
        }
        var go = function () {
            var fd = new FormData(); fd.append('id', TR.st.rec.id); fd.append('slot', slot); fd.append('file', f);
            TR.flash('Uploading ' + f.name + '...', 'warn');
            TR.api('/team-requests/logo', { method: 'POST', form: fd }).then(function (j) {
                if (j.__status !== 200) { TR.flash(j.error || ('Upload failed, HTTP ' + j.__status), 'bad'); return; }
                TR.st.rec = j.rec; TR.st.dirty = false;
                // The Logo Master Folder code, read off the file name (owner,
                // 2026-11-24): "canton volleyball (C081).png" or "B128 LC adult.png".
                // It is what Build puts in every colour name, so a logo picked
                // from Drive arrives ready to build.
                var code = TR.codeFromName(f.name), L = TR.st.rec.work.logos && TR.st.rec.work.logos[slot];
                TR.prepLogos().then(function () {
                    if (code && L && L.code !== code) {
                        L.code = code; TR.st.dirty = true;
                        TR.save().then(function (ok) { if (ok) TR.flash('Logo uploaded. Its code ' + code + ' was read from the file name.', 'ok'); });
                    } else { TR.renderDetail(); TR.flash('Logo uploaded.' + (code ? '' : ' Add its Logo Master Folder code on the Logos tab.'), 'ok'); }
                });
            });
        };
        // Unsaved edits are saved first, so the upload cannot lose them.
        if (TR.st.dirty) TR.save().then(function (ok) { if (ok) go(); }); else go();
    },
    // A logo code is one letter and three digits (A042, B030, C081, D055):
    // in brackets anywhere in the name, else as the first word. Two letters are
    // a garment style (PC55), never a logo code, so they are not taken.
    CODE_IN_BRACKETS: new RegExp('[(]\\s*([A-Za-z][0-9]{3})\\s*[)]', 'g'),
    CODE_FIRST: new RegExp('^([A-Za-z][0-9]{3})(?![0-9A-Za-z])'),
    codeFromName: function (name) {
        var n = String(name || ''), m, last = null;
        TR.CODE_IN_BRACKETS.lastIndex = 0;
        while ((m = TR.CODE_IN_BRACKETS.exec(n))) last = m[1];
        if (!last) { m = TR.CODE_FIRST.exec(n.trim()); if (m) last = m[1]; }
        return last ? last.toUpperCase() : '';
    },
    // A file input marked data-up="<slot>" or a drop zone marked data-drop.
    wireUploads: function (root) {
        root.querySelectorAll('[data-drive]').forEach(function (b) { b.onclick = function (e) { e.preventDefault(); TR.driveOpen(b.dataset.drive); }; });
        root.querySelectorAll('input[data-up]').forEach(function (inp) {
            inp.onchange = function () { TR.uploadLogo(inp.files[0], inp.dataset.up); };
        });
        root.querySelectorAll('[data-drop]').forEach(function (z) {
            z.ondragover = function (e) { e.preventDefault(); z.classList.add('over'); };
            z.ondragleave = function () { z.classList.remove('over'); };
            z.ondrop = function (e) { e.preventDefault(); z.classList.remove('over'); var f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) TR.uploadLogo(f, '__new'); };
        });
    },
    // ---------- From Drive (2026-11-24) ----------
    // The team logo folder in Google Drive, through the Worker and the Apps
    // Script that can see it (tools/team-drive-picker.gs). Read only: picking a
    // logo fetches the file and uploads it here exactly like a file from the
    // computer, so everything after (previews, mockups, print files) is the same.
    DRV_OK: new RegExp('[.](png|jpe?g|svg|webp|pdf|ai|eps)$', 'i'),
    DRV_MIME: { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/svg+xml': '.svg', 'image/webp': '.webp', 'application/pdf': '.pdf', 'application/postscript': '.eps', 'application/illustrator': '.ai' },
    driveOpen: function (slot) {
        var old = TR.$('drv'); if (old) old.remove();
        var d = document.createElement('div'); d.id = 'drv';
        d.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="drv-h">' +
            '<div class="drv-head"><h3 id="drv-h">' + (slot && slot !== '__new' ? 'Replace ' + TR.esc(TR.logoName(slot)) + ' from Drive' : 'Add a logo from Drive') + '</h3>' +
            '<button type="button" class="btn quiet" id="drv-x" aria-label="Close">Close</button></div>' +
            '<input type="search" id="drv-q" placeholder="Search a team or a logo code, e.g. canton or C081" aria-label="Search the team logos" autocomplete="off">' +
            '<div id="drv-path" class="drv-path"></div><div id="drv-list" class="drv-list"><p class="sub">Opening the team logos folder...</p></div>' +
            '<p class="sub" style="margin:10px 0 0">Click a logo to add it to this store. Nothing in Drive is changed.</p></div>';
        document.body.appendChild(d);
        var st = { slot: slot || '__new', folder: null, seq: 0 };
        TR.drv = st;
        var close = function () { d.remove(); TR.drv = null; document.removeEventListener('keydown', esc); };
        var esc = function (e) { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', esc);
        TR.$('drv-x').onclick = close;
        d.onclick = function (e) { if (e.target === d) close(); };
        var q = TR.$('drv-q'), timer = null;
        q.oninput = function () {
            clearTimeout(timer);
            var v = q.value.trim();
            timer = setTimeout(function () { if (v.length >= 2) TR.driveSearch(v); else if (!v) TR.driveList(st.folder); }, 400);
        };
        q.focus();
        // Open the store's own folder when its name says which one it is.
        st.team = String((TR.st.rec && TR.st.rec.work && TR.st.rec.work.team) || '').trim();
        TR.driveList(null, true);
    },
    // Folders for this store, best first. The team or town NAME must match
    // (Norwell, Keefe Tech); sport and team-kind words (soccer, girls, track)
    // only choose between folders that already share the name, so "Surfside
    // Tennis Club" never opens "Canton Tennis". Tested 2026-11-24 over every
    // live store against the real folder names.
    DRV_STOP: { the: 1, and: 1, team: 1, store: 1, club: 1, high: 1, school: 1, logo: 1, logos: 1, files: 1, folder: 1, apparel: 1, online: 1, program: 1, inc: 1, llc: 1 },
    DRV_KIND: { track: 1, field: 1, cross: 1, country: 1, xc: 1, basketball: 1, soccer: 1, volleyball: 1, tennis: 1, drama: 1, cheerleading: 1, cheer: 1, lacrosse: 1, hockey: 1, baseball: 1, softball: 1, football: 1, swim: 1, swimming: 1, dive: 1, diving: 1, youth: 1, running: 1, run: 1, runners: 1, girls: 1, boys: 1, womens: 1, mens: 1, golf: 1, wrestling: 1, crew: 1, rowing: 1, ski: 1, nordic: 1, band: 1, varsity: 1, middle: 1, academy: 1 },
    driveMatches: function (team, folders) {
        // A plural matches its singular ("Keepers" / "Keeper").
        var SAME = { cheerleading: 'cheer', swimming: 'swim', diving: 'dive', running: 'run', runners: 'run', crosscountry: 'xc' };
        var stem = function (w) { if (SAME[w]) return SAME[w]; return w.length > 3 && w.charAt(w.length - 1) === 's' && !TR.DRV_KIND[w] ? w.slice(0, -1) : w; };
        var words = function (x) { return String(x).toLowerCase().replace(/&/g, ' ').split(new RegExp('[^a-z0-9]+')).filter(function (w) { return (w.length >= 3 || w === 'xc') && !TR.DRV_STOP[w]; }).map(stem); };
        var split = function (ws) { return { name: ws.filter(function (w) { return !TR.DRV_KIND[w]; }), kind: ws.filter(function (w) { return TR.DRV_KIND[w]; }) }; };
        var me = split(words(team));
        if (!me.name.length) return [];
        return folders.map(function (f) {
            var tw = words(f.name), th = split(tw);
            var nameHit = me.name.filter(function (w) { return th.name.indexOf(w) >= 0; }).length;
            var kindHit = me.kind.filter(function (w) { return th.kind.indexOf(w) >= 0; }).length;
            var name = nameHit / me.name.length, kind = me.kind.length ? kindHit / me.kind.length : 0;
            // A name word the store does not have ("Trail" in Waltham Trail
            // Runners) suggests a different team: still listed, never auto-opened.
            var extra = th.name.filter(function (w) { return me.name.indexOf(w) < 0; }).length;
            return { f: f, name: name, extra: extra, score: name + 0.5 * kind + (tw.length ? (nameHit + kindHit) / tw.length : 0) / 100 };
        }).filter(function (o) { return o.name > 0; }).sort(function (a, b) { return b.score - a.score; });
    },
    // Open the best folder straight away only when it is clearly the one:
    // it has the whole name (or is the only folder sharing any of it) and
    // leads the next by a margin.
    driveAuto: function (m) {
        if (!m.length) return null;
        var clear = m.length === 1 || m[0].score - m[1].score >= 0.25;
        return clear && !m[0].extra && (m[0].name === 1 || m.length === 1) ? m[0] : null;
    },
    driveGet: function (params) {
        var qs = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
        return TR.api('/team-requests/drive?' + qs);
    },
    driveList: function (folder, match) {
        var st = TR.drv; if (!st) return;
        var mine = ++st.seq; st.folder = folder;
        TR.$('drv-list').innerHTML = '<p class="sub">Loading...</p>';
        TR.driveGet(folder ? { action: 'list', folder: folder } : { action: 'list' }).then(function (j) {
            if (!TR.drv || mine !== st.seq) return;
            if (j.__status !== 200) { TR.$('drv-list').innerHTML = '<p class="bad">' + TR.esc(j.error || ('HTTP ' + j.__status)) + '</p>'; return; }
            var folders = j.folders || [], note = '';
            if (!folder && match && st.team) {
                var m = TR.driveMatches(st.team, folders);
                // One clear best: open it. Several close ones: list them first.
                var best = TR.driveAuto(m);
                if (best) {
                    st.opened = best.f.name;
                    TR.driveList(best.f.id);
                    return;
                }
                if (m.length) {
                    var top = m.slice(0, 6).map(function (o) { return o.f; }), ids = {};
                    top.forEach(function (f) { ids[f.id] = 1; });
                    folders = top.concat(folders.filter(function (f) { return !ids[f.id]; }));
                    note = '<div class="drv-note">Folders that match <b>' + TR.esc(st.team) + '</b> are first.</div>';
                }
            }
            TR.$('drv-path').innerHTML = (j.path || []).map(function (p, i, a) {
                return i === a.length - 1 ? '<b>' + TR.esc(p.name) + '</b>' : '<button type="button" class="drv-crumb" data-dfold="' + TR.esc(p.id) + '">' + TR.esc(p.name) + '</button> /';
            }).join(' ') + (st.opened && folder ? '<div class="drv-note">Opened <b>' + TR.esc(st.opened) + '</b>, the folder for <b>' + TR.esc(st.team) + '</b>. Not the right one? <button type="button" class="drv-crumb" id="drv-all">All team folders</button></div>' : note);
            st.opened = null;
            var all = TR.$('drv-all'); if (all) all.onclick = function () { TR.$('drv-q').value = ''; TR.driveList(null); };
            TR.driveRender(folders, j.files || [], 'This folder is empty.');
        });
    },
    driveSearch: function (q) {
        var st = TR.drv; if (!st) return;
        var mine = ++st.seq;
        TR.$('drv-path').innerHTML = 'Searching every team folder for <b>' + TR.esc(q) + '</b>';
        TR.$('drv-list').innerHTML = '<p class="sub">Searching...</p>';
        TR.driveGet({ action: 'search', q: q }).then(function (j) {
            if (!TR.drv || mine !== st.seq) return;
            if (j.__status !== 200) { TR.$('drv-list').innerHTML = '<p class="bad">' + TR.esc(j.error || ('HTTP ' + j.__status)) + '</p>'; return; }
            var fs = j.files || [], fo = j.folders || [];
            if (!fs.length && !fo.length) { TR.$('drv-list').innerHTML = '<p class="sub">Nothing has "' + TR.esc(q) + '" in its name. Try the team name or a logo code, or clear the search to browse.</p>'; return; }
            // Folders that match, then the files under a heading per folder.
            var groups = [], at = {};
            fs.forEach(function (f) { var w = f.where || 'Team logos'; if (!at[w]) { at[w] = { where: w, files: [] }; groups.push(at[w]); } at[w].files.push(f); });
            TR.$('drv-path').innerHTML = (fo.length ? fo.length + (fo.length === 1 ? ' folder' : ' folders') + ' and ' : '') + fs.length + (fs.length === 1 ? ' logo' : ' logos') + ' match <b>' + TR.esc(q) + '</b>';
            TR.driveRender(fo, [], '', groups);
        });
    },
    driveTile: function (f) {
        var ok = TR.DRV_OK.test(f.name) || TR.DRV_MIME[f.mime];
        return '<button type="button" class="drv-file' + (ok ? '' : ' off') + '" data-dfile="' + TR.esc(f.id) + '"' + (ok ? '' : ' disabled title="Not a logo file this page can use"') + '>' +
            '<span class="drv-th" id="drv-th-' + TR.esc(f.id) + '">' + (f.thumb ? '<img alt="" loading="lazy" referrerpolicy="no-referrer" src="' + TR.esc(f.thumb) + '" data-thfail="' + TR.esc(f.id) + '">' : '<i>' + TR.esc((f.name.split('.').pop() || '').slice(0, 4).toUpperCase()) + '</i>') + '</span>' +
            '<span class="drv-nm">' + TR.esc(f.name) + '</span></button>';
    },
    driveRender: function (folders, files, empty, groups) {
        var box = TR.$('drv-list');
        if (groups) files = [].concat.apply([], groups.map(function (g) { return g.files; }));
        if (!folders.length && !files.length) { box.innerHTML = '<p class="sub">' + TR.esc(empty) + '</p>'; return; }
        // Folders in their own wider list, so a long name is read in full.
        var foldHtml = folders.length ? '<div class="drv-folds">' + folders.map(function (f) {
            return '<button type="button" class="drv-fold" data-dfold="' + TR.esc(f.id) + '"><span class="drv-ic" aria-hidden="true">&#128193;</span><span class="drv-fn">' + TR.esc(f.name) + (f.where ? '<span class="drv-wh">in ' + TR.esc(f.where) + '</span>' : '') + '</span></button>';
        }).join('') + '</div>' : '';
        if (groups) {
            box.innerHTML = (foldHtml ? '<h4 class="drv-h">Folders</h4>' + foldHtml : '') + groups.map(function (g) {
                var fid = g.files[0] && g.files[0].folderId;
                return '<h4 class="drv-h"><span aria-hidden="true">&#128193;</span> ' + TR.esc(g.where) + '</h4>' + g.files.map(TR.driveTile).join('');
            }).join('');
        } else box.innerHTML = foldHtml + files.map(function (f) {
            return TR.driveTile(f);
        }).join('');
        box.querySelectorAll('[data-dfold]').forEach(function (b) { b.onclick = function () { TR.$('drv-q').value = ''; TR.driveList(b.dataset.dfold); }; });
        TR.$('drv-path').querySelectorAll('[data-dfold]').forEach(function (b) { b.onclick = function () { TR.$('drv-q').value = ''; TR.driveList(b.dataset.dfold); }; });
        var byId = {}; files.forEach(function (f) { byId[f.id] = f; });
        box.querySelectorAll('[data-dfile]').forEach(function (b) { b.onclick = function () { TR.drivePick(byId[b.dataset.dfile]); }; });
        // Thumbnails three at a time, images only, remembered for the session.
        TR.drvThumbs = TR.drvThumbs || {};
        var IMG = new RegExp('[.](png|jpe?g|webp|svg)$', 'i');
        var queue = files.filter(function (f) { return !f.thumb && (String(f.mime || '').indexOf('image') === 0 || IMG.test(f.name)); }).map(function (f) { return f.id; });
        box.querySelectorAll('img[data-thfail]').forEach(function (im) {
            im.onerror = function () { var id = im.dataset.thfail; im.remove(); queue.push(id); if (queue.length === 1) next(); };
        });
        var seq = TR.drv && TR.drv.seq;
        var next = function () {
            var id = queue.shift(); if (!id || !TR.drv || TR.drv.seq !== seq) return;
            var put = function (src) { var el = TR.$('drv-th-' + id); if (el && src) el.innerHTML = '<img alt="" src="' + src + '">'; };
            if (TR.drvThumbs[id]) { put(TR.drvThumbs[id]); next(); return; }
            TR.driveGet({ action: 'thumb', id: id }).then(function (j) {
                if (j.__status === 200 && j.data) { TR.drvThumbs[id] = 'data:' + (j.mime || 'image/png') + ';base64,' + j.data; put(TR.drvThumbs[id]); }
                next();
            });
        };
        next(); next(); next();
    },
    drivePick: function (f) {
        var st = TR.drv; if (!st || !f) return;
        TR.$('drv-list').innerHTML = '<p class="sub">Fetching <b>' + TR.esc(f.name) + '</b> from Drive. A big file can take a few seconds...</p>';
        TR.$('drv-path').innerHTML = '';
        TR.driveGet({ action: 'file', id: f.id }).then(function (j) {
            if (!TR.drv) return;
            if (j.__status !== 200 || !j.data) { TR.$('drv-list').innerHTML = '<p class="bad">' + TR.esc(j.error || ('HTTP ' + j.__status)) + '</p>'; return; }
            var bin = atob(j.data), bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            // Some Drive names have no extension ("Agawam (A042)"); the type says what it is.
            var name = j.name || f.name;
            if (!TR.DRV_OK.test(name) && TR.DRV_MIME[j.mime]) name += TR.DRV_MIME[j.mime];
            var file = new File([bytes], name, { type: j.mime || 'application/octet-stream' });
            var slot = st.slot;
            TR.$('drv').remove(); TR.drv = null;
            TR.uploadLogo(file, slot);
        });
    },

    // The big box shown wherever a request has no logo yet.
    logoDropHtml: function () {
        return '<label class="logodrop" data-drop="1"><input type="file" accept="' + TR.LOGO_ACCEPT + '" data-up="__new" class="hidden">' +
            '<b>Upload the team\'s logo</b><span>Click, or drop the file here. PNG works best for mockups; AI, EPS and PDF are kept for print.</span></label>' +
            '<div style="margin:-6px 0 14px"><button type="button" class="btn" data-drive="__new">Or pick it from Drive</button></div>';
    },
    // Products tab: the logos at a glance, and the way to add one.
    logoStripHtml: function () {
        var w = TR.st.rec.work, slots = Object.keys(w.logos || {});
        if (!slots.length) return TR.logoDropHtml();
        return '<div class="logostrip" data-drop="1">' + slots.map(function (k) {
                var u = TR.logoUrl(k);
                return '<span class="lgwrap"><span class="lgthumb">' + (u ? '<img alt="" src="' + TR.esc(u) + '">' : '<i>file</i>') + '</span><small>' + TR.esc(TR.logoName(k)) + '</small></span>';
            }).join('') +
            '<label class="btn" style="display:inline-flex;align-items:center">+ Upload logo<input type="file" accept="' + TR.LOGO_ACCEPT + '" data-up="__new" class="hidden"></label>' +
            '<button type="button" class="btn" data-drive="__new">From Drive</button>' +
            '<button type="button" class="btn" id="to-logos">Logo codes and print files</button></div>';
    },

    // ---------- print files (make_logo_files.py, in the browser) ----------
    // Which print locations each logo is used in on this store.
    printNeeds: function () {
        var w = TR.st.rec.work, need = {};
        var add = function (k, pl) { if (k) { need[k] = need[k] || {}; need[k][pl] = 1; } };
        w.items.forEach(function (it) {
            var p = TR.st.P[it.style]; if (!p) return;
            var cat = TR.st.CAT[p.s], pl = TR.U.plCode(it.placement, cat), ls = TR.locs(it, p);
            it.colors.forEach(function (n) {
                add(TR.logoOf(it, p, n, 'f'), pl);
                ls.forEach(function (l) { add(TR.logoOf(it, p, n, l.which), l.name === 'Front' ? pl : TR.U.plCode(l.name, cat)); });
            });
        });
        return need;
    },

    JSZIP: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',

    printFiles: function (btn) {
        var w = TR.st.rec.work, logos = w.logos || {}, need = TR.printNeeds(), msg = TR.$('pf-msg');
        var keys = Object.keys(need);
        if (!keys.length) { msg.textContent = 'No product uses a logo yet.'; return; }
        var noCode = keys.filter(function (k) { return !logos[k].code; }), noImg = keys.filter(function (k) { return !TR.st.L[k]; });
        if (noCode.length) { msg.textContent = 'Give ' + noCode.map(function (k) { return TR.logoName(k); }).join(', ') + ' a code first.'; return; }
        btn.disabled = true; msg.textContent = 'Making files...';
        var load = window.JSZip ? Promise.resolve() : new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = TR.JSZIP; sc.onload = res; sc.onerror = function () { rej(new Error('Could not load the zip library')); }; document.head.appendChild(sc); });
        load.then(function () {
            var zip = new window.JSZip(), warn = [], jobs = [];
            keys.filter(function (k) { return TR.st.L[k]; }).forEach(function (k) {
                Object.keys(need[k]).forEach(function (pl) {
                    var L = TR.st.L[k], inch = TR.U.PRINT_IN[pl] || TR.U.PRINT_IN.FC, W = Math.round(inch[0] * 300), H = Math.round(inch[1] * 300);
                    var sc = Math.min(W / L.w, H / L.h);
                    if (sc > 1.15) warn.push(logos[k].code + ' (' + pl + '): the file is only ' + L.w + ' x ' + L.h + ' px, enlarged ' + sc.toFixed(1) + 'x to reach ' + inch[0] + ' x ' + inch[1] + ' in');
                    var cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(L.w * sc)); cv.height = Math.max(1, Math.round(L.h * sc));
                    var x = cv.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
                    x.drawImage(L.canvas, 0, 0, cv.width, cv.height);
                    jobs.push(new Promise(function (res) { cv.toBlob(function (b) { zip.file(logos[k].code + ' (' + pl + ').png', b); res(); }, 'image/png'); }));
                });
            });
            return Promise.all(jobs).then(function () {
                if (warn.length || noImg.length) zip.file('READ ME.txt', (warn.length ? 'Enlarged to reach print size, ask for a bigger file or a vector:\n' + warn.join('\n') + '\n\n' : '') + (noImg.length ? 'Not made here (PDF or AI files, make these by hand):\n' + noImg.map(function (k) { return logos[k].code + ' ' + (logos[k].name || ''); }).join('\n') + '\n' : ''));
                return zip.generateAsync({ type: 'blob' });
            }).then(function (blob) {
                var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
                a.download = String(w.team || 'team').replace(/[^a-z0-9]+/gi, '-').toLowerCase() + '-logo-files.zip';
                document.body.appendChild(a); a.click(); a.remove();
                btn.disabled = false;
                msg.textContent = jobs.length + ' files.' + (warn.length ? ' ' + warn.length + ' had to be enlarged, see READ ME.txt.' : '') + (noImg.length ? ' PDF or AI logos are not included.' : '') + ' Save them to the store\'s folder in the Logo Master Folder.';
            });
        }).catch(function (e) { btn.disabled = false; msg.textContent = 'Could not make the files: ' + e.message; });
    },

    // Checks a print shop would ask about, shown as hints, never as blockers.
    checkLogo: function (k) {
        var pv = TR.$('lg-pv-' + k), warn = TR.$('lg-warn-' + k), out = [];
        if (!TR.isImageLogo(k)) {
            pv.innerHTML = '<span>' + TR.esc(String(TR.st.rec.work.logos[k].name || 'File').split('.').pop().toUpperCase()) + ' file</span>';
            warn.innerHTML = '<p class="warn">Cannot be previewed here. Open it to check it, and convert it to a PNG for the mockups.</p>';
            return;
        }
        TR.logoSlotSrc(k).then(function (src) {
            if (!src) { pv.innerHTML = '<span>Missing</span>'; return; }
            var im = new Image(); im.crossOrigin = 'anonymous';
            im.onload = function () {
                pv.innerHTML = ''; pv.appendChild(im);
                var long = Math.max(im.naturalWidth, im.naturalHeight);
                if (long && long < 1000) out.push('Low resolution, ' + im.naturalWidth + ' x ' + im.naturalHeight + ' px. Print wants about 2000 px across, or a vector file.');
                try {
                    var c = document.createElement('canvas'), W = Math.min(200, im.naturalWidth), H = Math.min(200, im.naturalHeight);
                    c.width = W; c.height = H; var g = c.getContext('2d'); g.drawImage(im, 0, 0, W, H);
                    var px = [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2]].map(function (q) { return g.getImageData(q[0], q[1], 1, 1).data; });
                    if (px.every(function (d) { return d[3] > 240 && d[0] > 235 && d[1] > 235 && d[2] > 235; })) out.push('White background, not transparent. It will print as a white box on a dark garment.');
                } catch (e) { /* tainted canvas, skip the check */ }
                var hats = TR.st.rec.work.items.some(function (it) { return /Headwear|Bags/.test(TR.st.CAT[it.style] || '') && (it.logo || 'main') === k; });
                if (hats) out.push('Used on a hat or bag, which is usually embroidered: the decorator will need a vector or a digitized file.');
                warn.innerHTML = out.map(function (t) { return '<p class="warn">' + TR.esc(t) + '</p>'; }).join('');
            };
            im.onerror = function () { pv.innerHTML = '<span>Could not load</span>'; };
            im.src = src;
        });
    },

    // ---------- original and history ----------
    paneOrig: function () {
        var r = TR.st.rec;
        TR.$('pane').innerHTML =
            '<label class="f" for="d-notes">Staff notes</label><textarea id="d-notes" style="width:100%;min-height:90px">' + TR.esc(r.notes || '') + '</textarea>' +
            '<h3 style="margin:18px 0 6px;font-size:15px">Customer approval link <span class="sub">(optional)</span></h3><p class="sub" style="margin:0 0 6px">A private page where the customer can see the store and press Approve. Email the proof is the usual way.</p><button class="btn" type="button" id="d-link">Make the link</button>' +
            '<h3 style="margin:18px 0 6px;font-size:15px">History</h3><ul class="log">' + (r.log || []).slice().reverse().map(function (l) { return '<li>' + new Date(l.at).toLocaleString() + ': ' + TR.esc(l.what) + '</li>'; }).join('') + '</ul>' +
            '<h3 style="margin:18px 0 6px;font-size:15px">What the customer sent</h3><pre class="orig">' + TR.esc(r.text || JSON.stringify(r.req, null, 2)) + '</pre>' +
            // Out of the header on purpose: a permanent delete should not sit
            // one click from Save. Archive (the status) is the everyday way out.
            '<div style="margin-top:24px;padding-top:16px;border-top:1px solid var(--line)"><button class="btn danger" type="button" id="del">Delete this request</button> <span class="sub">Permanent. To just clear it from the inbox, set the status to Archived.</span></div>';
        TR.$('d-notes').addEventListener('input', function () { r.notes = this.value; TR.touch(); });
        TR.$('d-link').addEventListener('click', function () { TR.showLink(false); });
        TR.armDelete(TR.$('del'));
    },

    // ---------- build ----------
    // One product for the build. Each colour's option value names the code
    // of the logo printed on it and where, "Jet Black (D055 (FC))", the form
    // the Logo Master Folder and the hand built stores use; a colour whose
    // logo has no code yet is reported by codeProblems() and blocks the build.
    specFor: function (it) {
        var p = TR.st.P[it.style]; if (!p) return null;
        var cat = TR.st.CAT[p.s], pl = TR.U.plCode(it.placement, cat), logos = TR.st.rec.work.logos || {};
        return {
            style: p.s, name: p.n, category: cat, sizes: it.sizes || TR.U.sizesFor(p, cat), price: TR.U.sellPrice(it),
            logoCodes: (function () {
                var out = {}, ls = TR.locs(it, p);
                it.colors.forEach(function (n) {
                    [TR.logoOf(it, p, n, 'f')].concat(ls.map(function (l) { return TR.logoOf(it, p, n, l.which); })).forEach(function (k) { var L = k && logos[k]; if (L && L.code) out[String(L.code).toUpperCase()] = 1; });
                });
                return Object.keys(out);
            })(),
            names: it.names && it.names.on ? { on: true, price: it.names.price, where: it.names.where } : null,
            main: it.colors.length ? TR.mainOf(it, p) : null,
            colors: it.colors.map(function (n) {
                var k = TR.logoOf(it, p, n, 'f'), L = k && logos[k];
                return { name: n, label: L && L.code ? TR.U.codeLabel(n, L.code, pl) : TR.U.colorLabel(n, it.placement, L && L.label) };
            }),
        };
    },

    // Every logo that will print on something needs its Logo Master Folder
    // code before a build, because the code is what the colour names carry
    // and what the decorator files are named by.
    codeProblems: function () {
        var w = TR.st.rec.work, logos = w.logos || {}, need = {};
        w.items.forEach(function (it) {
            var p = TR.st.P[it.style]; if (!p) return;
            it.colors.forEach(function (n) {
                var k = TR.logoOf(it, p, n, 'f'); if (k) need[k] = 1;
                TR.locs(it, p).forEach(function (l) { var x = TR.logoOf(it, p, n, l.which); if (x) need[x] = 1; });
            });
        });
        return Object.keys(need).filter(function (k) { return logos[k] && !logos[k].code; }).map(function (k) { return TR.logoName(k); });
    },

    paneBuild: function () {
        var r = TR.st.rec, w = r.work, pane = TR.$('pane');
        if (!TR.st.D) { pane.innerHTML = '<p class="empty">Loading the product catalog...</p>'; return; }
        var problems = [];
        w.items.forEach(function (it) {
            var p = TR.st.P[it.style];
            if (!p) problems.push(it.style + ' is not in the catalog.');
            else {
                if (!it.colors.length) problems.push(p.n + ' has no colours.');
                if (TR.unknownColors(it, p).length) problems.push(p.n + ' lists a colour it does not come in: ' + TR.unknownColors(it, p).join(', ') + '.');
                if (!(it.sizes || TR.U.sizesFor(p, TR.st.CAT[p.s])).length) problems.push(p.n + ' has no sizes.');
                if (!(it.price > 0)) problems.push(p.n + ' has no price.');
            }
        });
        if (!w.items.length) problems.push('There are no products on this request.');
        if (!String(w.team || '').trim()) problems.push('The request needs a team name.');
        // Mockups and the decorator need the art, so no logo, no build.
        if (!Object.keys(w.logos || {}).length) problems.push('Upload the team\'s logo on the Logos tab.');
        // Codes are required unless staff tick "Build without logo codes" for
        // this store, in which case colour names fall back to "w/ Full Chest Logo".
        if (!w.noCodes) TR.codeProblems().forEach(function (l) { problems.push(l + ' needs its Logo Master Folder code (Logos tab), which goes in every colour name. Or tick Build without logo codes below.'); });
        // Supplier stock. A colour CONFIRMED low or out blocks the build until
        // staff remove it or tick that they are building it anyway. No data
        // (Charles River, or SanMar not answering) never blocks: an outage at
        // SanMar must not stop every store.
        var stock = TR.stockProblems(), checking = TR.stockChecking();
        if (checking) problems.push('Checking supplier stock, one moment.');
        if (stock.length && !w.lowStockOk) stock.forEach(function (t) { problems.push(t + '. Remove the colour on the Products tab, or tick Build with low-stock colours below.'); });
        var upd = r.req && r.req.mode === 'update';
        // Kept in site search unless staff untick it for this store.
        if (typeof w.searchable !== 'boolean') w.searchable = true;
        var undrawable = Object.keys(w.logos || {}).filter(function (k) { return !TR.isImageLogo(k); });
        var prev = r.build && r.build.at ? '<div class="msg ok">Built ' + TR.ago(r.build.at) + ': ' + (r.build.products || []).length + ' draft products' +
            (r.build.collection && r.build.collection.handle ? ', collection <a target="_blank" rel="noopener" href="' + TR.ADMIN + '/collections/' + TR.gidNum(r.build.collection.id) + '">' + TR.esc(r.build.collection.handle) + '</a>' : '') + '. Building again only adds products whose handles are still free.</div>' : '';
        pane.innerHTML = prev +
            (upd ? '<div class="msg">This adds to the existing store <b>' + TR.esc(r.req.store && r.req.store.name) + '</b>. New products take that store\'s tag and naming, styles it already carries are skipped, and no collection is created.</div>'
                : '') +
            '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="b-search"' + (w.searchable ? ' checked' : '') + '> Keep in site search</label>' +
            '<details class="more"' + (w.noCodes ? ' open' : '') + '><summary>More options</summary>' +
                (upd ? '' : '<div class="kv"><label class="f" for="b-tag">Collection tag</label><div><input type="text" id="b-tag" value="' + TR.esc(w.tag || '') + '" style="width:100%"><div class="sub">The store\'s collection shows every product with this tag.</div></div></div>') +
                '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="b-nocodes"' + (w.noCodes ? ' checked' : '') + '> Build without logo codes (colour names read "Jet Black w/ Full Chest Logo")</label>' +
            '</details>' +
            (stock.length || w.lowStockOk ? '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="b-lowstock"' + (w.lowStockOk ? ' checked' : '') + '> Build with low-stock colours</label>' : '') +
            (stock.length && w.lowStockOk ? '<div class="msg warn"><b>Building with low stock:</b><br>' + stock.map(TR.esc).join('<br>') + '</div>' : '') +
            (problems.length ? '<div class="msg bad"><b>Fix these first:</b><br>' + problems.map(TR.esc).join('<br>') + '</div>' : '') +
            (undrawable.length ? '<div class="msg warn">Logo ' + undrawable.map(function (k) { return TR.esc(TR.logoName(k)); }).join(', ') + ' is a PDF or AI file, so mockups made with it show the garment without the logo. Replace it with a PNG on the Logos tab for full mockups.</div>' : '') +
            TR.approvalBoxHtml(r) +
            '<p class="sub">Creates every product as a <b>draft</b>' + (upd ? '' : ' plus an unpublished collection') + ', with a mockup per colour. Nothing is seen by customers until you press Go live below.</p>' +
            '<div style="display:flex;gap:8px;margin:12px 0"><button class="btn" type="button" id="b-plan"' + (problems.length ? ' disabled' : '') + '>Preview (optional)</button><button class="btn pri" type="button" id="b-go"' + (problems.length ? ' disabled' : '') + '>Create drafts</button></div>' +
            '<div id="b-out"></div>' + TR.updHtml() + TR.liveHtml();
        var bt = TR.$('b-tag'); if (bt) bt.addEventListener('input', function () { w.tag = this.value; TR.touch(); });
        TR.$('b-search').addEventListener('change', function () { w.searchable = this.checked; TR.touch(); });
        // Redraw so the code requirement appears or disappears at once.
        TR.$('b-nocodes').addEventListener('change', function () { w.noCodes = this.checked; TR.touch(); TR.paneBuild(); });
        var ls = TR.$('b-lowstock'); if (ls) ls.addEventListener('change', function () { w.lowStockOk = this.checked; TR.touch(); TR.paneBuild(); });
        TR.wireApprovalBox(r);
        TR.$('b-plan').onclick = function () { TR.dryRun(); };
        TR.$('b-go').onclick = TR.build;
        if (TR.st.plan) TR.showPlan(TR.st.plan);
        TR.wireUpd();
        TR.wireLive();
    },

    // ---------- go live ----------
    // Publishes ONE store: only the drafts this request built, draft to
    // active, on the channels live team stores use, and the collection onto
    // the Team Stores page. Only after staff tick that the customer approved,
    // see a dry run, and confirm twice. The Worker enforces all of it again.
    STORE_URL: 'https://therunhouse.com/collections/',

    liveHtml: function () {
        var r = TR.st.rec, built = (r.build && r.build.products) || [];
        if (!built.length) return '';
        var done = r.live && r.live.at;
        return '<div class="golive"><h3>Go live</h3>' +
            (done ? '<div class="msg ok">Went live ' + TR.ago(r.live.at) + ': ' + (r.live.products || []).length + ' products' + (r.live.collection && r.live.collection.handle ? ', <a target="_blank" rel="noopener" href="' + TR.STORE_URL + TR.esc(r.live.collection.handle) + '">open the store</a>' : '') + '.</div>' : '') +
            '<p class="sub" style="max-width:760px">Publishes this request\'s ' + built.length + ' draft product' + (built.length === 1 ? '' : 's') + (r.req && r.req.mode === 'update' ? ' into the existing store' : ' and its collection, and puts the store on the Team Stores page') + '. Nothing else on the site is touched: products built by hand or by the back office automation, and anything archived, are left alone.</p>' +
            '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="gl-ok"> The customer approved this store.</label>' +
            '<label class="sub" style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="gl-nofeeds"> Leave out the Facebook and Google feeds (every other sales channel still gets it)</label>' +
            '<div style="display:flex;gap:8px;margin:8px 0"><button class="btn" type="button" id="gl-check" disabled>Check what goes live</button><button class="btn pri" type="button" id="gl-go" disabled>Go live</button></div><div id="gl-out"></div></div>';
    },

    wireLive: function () {
        var ok = TR.$('gl-ok'); if (!ok) return;
        var chk = TR.$('gl-check'), go = TR.$('gl-go'), out = TR.$('gl-out'), plan = null, armed = false;
        var feeds = TR.$('gl-nofeeds');
        ok.onchange = function () { chk.disabled = !ok.checked; go.disabled = true; plan = null; out.innerHTML = ''; };
        // Changing the channels means the plan shown is no longer the plan.
        feeds.onchange = function () { go.disabled = true; plan = null; out.innerHTML = ''; };
        chk.onclick = function () {
            if (TR.st.dirty) { TR.flash('Save your changes first.', 'warn'); return; }
            out.innerHTML = '<p class="sub">Reading the store from Shopify...</p>';
            TR.api('/team-requests/golive', { body: { id: TR.st.rec.id, dryRun: true, feeds: !feeds.checked } }).then(function (j) {
                if (j.__status !== 200) { out.innerHTML = '<p class="msg bad">' + TR.esc(j.error || j.reason || ('HTTP ' + j.__status)) + '</p>'; return; }
                plan = j.plan;
                var nothing = !plan.activate.length && !plan.collection;
                out.innerHTML = '<table class="plan"><tbody>' +
                    plan.activate.map(function (p) { return '<tr><td>' + TR.esc(p.title) + '</td><td>Draft to <b>active</b></td></tr>'; }).join('') +
                    plan.already.map(function (t) { return '<tr><td>' + TR.esc(t) + '</td><td class="sub">Already active, left alone</td></tr>'; }).join('') +
                    plan.archived.map(function (t) { return '<tr><td>' + TR.esc(t) + '</td><td style="color:var(--warn)">Archived, left alone</td></tr>'; }).join('') +
                    (plan.collection ? '<tr><td><b>' + TR.esc(plan.collection.title) + '</b> (collection)</td><td>Published, and ' + (plan.collection.directory ? 'already' : 'added') + ' on the Team Stores page</td></tr>' : '') +
                    '</tbody></table>' +
                    (plan.missing ? '<p class="msg warn">' + plan.missing + ' product' + (plan.missing === 1 ? ' was' : 's were') + ' deleted in Shopify since the build and will be skipped.</p>' : '') +
                    '<p class="sub">On these channels: ' + plan.channels.map(TR.esc).join(', ') + '.</p>' +
                    (nothing ? '<p class="msg">Nothing left to publish.</p>' : '');
                go.disabled = nothing;
            });
        };
        go.onclick = function () {
            if (!plan || !ok.checked) return;
            if (!armed) { armed = true; go.textContent = 'Click again to publish to customers'; go.classList.add('arm'); setTimeout(function () { armed = false; go.textContent = 'Go live'; go.classList.remove('arm'); }, 5000); return; }
            go.disabled = true; chk.disabled = true; go.textContent = 'Publishing...';
            TR.api('/team-requests/golive', { body: { id: TR.st.rec.id, dryRun: false, approved: true, feeds: !feeds.checked } }).then(function (j) {
                if (j.__status !== 200) { out.innerHTML = '<p class="msg bad">' + TR.esc(j.error || j.reason || ('HTTP ' + j.__status)) + '</p>'; go.textContent = 'Go live'; return; }
                TR.st.rec = j.rec; TR.loadList(); TR.renderDetail();
                var bad = j.results.filter(function (x) { return !x.ok; }).concat(j.collection && !j.collection.ok ? [j.collection] : []);
                TR.$('gl-out').innerHTML = (bad.length ? '<div class="msg warn">Some items did not publish:<br>' + bad.map(function (x) { return TR.esc(x.title) + ': ' + TR.esc((x.errors || []).join('; ')); }).join('<br>') + '</div>' : '<div class="msg ok">Live. ' + (j.collection ? '<a target="_blank" rel="noopener" href="' + TR.STORE_URL + TR.esc(j.collection.handle) + '">Open the store</a> and send the link to the customer.' : 'The new products are in the existing store.') + '</div>');
            });
        };
    },

    gidNum: function (gid) { return String(gid || '').split('/').pop(); },

    // then: run after a good plan arrives (Create drafts pressed with no plan).
    dryRun: function (then) {
        var go = function () {
            var specs = TR.st.rec.work.items.map(TR.specFor).filter(Boolean);
            TR.$('b-out').innerHTML = '<p class="sub">Checking which handles are free...</p>';
            TR.api('/team-requests/build', { body: { id: TR.st.rec.id, dryRun: true, searchable: !!TR.st.rec.work.searchable, products: specs } }).then(function (j) {
                if (j.__status !== 200) { TR.$('b-out').innerHTML = '<p class="msg bad">' + TR.esc(j.error || j.reason || ('HTTP ' + j.__status)) + '</p>'; return; }
                TR.st.plan = j.plan; TR.showPlan(j.plan);
                if (typeof then === 'function') then();
            });
        };
        if (TR.st.dirty) TR.save().then(function (ok) { if (ok) { TR.st.tab = 'build'; TR.renderDetail(); go(); } }); else go();
    },

    showPlan: function (plan) {
        var fresh = plan.products.filter(function (p) { return !p.exists; });
        var variants = fresh.reduce(function (a, p) { return a + p.variants; }, 0);
        TR.$('b-out').innerHTML =
            '<table class="plan"><thead><tr><th>Product</th><th>Sizes</th><th>Colours</th><th>Price</th><th>Variants</th><th></th></tr></thead><tbody>' +
            plan.products.map(function (p) {
                return '<tr><td><b>' + TR.esc(p.title) + '</b><br><span class="sub">' + TR.esc(p.handle) + (p.productType ? ' · ' + TR.esc(p.productType) : ' · no category') + '</span></td><td>' + TR.esc(p.sizes.join(', ')) + '</td><td>' + p.colors.map(TR.esc).join('<br>') + '</td><td>$' + TR.esc(p.price || '') + '' + (p.names ? '<br><span class="sub">' + TR.esc(p.names.add) + '<br>' + TR.esc(p.names.label) + '</span>' : '') + '</td><td>' + p.variants + '</td><td>' +
                    (p.exists ? '<span style="color:var(--warn)">Already exists, will be skipped</span>' : 'New draft') + '</td></tr>';
            }).join('') + '</tbody></table>' +
            (plan.update ? '<p>Into the existing store <b>' + TR.esc(plan.collection.title) + '</b> through its tag <b>' + TR.esc(plan.collection.tag) + '</b>.' + (plan.alreadyIn && plan.alreadyIn.length ? ' Already in the store, so skipped: ' + plan.alreadyIn.map(TR.esc).join(', ') + '.' : '') + '</p>'
                : '<p>Collection <b>' + TR.esc(plan.collection.title) + '</b> (' + TR.esc(plan.collection.handle) + '), rule TAG = <b>' + TR.esc(plan.collection.tag) + '</b>: ' + (plan.collection.exists ? '<span style="color:var(--warn)">already exists, left alone</span>' : 'will be created, unpublished') + '.</p>') +
            '<p class="sub">' + (plan.searchable ? 'Kept in site search.' : 'Hidden from site search.') + '</p>' +
            '<p><b>' + fresh.length + '</b> new draft products, <b>' + variants + '</b> variants.</p>';
        // A proof is optional and unsaved edits are saved by the button itself
        // (it re-plans first), so only "nothing new" holds it back.
        TR.$('b-go').disabled = !fresh.length;
        TR.$('b-go').textContent = !fresh.length ? 'Nothing new to create' : 'Create ' + fresh.length + ' draft' + (fresh.length === 1 ? '' : 's');
    },

    // Mockup: the garment photo on white with the logo where staff put it,
    // drawn exactly as the builder and this page draw it (fitLogo).
    loadImg: function (src) {
        return new Promise(function (res, rej) {
            var i = new Image(); if (!/^blob:|^data:/.test(src)) i.crossOrigin = 'anonymous';
            i.onload = function () { res(i); }; i.onerror = function () { rej(new Error('Could not load ' + src)); };
            i.src = src;
        });
    },

    // One drawing, two uses: the PNG uploaded to Shopify and the JPEG in the
    // proof PDF, so the customer approves exactly what gets built.
    mockup: function (it, colorName, back) {
        // 1600: SanMar's flats are about 1000 to 1500 px once trimmed, so this
        // is close to their own resolution rather than a blown up 420.
        return TR.mockupCanvas(it, colorName, 1600, back).then(function (cv) {
            return new Promise(function (res) { cv.toBlob(function (b) { res(b); }, 'image/png'); });
        });
    },

    // Draws one cleaned logo into a box on the garment, the same rule as the
    // preview and the back office renderer: fit inside, centred, top aligned,
    // then turned about the box centre.
    drawLogo: function (x, L, box, gx, gy, gw, gh, nw, nh) {
        if (!L || !box) return;
        var f = TR.U.fitLogo(box, L.w, L.h, nw, nh);
        x.save();
        if (box[4]) { var cx = gx + (box[0] + box[2] / 2) * gw, cy = gy + (box[1] + box[3] / 2) * gh; x.translate(cx, cy); x.rotate(box[4] * Math.PI / 180); x.translate(-cx, -cy); }
        x.drawImage(L.canvas, gx + f.x * gw, gy + f.y * gh, f.w * gw, f.h * gh);
        x.restore();
    },

    // One mockup: the front with its logo (and any sleeve logos), or with
    // back true, the back with its back and back neck logos.
    mockupCanvas: function (it, colorName, S, back) {
        var p = TR.st.P[it.style], c = p.c[TR.colorIdx(p, colorName)];
        var PAD = Math.round(S / 20), ls = TR.locs(it, p, colorName), L = TR.st.L || {};
        return TR.hiRes(p, colorName, back).then(function (h) { return h || TR.loadImg(back ? c[6] : c[2]); }).then(function (g) {
            var nw = g.naturalWidth || g.width, nh = g.naturalHeight || g.height;
            var cv = document.createElement('canvas'); cv.width = S; cv.height = S;
            var x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
            x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
            var sc = Math.min((S - 2 * PAD) / nw, (S - 2 * PAD) / nh);
            var gw = nw * sc, gh = nh * sc, gx = (S - gw) / 2, gy = (S - gh) / 2;
            x.drawImage(g, gx, gy, gw, gh);
            // Every extra logo on the side being drawn, each with its own logo.
            var side = function (sd) { ls.forEach(function (l) { if (l.side === sd) TR.drawLogo(x, L[TR.logoOf(it, p, colorName, l.which)], l.box, gx, gy, gw, gh, nw, nh); }); };
            if (back) {
                if (!c[7]) side('b');
            } else {
                if (!c[4]) TR.drawLogo(x, L[TR.logoOf(it, p, colorName, 'f')], TR.boxFor(it, p, colorName), gx, gy, gw, gh, nw, nh);
                side('f');
            }
            // The example name, on the side it prints (owner, 2026-11-23: the
            // Shopify photos showed no name). Same spot, text and colour as
            // the staff preview, so what staff approved is what gets uploaded.
            var spot = TR.nameSpot(it, p, colorName);
            if (spot && spot.box && (spot.side === 'b') === !!back) TR.drawName(x, spot, gx, gy, gw, gh);
            return cv;
        });
    },

    // Does this colour get a back mockup? Only with a back side logo and a
    // back photo.
    hasBack: function (it, p, colorName) {
        var c = p.c[TR.colorIdx(p, colorName)];
        if (!(c && c[6])) return false;
        if (TR.locs(it, p, colorName).some(function (l) { return l.side === 'b'; })) return true;
        // A name on the back with no back logo still needs a back photo.
        var spot = TR.nameSpot(it, p, colorName);
        return !!(spot && spot.box && spot.side === 'b');
    },
    // The name drawn into its box: the preview's sizing rule (62% of the box
    // height or 26% of its width, whichever is smaller, then shrunk to fit),
    // turned on its side for a tall sleeve strip. Back names print in Winner
    // Bold; a canvas can only use an installed font, so a heavy block face
    // stands in, as on the preview.
    drawName: function (x, spot, gx, gy, gw, gh) {
        var b = spot.box, bx = gx + b[0] * gw, by = gy + b[1] * gh, bw = b[2] * gw, bh = b[3] * gh;
        var tall = b[3] > b[2] * 1.4, run = tall ? bh : bw, across = tall ? bw : bh;
        var face = spot.side === 'b' ? "'Winner Bold', 'Winner-Bold', 'Arial Black', Impact, sans-serif" : "'Archivo Black', 'Arial Black', Impact, sans-serif";
        var text = String(spot.text || 'NAME').toUpperCase();
        var size = Math.min(across * 0.62, run * 0.26);
        x.save();
        x.font = '900 ' + size + 'px ' + face;
        var wd = x.measureText(text).width;
        if (wd > run * 0.94) { size = size * run * 0.94 / wd; x.font = '900 ' + size + 'px ' + face; }
        x.fillStyle = spot.color || '#ffffff';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.translate(bx + bw / 2, by + bh / 2);
        if (tall) x.rotate(Math.PI / 2);
        // A thin dark edge keeps a white name readable on a light garment.
        if (!TR.isDark(spot.color)) { x.lineWidth = Math.max(1, size * 0.06); x.strokeStyle = 'rgba(0,0,0,.35)'; x.strokeText(text, 0, 0); }
        x.fillText(text, 0, 0);
        x.restore();
    },

    build: function () {
        if (TR.st.busy) return;
        // Owner, 2026-11-23: no need to press Check the plan first. With no
        // plan, or unsaved edits, Create drafts saves, works out the plan
        // (which handles are free) and then builds straight on from it.
        if (!TR.st.plan || TR.st.dirty) {
            TR.dryRun(function () {
                if (TR.st.plan && TR.st.plan.products.some(function (p) { return !p.exists; })) TR.build();
            });
            return;
        }
        var r = TR.st.rec, plan = TR.st.plan;
        var out = TR.$('b-out'), go = TR.$('b-go');
        // EVERY line goes to the Worker, the same list the check planned, so
        // it decides the same names; it skips what exists by itself. Skipping
        // here by STYLE dropped every new line of a style the store already
        // had (bug report 2026-12-16, adding products to a team store), and
        // a shorter list could even make the Worker take a new line for the
        // existing product. plan.products[i] is all[i]: the check sent
        // work.items through specFor, which drops only styles with no data.
        var all = r.work.items.filter(function (it) { return TR.st.P[it.style]; });
        if (plan.products.length !== all.length) { TR.st.plan = null; TR.build(); return; }
        var jobs = [];
        all.forEach(function (it, i) {
            if (plan.products[i].exists) return;
            var p = TR.st.P[it.style];
            it.colors.forEach(function (n) {
                jobs.push({ it: it, i: i, color: n });
                if (TR.hasBack(it, p, n)) jobs.push({ it: it, i: i, color: n, back: true });
            });
        });
        TR.st.busy = true; go.disabled = true; TR.$('b-plan').disabled = true;
        var status = document.createElement('p'); status.className = 'msg warn'; out.prepend(status);
        var say = function (t) { status.textContent = t; };
        var blobs = [], done = 0;
        // Mockups one at a time: they are small and it keeps memory flat.
        var chain = Promise.resolve();
        jobs.forEach(function (j) {
            chain = chain.then(function () { return TR.mockup(j.it, j.color, j.back); }).then(function (b) { blobs.push(b); done++; say('Drawing mockups ' + done + ' of ' + jobs.length + '...'); });
        });
        chain.then(function () {
            say('Uploading ' + blobs.length + ' images to Shopify...');
            var files = jobs.map(function (j, k) { return { filename: j.it.style + '-' + String(j.color).replace(/[^a-z0-9]+/gi, '-') + (j.back ? '-back' : '') + '-' + k + '.png', mimeType: 'image/png', fileSize: blobs[k].size }; });
            return CatalogClient.stagedUploads(files).then(function (sj) {
                if (sj.__status !== 200 || !sj.targets || sj.targets.length !== files.length) throw new Error(sj.error || sj.reason || ('Could not get upload targets, HTTP ' + sj.__status));
                var urls = [], c2 = Promise.resolve(), up = 0;
                sj.targets.forEach(function (t, k) {
                    c2 = c2.then(function () { return CatalogClient.uploadToTarget(t, new File([blobs[k]], files[k].filename, { type: 'image/png' })); })
                        .then(function (u) { urls[k] = u; up++; say('Uploading images ' + up + ' of ' + files.length + '...'); });
                });
                return c2.then(function () { return urls; });
            });
        }).then(function (urls) {
            say('Creating drafts in Shopify...');
            // Keyed by LINE, not style and colour: two hoodies in Grey with
            // different logos are two lines, and by style and colour the last
            // one drawn went on both (bug report 2026-12-16, "mockups don't
            // reflect logo choice sometimes").
            var img = {}; jobs.forEach(function (j, k) { img[j.i + '|' + j.color + (j.back ? '|b' : '')] = urls[k]; });
            var specs = all.map(function (it, i) {
                var s = TR.specFor(it);
                s.colors.forEach(function (c) { c.image = img[i + '|' + c.name] || null; c.back = img[i + '|' + c.name + '|b'] || null; });
                return s;
            });
            return TR.api('/team-requests/build', { body: { id: r.id, dryRun: false, searchable: !!r.work.searchable, products: specs } });
        }).then(function (j) {
            TR.st.busy = false;
            if (j.__status !== 200) throw new Error(j.error || j.reason || ('HTTP ' + j.__status));
            TR.st.rec = j.rec; TR.st.plan = null;
            var ok = j.results.filter(function (x) { return x.ok; });
            // Lines already in Shopify come back skipped; they are not failures.
            var tried = j.results.filter(function (x) { return !x.skipped; }).length;
            var html = '<div class="msg ' + (ok.length === tried ? 'ok' : 'warn') + '">Created ' + ok.length + ' of ' + tried + ' as drafts.</div><table class="plan"><tbody>' +
                j.results.map(function (x) {
                    return '<tr><td>' + TR.esc(x.title || x.handle) + '</td><td>' + (x.ok ? '<a target="_blank" rel="noopener" href="' + TR.ADMIN + '/products/' + TR.gidNum(x.id) + '">Open in Shopify</a>' : x.skipped ? '<span style="color:var(--warn)">' + TR.esc(x.reason) + '</span>' : '<span style="color:var(--bad)">' + TR.esc((x.errors || []).join('; ')) + '</span>') + '</td></tr>';
                }).join('') + '</tbody></table>' +
                (j.collection ? '<p>Collection: ' + (j.collection.ok ? '<a target="_blank" rel="noopener" href="' + TR.ADMIN + '/collections/' + TR.gidNum(j.collection.id) + '">' + TR.esc(j.collection.title) + '</a>, unpublished' : TR.esc(j.collection.reason || (j.collection.errors || []).join('; '))) + '</p>' : '');
            TR.renderDetail();
            TR.$('b-out').innerHTML = html;
            TR.loadList();
        }).catch(function (e) {
            TR.st.busy = false;
            say('Stopped: ' + e.message + '. Nothing after this step ran.');
            status.className = 'msg bad';
            TR.$('b-plan').disabled = false;
        });
    },

    // ---------- change products this page built (2026-11-24) ----------
    // Owner: "make it so we can change existing products like colours". Only
    // products this page built, matched by the Worker; Check changes shows
    // exactly what each one gains and loses, and Update writes it, keeping
    // the product's URL, title, live status, tags and existing variants.
    builtItems: function () {
        var r = TR.st.rec, built = (r.build && r.build.products) || [];
        var styles = {}; built.forEach(function (b) { styles[String(b.style).toUpperCase()] = 1; });
        return (r.work.items || []).filter(function (it) { return TR.st.P[it.style] && styles[String(it.style).toUpperCase()]; });
    },
    updHtml: function () {
        var r = TR.st.rec, built = (r.build && r.build.products) || [];
        if (!built.length) return '';
        return '<h3 style="margin:26px 0 6px;font-size:16px">Change built products</h3>' +
            '<p class="sub" style="max-width:720px">Edit colours, sizes, price or names on the Products tab, then check what that changes on the ' + built.length + ' product' + (built.length === 1 ? '' : 's') + ' already in Shopify. A colour or size taken off is deleted from the product; a live product stays live.</p>' +
            '<div style="display:flex;gap:8px;margin:10px 0"><button class="btn" type="button" id="u-check">Check changes</button><button class="btn pri" type="button" id="u-go" disabled>Update in Shopify</button></div><div id="u-out"></div>';
    },
    wireUpd: function () {
        var c = TR.$('u-check'), g = TR.$('u-go'); if (!c) return;
        c.onclick = function () { TR.updCheck(); };
        g.onclick = function () { TR.updGo(); };
    },
    updRows: function (results) {
        var line = function (d) {
            var bits = [];
            if (d.colorsAdded.length) bits.push('<b style="color:var(--ok, #3fd28b)">+ ' + d.colorsAdded.map(TR.esc).join(', ') + '</b>');
            if (d.colorsRemoved.length) bits.push('<b style="color:var(--bad, #ff6b6b)">removes ' + d.colorsRemoved.map(TR.esc).join(', ') + '</b>');
            if (d.sizesAdded.length) bits.push('sizes + ' + d.sizesAdded.map(TR.esc).join(', '));
            if (d.sizesRemoved.length) bits.push('<span style="color:var(--bad, #ff6b6b)">sizes removed ' + d.sizesRemoved.map(TR.esc).join(', ') + '</span>');
            if (d.repriced) bits.push(d.repriced + ' price' + (d.repriced === 1 ? '' : 's') + ' changed');
            if (d.namesOn !== d.namesWere) bits.push(d.namesOn ? 'names added' : 'names removed');
            return bits.length ? bits.join(' · ') : '<span class="sub">no change</span>';
        };
        return '<table class="plan"><tbody>' + results.map(function (x) {
            return '<tr><td><b>' + TR.esc(x.title || x.style) + '</b>' + (x.status ? '<br><span class="sub">' + TR.esc(x.status === 'ACTIVE' ? 'Live' : x.status === 'DRAFT' ? 'Draft' : x.status) + '</span>' : '') + '</td><td>' +
                (x.skipped ? '<span class="sub">' + TR.esc(x.reason) + '</span>' : x.errors ? '<span style="color:var(--bad)">' + TR.esc(x.errors.join('; ')) + '</span>' : line(x.diff) + (x.ok ? ' <span style="color:var(--ok, #3fd28b)">Updated</span>' : '')) +
                (x.id ? ' <a target="_blank" rel="noopener" href="' + TR.ADMIN + '/products/' + TR.gidNum(x.id) + '">Open</a>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>';
    },
    updCheck: function () {
        var out = TR.$('u-out'), go = TR.$('u-go'), items = TR.builtItems();
        if (!items.length) { out.innerHTML = '<p class="sub">None of the products on the Products tab were built by this page yet.</p>'; return; }
        var run = function () {
            TR.$('u-out').innerHTML = '<p class="sub">Comparing with Shopify...</p>';
            TR.api('/team-requests/update-products', { body: { id: TR.st.rec.id, dryRun: true, searchable: !!TR.st.rec.work.searchable, products: items.map(TR.specFor) } }).then(function (j) {
                var o = TR.$('u-out'), g = TR.$('u-go'); if (!o) return;
                if (j.__status !== 200) { o.innerHTML = '<p class="msg bad">' + TR.esc(j.error || ('HTTP ' + j.__status)) + '</p>'; return; }
                TR.st.upd = j.results;
                var changes = j.results.filter(function (x) { var d = x.diff; return d && (d.variantsAdded || d.variantsRemoved || d.repriced || d.namesOn !== d.namesWere); });
                o.innerHTML = TR.updRows(j.results);
                g.disabled = !changes.length;
                g.textContent = changes.length ? 'Update ' + changes.length + ' product' + (changes.length === 1 ? '' : 's') + ' in Shopify' : 'Nothing to update';
            });
        };
        if (TR.st.dirty) TR.save().then(function (ok) { if (ok) { TR.st.tab = 'build'; TR.renderDetail(); run(); } }); else run();
    },
    updGo: function () {
        var r = TR.st.rec, res = TR.st.upd || [];
        var want = {}; res.forEach(function (x) { var d = x.diff; if (d && (d.variantsAdded || d.variantsRemoved || d.repriced || d.namesOn !== d.namesWere)) want[String(x.style).toUpperCase()] = 1; });
        var items = TR.builtItems().filter(function (it) { return want[String(it.style).toUpperCase()]; });
        if (!items.length || TR.st.busy) return;
        var removing = res.filter(function (x) { return x.diff && (x.diff.colorsRemoved.length || x.diff.sizesRemoved.length) && x.status === 'ACTIVE'; });
        if (removing.length && !window.confirm('This deletes colours or sizes from ' + removing.length + ' LIVE product' + (removing.length === 1 ? '' : 's') + ' in Shopify. Shoppers will no longer see them. Go ahead?')) return;
        var out = TR.$('u-out'), go = TR.$('u-go');
        TR.st.busy = true; go.disabled = true; TR.$('u-check').disabled = true;
        var status = document.createElement('p'); status.className = 'msg warn'; out.prepend(status);
        var say = function (t) { status.textContent = t; };
        // Fresh mockups for every colour, so a new colour has its photo and the
        // gallery matches what the product now offers. The same path as Build.
        var jobs = [];
        items.forEach(function (it, i) {
            var p = TR.st.P[it.style];
            it.colors.forEach(function (n) { jobs.push({ it: it, i: i, color: n }); if (TR.hasBack(it, p, n)) jobs.push({ it: it, i: i, color: n, back: true }); });
        });
        var blobs = [], done = 0, chain = Promise.resolve();
        jobs.forEach(function (j) { chain = chain.then(function () { return TR.mockup(j.it, j.color, j.back); }).then(function (b) { blobs.push(b); done++; say('Drawing mockups ' + done + ' of ' + jobs.length + '...'); }); });
        chain.then(function () {
            say('Uploading ' + blobs.length + ' images to Shopify...');
            var files = jobs.map(function (j, k) { return { filename: j.it.style + '-' + String(j.color).replace(/[^a-z0-9]+/gi, '-') + (j.back ? '-back' : '') + '-u' + k + '.png', mimeType: 'image/png', fileSize: blobs[k].size }; });
            return CatalogClient.stagedUploads(files).then(function (sj) {
                if (sj.__status !== 200 || !sj.targets || sj.targets.length !== files.length) throw new Error(sj.error || sj.reason || ('Could not get upload targets, HTTP ' + sj.__status));
                var urls = [], c2 = Promise.resolve(), up = 0;
                sj.targets.forEach(function (t, k) { c2 = c2.then(function () { return CatalogClient.uploadToTarget(t, new File([blobs[k]], files[k].filename, { type: 'image/png' })); }).then(function (u) { urls[k] = u; up++; say('Uploading images ' + up + ' of ' + files.length + '...'); }); });
                return c2.then(function () { return urls; });
            });
        }).then(function (urls) {
            say('Updating the products in Shopify...');
            // By line, as in Build: two lines of one style and colour carry different logos.
            var img = {}; jobs.forEach(function (j, k) { img[j.i + '|' + j.color + (j.back ? '|b' : '')] = urls[k]; });
            var specs = items.map(function (it, i) { var s = TR.specFor(it); s.colors.forEach(function (c) { c.image = img[i + '|' + c.name] || null; c.back = img[i + '|' + c.name + '|b'] || null; }); return s; });
            return TR.api('/team-requests/update-products', { body: { id: r.id, dryRun: false, searchable: !!r.work.searchable, products: specs } });
        }).then(function (j) {
            TR.st.busy = false;
            if (j.__status !== 200) throw new Error(j.error || ('HTTP ' + j.__status));
            if (j.rec) TR.st.rec = j.rec;
            var ok = j.results.filter(function (x) { return x.ok; }).length;
            TR.renderDetail();
            TR.$('u-out').innerHTML = '<div class="msg ' + (ok === j.results.length ? 'ok' : 'warn') + '">Updated ' + ok + ' of ' + j.results.length + ' in Shopify.</div>' + TR.updRows(j.results);
        }).catch(function (e) {
            TR.st.busy = false;
            say('Stopped: ' + e.message + '. Nothing after this step ran.');
            status.className = 'msg bad';
            var c = TR.$('u-check'); if (c) c.disabled = false;
        });
    },

    // ---------- team store sales ----------
    // Orders, units and revenue per team store, and what each team has earned
    // from fundraising. The Worker reads the orders with a Shopify bulk job;
    // this view starts it, polls it, and shows the last result meanwhile.
    showSales: function () {
        if (TR.st.dirty && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.dirty = false; TR.st.rec = null; TR.st.view = 'sales';
        history.replaceState(null, '', location.pathname);
        TR.st.sales = TR.st.sales || { sort: 'revenue', dir: -1, q: '', zero: false, period: 'year' };
        TR.renderList();
        TR.$('detail').innerHTML = '<p class="empty">Loading sales...</p>';
        TR.salesPoll(false);
    },

    sinceFor: function (period) {
        var d = new Date(), iso = function (x) { return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
        if (period === 'year') return d.getFullYear() + '-01-01';
        if (period === '90') return iso(new Date(d - 90 * 86400000));
        if (period === '365') return iso(new Date(d - 365 * 86400000));
        if (period === '730') return iso(new Date(d - 730 * 86400000));
        return TR.st.sales.custom || iso(new Date(d - 365 * 86400000));
    },

    salesPoll: function (loop) {
        TR.api('/team-requests/sales/status').then(function (j) {
            if (TR.st.view !== 'sales') return;
            if (j.__status !== 200) { TR.$('detail').innerHTML = '<p class="msg bad">' + TR.esc(j.error || j.reason || ('HTTP ' + j.__status)) + '</p>'; return; }
            var S = TR.st.sales;
            S.result = j.result; S.fund = j.fund || {}; S.state = j.state; S.objects = j.objects; S.error = j.error;
            TR.renderSales();
            clearTimeout(S.timer);
            if (j.state === 'running' || j.state === 'processing') S.timer = setTimeout(function () { TR.salesPoll(true); }, 4000);
        });
    },

    salesRun: function () {
        var S = TR.st.sales, since = TR.sinceFor(S.period);
        TR.api('/team-requests/sales/run', { body: { since: since } }).then(function (j) {
            if (j.__status !== 200) { S.error = j.error || j.reason || ('HTTP ' + j.__status); S.state = 'failed'; TR.renderSales(); return; }
            S.state = 'running'; S.objects = 0; S.error = ''; TR.renderSales();
            S.timer = setTimeout(function () { TR.salesPoll(true); }, 4000);
        });
    },

    // The fundraising markup a store carries: what staff saved for it, or the
    // percentage the customer picked on the builder for a store this tool
    // built, or none.
    fundFor: function (h) {
        var f = (TR.st.sales.fund || {})[h];
        if (f) return { pct: f.pct, paid: f.paid || 0, saved: true };
        var r = TR.st.list.filter(function (x) { return x.ch === h && x.f; })[0];
        return { pct: r ? r.f : 0, paid: 0, saved: false };
    },

    earned: function (revenue, pct) { return pct ? revenue * pct / (100 + pct) : 0; },
    money: function (n) { return '$' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },

    renderSales: function () {
        var S = TR.st.sales, R = S.result, el = TR.$('detail');
        var running = S.state === 'running' || S.state === 'processing';
        var since = TR.sinceFor(S.period);
        var head = '<div class="calhead"><h2 style="min-width:0">Team store sales</h2><span class="sp"></span>' +
            '<label class="sub" for="sl-p">Period</label><select id="sl-p">' + [['year', 'This year'], ['90', 'Last 90 days'], ['365', 'Last 365 days'], ['730', 'Last 2 years'], ['custom', 'Since a date']].map(function (o) {
                return '<option value="' + o[0] + '"' + (S.period === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
            }).join('') + '</select>' +
            (S.period === 'custom' ? '<input type="date" id="sl-c" value="' + TR.esc(S.custom || since) + '">' : '') +
            '<button class="btn pri" type="button" id="sl-run"' + (running ? ' disabled' : '') + '>' + (running ? 'Reading orders...' : 'Update from Shopify') + '</button></div>';
        var status = running ? '<div class="msg warn">Reading orders from Shopify' + (S.objects ? ', ' + Number(S.objects).toLocaleString() + ' records so far' : '') + '. A year takes a minute or two; this page updates by itself.</div>' :
            S.state === 'failed' ? '<div class="msg bad">' + TR.esc(S.error || 'The sales job did not finish.') + '</div>' : '';
        if (!R) { el.innerHTML = head + status + (running ? '' : '<p class="empty">No figures yet. Pick a period and press Update from Shopify.</p>'); TR.wireSales(); return; }

        var rows = R.stores.map(function (s) {
            var f = TR.fundFor(s.h), earned = TR.earned(s.revenue, f.pct);
            return { s: s, f: f, earned: earned, owed: earned - f.paid };
        });
        var q = (S.q || '').toLowerCase();
        var shown = rows.filter(function (r) { return (!q || r.s.n.toLowerCase().indexOf(q) >= 0) && (S.zero || r.s.units > 0 || q); });
        var key = S.sort, dir = S.dir;
        var val = function (r) { return key === 'name' ? r.s.n.toLowerCase() : key === 'earned' ? r.earned : key === 'owed' ? r.owed : key === 'last' ? r.s.last : r.s[key]; };
        shown.sort(function (a, b) { var x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
        var sold = rows.filter(function (r) { return r.s.units > 0; });
        var tot = sold.reduce(function (t, r) { t.o += r.s.orders; t.u += r.s.units; t.r += r.s.revenue; t.e += r.earned; t.w += Math.max(0, r.owed); return t; }, { o: 0, u: 0, r: 0, e: 0, w: 0 });
        // Orders, units and revenue come from the Worker's de-duplicated total
        // when it has one: a product in two stores is one sale, not two.
        if (R.total) { tot.o = R.total.orders; tot.u = R.total.units; tot.r = R.total.revenue; }
        var th = function (k, label, num) { return '<th class="' + (num ? 'num' : '') + '"><button type="button" data-sort="' + k + '">' + label + (S.sort === k ? (S.dir < 0 ? ' ↓' : ' ↑') : '') + '</button></th>'; };
        var stale = R.since !== since && !running ? '<div class="msg warn">These figures are from ' + TR.esc(TR.fmtDate(R.since)) + ' on. Press Update from Shopify for the period you picked.</div>' : '';

        el.innerHTML = head + status + stale +
            '<div class="sumrow"><div><span>Stores with sales</span><b>' + sold.length + '</b></div><div><span>Orders</span><b>' + tot.o.toLocaleString() + '</b></div><div><span>Units</span><b>' + tot.u.toLocaleString() + '</b></div><div><span>Revenue</span><b>' + TR.money(tot.r) + '</b></div><div><span>Teams earned</span><b>' + TR.money(tot.e) + '</b></div><div><span>Still owed</span><b>' + TR.money(tot.w) + '</b></div></div>' +
            '<p class="sub">Figures for ' + TR.esc(TR.fmtDate(R.since)) + ' to ' + TR.esc(new Date(R.at).toLocaleString()) + '. Revenue is what customers paid after discounts, less refunds; cancelled and test orders are left out. To work out what a team is owed, pick a period that covers the whole store, since <b>Paid</b> is everything paid to date.</p>' +
            '<div class="toolbar"><input type="search" id="sl-q" placeholder="Find a store" value="' + TR.esc(S.q || '') + '" aria-label="Find a store">' +
            '<label class="sub"><input type="checkbox" id="sl-z"' + (S.zero ? ' checked' : '') + '> Show the ' + (rows.length - sold.length) + ' stores with no sales</label><span class="sp"></span>' +
            '<button class="btn" type="button" id="sl-csv">Download CSV</button></div>' +
            '<div class="tablewrap"><table class="plan sales"><thead><tr>' + th('name', 'Store') + th('orders', 'Orders', 1) + th('units', 'Units', 1) + th('revenue', 'Revenue', 1) + th('last', 'Last sale') +
            '<th class="num">Fundraising</th>' + th('earned', 'Team earned', 1) + '<th class="num">Paid to date</th>' + th('owed', 'Still owed', 1) + '</tr></thead><tbody>' +
            shown.map(function (r) {
                var s = r.s;
                return '<tr data-h="' + TR.esc(s.h) + '"><td><button type="button" class="linkish" data-x="' + TR.esc(s.h) + '">' + TR.esc(s.n) + '</button></td>' +
                    '<td class="num">' + s.orders + '</td><td class="num">' + s.units + '</td><td class="num">' + TR.money(s.revenue) + '</td><td>' + (s.last ? TR.esc(TR.fmtDate(s.last)) : '') + '</td>' +
                    '<td class="num"><input type="number" min="0" max="100" step="1" class="pct" value="' + (r.f.pct || '') + '" placeholder="0" aria-label="Fundraising percent for ' + TR.esc(s.n) + '">%' + (r.f.pct && !r.f.saved ? ' <span class="sub" title="From the customer\'s request">req</span>' : '') + '</td>' +
                    '<td class="num">' + (r.f.pct ? TR.money(r.earned) : '') + '</td>' +
                    '<td class="num">' + (r.f.pct ? '<input type="number" min="0" step="0.01" class="paid" value="' + (r.f.paid || '') + '" placeholder="0" aria-label="Paid to ' + TR.esc(s.n) + '">' : '') + '</td>' +
                    '<td class="num ' + (r.owed > 0.005 ? 'owe' : '') + '">' + (r.f.pct ? TR.money(r.owed) : '') + '</td></tr>' +
                    '<tr class="detail-row hidden" data-d="' + TR.esc(s.h) + '"><td colspan="9">' + (s.top.length ? '<b>Best sellers</b><ul>' + s.top.map(function (t) { return '<li>' + TR.esc(t.t) + ': ' + t.u + ' units, ' + TR.money(t.r) + '</li>'; }).join('') + '</ul>' : 'No sales in this period.') + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            (shown.length ? '' : '<p class="empty">No store matches.</p>');
        TR.wireSales();
    },

    wireSales: function () {
        var S = TR.st.sales, el = TR.$('detail');
        TR.$('sl-p').onchange = function () { S.period = this.value; TR.renderSales(); };
        var c = TR.$('sl-c'); if (c) c.onchange = function () { S.custom = this.value; TR.renderSales(); };
        TR.$('sl-run').onclick = TR.salesRun;
        var qq = TR.$('sl-q'); if (!qq) return;
        qq.oninput = function () { S.q = this.value; var pos = this.selectionStart; TR.renderSales(); var n = TR.$('sl-q'); n.focus(); n.setSelectionRange(pos, pos); };
        TR.$('sl-z').onchange = function () { S.zero = this.checked; TR.renderSales(); };
        TR.$('sl-csv').onclick = TR.salesCsv;
        el.querySelectorAll('[data-sort]').forEach(function (b) {
            b.onclick = function () { var k = b.dataset.sort; S.dir = S.sort === k ? -S.dir : (k === 'name' ? 1 : -1); S.sort = k; TR.renderSales(); };
        });
        el.querySelectorAll('[data-x]').forEach(function (b) {
            b.onclick = function () { var d = el.querySelector('[data-d="' + CSS.escape(b.dataset.x) + '"]'); if (d) d.classList.toggle('hidden'); };
        });
        el.querySelectorAll('tr[data-h]').forEach(function (tr) {
            var h = tr.dataset.h, pct = tr.querySelector('.pct'), paid = tr.querySelector('.paid');
            var save = function () {
                var f = TR.fundFor(h);
                var body = { h: h, pct: pct ? Number(pct.value) || 0 : f.pct, paid: paid ? Number(paid.value) || 0 : f.paid };
                TR.api('/team-requests/sales/fund', { body: body }).then(function (j) {
                    if (j.__status !== 200) { el.insertAdjacentHTML('afterbegin', '<div class="msg bad">' + TR.esc(j.error || j.reason || 'Could not save') + '</div>'); return; }
                    S.fund = j.fund; TR.renderSales();
                });
            };
            if (pct) pct.onchange = save;
            if (paid) paid.onchange = save;
        });
    },

    // The table as a spreadsheet, every store including those with no sales.
    salesCsv: function () {
        var R = TR.st.sales.result; if (!R) return;
        // Quoted without a regex literal: the repo's wiring test lexer reads a
        // quote inside a regex as the start of a string (see CLAUDE.md).
        var DQ = String.fromCharCode(34);
        var q = function (v) { v = String(v == null ? '' : v); return (v.indexOf(DQ) >= 0 || v.indexOf(',') >= 0 || v.indexOf('\n') >= 0) ? DQ + v.split(DQ).join(DQ + DQ) + DQ : v; };
        var lines = [['Store', 'Collection', 'Orders', 'Units', 'Revenue', 'Last sale', 'Fundraising %', 'Team earned', 'Paid to date', 'Still owed'].join(',')];
        R.stores.forEach(function (s) {
            var f = TR.fundFor(s.h), e = TR.earned(s.revenue, f.pct);
            lines.push([s.n, s.h, s.orders, s.units, s.revenue.toFixed(2), s.last, f.pct || 0, e.toFixed(2), (f.paid || 0).toFixed(2), (e - (f.paid || 0)).toFixed(2)].map(q).join(','));
        });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
        a.download = 'team-store-sales-from-' + R.since + '.csv';
        document.body.appendChild(a); a.click(); a.remove();
    },

    // ---------- all team stores ----------
    // Every team store with the facts that say whether a customer can find
    // it. The Worker merges the site's Team Stores page, the builder catalog
    // and stores built here, then looks each up in Shopify (worker/src/
    // teamreq-stores.js). Sales are the last Store sales run, not a new one.
    // ---------- start a store yourself (2026-11-23) ----------
    // A store staff set up themselves (a coach who phoned, more items for an
    // existing store) starts here and becomes an ordinary request: the same
    // Products, Logos and Build tabs, the same proof and the same create-only,
    // draft-only Build. The Worker refuses a NEW store whose name is already
    // a store, and reads an EXISTING one first, so this cannot make a second
    // store for a team or add to one Build cannot reach.
    showCreate: function (store) {
        if (TR.st.dirty && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.dirty = false; TR.st.rec = null; TR.st.view = 'create';
        history.replaceState(null, '', location.pathname);
        TR.st.cr = { mode: store ? 'update' : 'new', store: store || null, q: '', team: '', cname: '', cemail: '', cphone: '', notes: '', busy: false, err: null, clash: null };
        TR.st.sto = TR.st.sto || { q: '', f: 'all', sort: 'name', data: null, loading: false };
        TR.renderList();
        TR.renderCreate();
        if (!TR.st.sto.data) TR.loadStores(false);
        window.scrollTo(0, 0);
    },

    renderCreate: function () {
        var C = TR.st.cr, el = TR.$('detail');
        if (!C || TR.st.view !== 'create') return;
        var me = TR.myName().trim(), esc = TR.esc;
        var S = TR.st.sto || {}, stores = (S.data && S.data.stores) || [];
        var canAdd = function (s) { return !s.missing && s.tags && s.tags.length; };
        var pick = '';
        if (C.mode === 'update') {
            if (C.store) {
                pick = '<div class="msg"><b>' + esc(C.store.n) + '</b> · ' + esc(C.store.h) + (C.store.tags && C.store.tags.length ? ' · tag ' + esc(C.store.tags.join(', ')) : '') +
                    ' · ' + (C.store.products || 0) + (C.store.products === 1 ? ' product' : ' products') +
                    ' <button type="button" class="btn" id="cr-change" style="margin-left:8px">Pick another store</button></div>';
            } else {
                var q = C.q.trim().toLowerCase();
                C.hits = q ? stores.filter(function (s) { return !s.missing && (s.n + ' ' + s.h + ' ' + (s.tags || []).join(' ')).toLowerCase().indexOf(q) >= 0; }).slice(0, 12) : [];
                pick = '<label class="f" for="cr-q">Which store?</label>' +
                    '<input type="search" id="cr-q" placeholder="Search store name or handle" value="' + esc(C.q) + '" autocomplete="off" style="max-width:420px;width:100%">' +
                    (!S.data ? '<p class="sub">Loading the store list...</p>' : q && !C.hits.length ? '<p class="sub">No store matches.</p>' : '') +
                    '<div class="crhits" style="max-width:520px;margin-top:6px">' + C.hits.map(function (s, i) {
                        var ok = canAdd(s);
                        return '<button type="button" class="row" data-pick="' + i + '"' + (ok ? '' : ' disabled') + ' style="display:block;width:100%;text-align:left">' +
                            '<div class="t"><span>' + esc(s.n) + '</span></div><div class="m">' + esc(s.h) + ' · ' + (s.products || 0) + ' products' +
                            (ok ? '' : ' · hand picked, no tag rule, so products cannot be added from here') + '</div></button>';
                    }).join('') + '</div>';
            }
        }
        var field = function (id, label, val, ph, type) {
            return '<div><label class="f" for="' + id + '">' + label + '</label><input type="' + (type || 'text') + '" id="' + id + '" value="' + esc(val) + '" placeholder="' + esc(ph || '') + '" autocomplete="off" style="width:100%"></div>';
        };
        // The Worker only refuses an EXACT name clash. A store called "Canton
        // Track & Field" is still the same team as "Canton Track", so stores
        // sharing the name's distinctive words are offered as you type.
        var similar = '';
        if (C.mode === 'new' && C.team.trim().length >= 3 && stores.length) {
            // Filler only. Sport words stay: "track" is what tells Canton Track
            // apart from Canton Tennis.
            var STOP = { the: 1, and: 1, team: 1, store: 1, club: 1, high: 1, school: 1, girls: 1, boys: 1, womens: 1, mens: 1 };
            var words = function (s) { return String(s).toLowerCase().replace(/&/g, ' ').split(/[^a-z0-9]+/).filter(function (x) { return x.length >= 3 && !STOP[x]; }); };
            var mine = words(C.team);
            if (mine.length) {
                C.similar = stores.filter(function (s) { return !s.missing; }).map(function (s) {
                    var theirs = words(s.n), hit = mine.filter(function (x) { return theirs.indexOf(x) >= 0; }).length;
                    return { s: s, score: hit / mine.length };
                }).filter(function (o) { return o.score >= 0.5; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 6).map(function (o) { return o.s; });
                if (C.similar.length) similar = '<div class="msg warn" style="max-width:720px"><b>Is it one of these?</b> Adding to an existing store keeps one store per team. ' +
                    C.similar.map(function (s, i) { return '<button type="button" class="btn" data-sim="' + i + '" style="margin:4px 6px 0 0"' + (canAdd(s) ? '' : ' disabled title="Hand picked, no tag rule"') + '>' + esc(s.n) + ' <span class="sub">' + (s.products || 0) + '</span></button>'; }).join('') + '</div>';
            }
        }
        var ready = me && (C.mode === 'new' ? C.team.trim() : C.store) && !C.busy;
        el.innerHTML = '<div class="calhead"><h2 style="min-width:0">Start a store</h2></div>' +
            '<p class="sub" style="max-width:720px">For a store you are setting up yourself: a coach who called or emailed, a store rebuilt from an old order, or more items for a store that is already live. ' +
            'It becomes an ordinary request: add products, logos and prices, send the proof, then Build. Nothing is created in Shopify until Build, and Build only ever makes drafts.</p>' +
            '<div class="chips" role="group" aria-label="What kind" style="margin:14px 0">' +
                '<button type="button" class="chip' + (C.mode === 'new' ? ' on' : '') + '" data-cm="new">New store</button>' +
                '<button type="button" class="chip' + (C.mode === 'update' ? ' on' : '') + '" data-cm="update">Add to an existing store</button></div>' +
            (C.mode === 'new' ? '<div style="max-width:420px">' + field('cr-team', 'Team or store name', C.team, 'e.g. Canton Lacrosse') +
                '<p class="sub" style="margin-top:4px">This names the store, its collection and every product ("Canton Lacrosse - Hoodie (PC78H)").</p></div>' + similar : pick) +
            '<h3 style="margin:18px 0 6px;font-size:14px">Customer contact <span class="sub">(optional now, needed to email the proof)</span></h3>' +
            '<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;max-width:720px">' +
                field('cr-cname', 'Name', C.cname, 'Coach name') + field('cr-cemail', 'Email', C.cemail, 'coach@school.org', 'email') + field('cr-cphone', 'Phone', C.cphone, '') + '</div>' +
            '<div style="max-width:720px;margin-top:10px"><label class="f" for="cr-notes">Notes for whoever picks this up</label><textarea id="cr-notes" rows="3" style="width:100%">' + esc(C.notes) + '</textarea></div>' +
            (me ? '<p class="sub" style="margin-top:10px">Started by <b>' + esc(me) + '</b>, and handled by you until someone else claims it.</p>'
                : '<p class="msg warn" style="margin-top:10px">Type your name in <b>You are</b> (left) first, so the request shows who started it.</p>') +
            (C.err ? '<p class="msg bad">' + esc(C.err) + (C.clash ? ' <button type="button" class="btn" id="cr-clash">Add to that store instead</button>' : '') + '</p>' : '') +
            '<div style="margin-top:14px"><button type="button" class="btn pri" id="cr-go"' + (ready ? '' : ' disabled') + '>' + (C.busy ? 'Starting...' : 'Start the request') + '</button></div>';
        TR.wireCreate();
    },

    wireCreate: function () {
        var C = TR.st.cr, el = TR.$('detail');
        var bind = function (id, key, rerender) {
            var n = TR.$(id); if (!n) return;
            n.oninput = function () {
                C[key] = this.value;
                if (rerender) { var pos = this.selectionStart; TR.renderCreate(); var m = TR.$(id); if (m) { m.focus(); try { m.setSelectionRange(pos, pos); } catch (e) {} } }
                else { var go = TR.$('cr-go'); if (go) go.disabled = !(TR.myName().trim() && (C.mode === 'new' ? C.team.trim() : C.store) && !C.busy); }
            };
        };
        bind('cr-team', 'team', true); bind('cr-cname', 'cname'); bind('cr-cemail', 'cemail'); bind('cr-cphone', 'cphone'); bind('cr-notes', 'notes'); bind('cr-q', 'q', true);
        el.querySelectorAll('[data-cm]').forEach(function (b) { b.onclick = function () { C.mode = b.dataset.cm; C.err = null; C.clash = null; TR.renderCreate(); }; });
        el.querySelectorAll('[data-pick]').forEach(function (b) { b.onclick = function () { C.store = C.hits[Number(b.dataset.pick)]; C.err = null; TR.renderCreate(); }; });
        var ch = TR.$('cr-change'); if (ch) ch.onclick = function () { C.store = null; TR.renderCreate(); };
        el.querySelectorAll('[data-sim]').forEach(function (b) { b.onclick = function () { C.mode = 'update'; C.store = C.similar[Number(b.dataset.sim)]; C.err = null; TR.renderCreate(); }; });
        var cl = TR.$('cr-clash'); if (cl) cl.onclick = function () {
            var stores = (TR.st.sto && TR.st.sto.data && TR.st.sto.data.stores) || [];
            C.mode = 'update'; C.store = stores.find(function (s) { return s.h === C.clash; }) || null; C.q = C.store ? '' : C.clash; C.err = null; C.clash = null;
            TR.renderCreate();
        };
        TR.$('cr-go').onclick = TR.create;
    },

    create: function () {
        var C = TR.st.cr; if (!C || C.busy) return;
        C.busy = true; C.err = null; C.clash = null; TR.renderCreate();
        TR.api('/team-requests/create', { body: {
            mode: C.mode, team: C.team.trim(), handle: C.store ? C.store.h : '', by: TR.myName().trim(),
            contactName: C.cname, contactEmail: C.cemail.trim(), contactPhone: C.cphone, notes: C.notes,
        } }).then(function (j) {
            C.busy = false;
            if (j.__status !== 200) { C.err = j.error || ('HTTP ' + j.__status); C.clash = j.handle || null; TR.renderCreate(); return; }
            TR.st.cr = null; TR.st.tab = 'products';
            TR.loadList().then(function () { TR.open(j.id); });
        });
    },

    showStores: function () {
        if (TR.st.dirty && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.dirty = false; TR.st.rec = null; TR.st.view = 'stores';
        history.replaceState(null, '', location.pathname);
        TR.st.sto = TR.st.sto || { q: '', f: 'all', sort: 'name', data: null, loading: false };
        TR.renderList();
        if (TR.st.sto.data) TR.renderStores(); else TR.loadStores(false);
        window.scrollTo(0, 0);
    },

    loadStores: function (fresh) {
        var S = TR.st.sto; if (S.loading) return;
        S.loading = true; S.err = null;
        if (TR.st.view === 'stores') {
            if (!S.data) TR.$('detail').innerHTML = '<p class="empty">Gathering every team store from the site and from Shopify. This takes a few seconds...</p>';
            else TR.renderStores();
        }
        TR.api('/team-requests/stores' + (fresh ? '?fresh=1' : '')).then(function (j) {
            S.loading = false;
            if (j.__status !== 200) { S.err = j.error || ('HTTP ' + j.__status); if (!S.data) { if (TR.st.view === 'stores') TR.$('detail').innerHTML = '<p class="msg bad">' + TR.esc(S.err) + '</p>'; return; } }
            else { S.data = j; S.err = j.error || null; }
            if (TR.st.view === 'stores') TR.renderStores();
            if (TR.st.view === 'create') TR.renderCreate();
        });
    },

    STORE_FILTERS: {
        all: { label: 'All', test: function () { return true; } },
        site: { label: 'On the site', test: function (s) { return s.onSite === true; } },
        hidden: { label: 'Not on the site', test: function (s) { return s.onSite === false; } },
        built: { label: 'Built here', test: function (s) { return !!s.req; } },
        empty: { label: 'No products', test: function (s) { return !s.missing && !s.products; } },
    },

    renderStores: function () {
        var S = TR.st.sto, d = S.data, el = TR.$('detail');
        if (!d || TR.st.view !== 'stores') return;
        var q = S.q.toLowerCase(), all = d.stores || [];
        var rows = all.filter(function (s) {
            if (!TR.STORE_FILTERS[S.f].test(s)) return false;
            return !q || (s.n + ' ' + s.h + ' ' + (s.tags || []).join(' ')).toLowerCase().indexOf(q) >= 0;
        });
        var by = {
            name: function (a, b) { return a.n.localeCompare(b.n); },
            updated: function (a, b) { return String(b.updated).localeCompare(String(a.updated)); },
            products: function (a, b) { return (b.products || 0) - (a.products || 0); },
            sales: function (a, b) { return ((b.sales && b.sales.revenue) || 0) - ((a.sales && a.sales.revenue) || 0); },
        };
        rows.sort(by[S.sort] || by.name);
        var n = function (k) { return all.filter(TR.STORE_FILTERS[k].test).length; };
        var siteN = n('site'), hidN = n('hidden');
        var head = '<div class="calhead"><h2 style="min-width:0">Team stores</h2><span class="sub">' +
            (d.siteOk ? siteN + ' on the site, ' + hidN + ' not' : 'The site\'s Team Stores page could not be read, so "on the site" is unknown') +
            '. Checked ' + TR.ago(d.at) + '.</span><span class="sp"></span>' +
            '<button class="btn" type="button" id="sto-refresh"' + (S.loading ? ' disabled' : '') + '>' + (S.loading ? 'Checking...' : 'Refresh') + '</button></div>' +
            (S.err ? '<p class="msg warn">' + TR.esc(S.err) + '</p>' : '');
        var tools = '<div class="toolbar"><input type="search" id="sto-q" placeholder="Search name, handle or tag" value="' + TR.esc(S.q) + '" aria-label="Search stores" style="max-width:360px;flex:1">' +
            '<div class="chips" role="group" aria-label="Show">' + Object.keys(TR.STORE_FILTERS).map(function (k) {
                return '<button type="button" class="chip' + (S.f === k ? ' on' : '') + '" data-sf="' + k + '">' + TR.STORE_FILTERS[k].label + ' <span class="sub">' + n(k) + '</span></button>';
            }).join('') + '</div>' +
            '<label class="sub" style="display:flex;gap:6px;align-items:center">Sort <select id="sto-sort">' + [['name', 'Name'], ['updated', 'Recently changed'], ['products', 'Most products'], ['sales', 'Most sales']].map(function (o) {
                return '<option value="' + o[0] + '"' + (S.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
            }).join('') + '</select></label></div>';
        var salesNote = d.salesSince ? 'Sales since ' + TR.fmtDate(d.salesSince) + ', from the last Store sales run' + (d.salesAt ? ' (' + TR.ago(d.salesAt) + ')' : '') + '.' : 'No Store sales run yet, so no sales figures. Run one on the Store sales tab.';
        var MAX = 300, shown = rows.slice(0, MAX);
        var table = '<table class="rtable stotable"><thead><tr><th>Store</th><th>On the site</th><th class="opt">Products</th><th class="opt">Sales</th><th class="opt">Last changed</th><th>Open</th></tr></thead><tbody>' +
            shown.map(function (s) {
                var site = s.onSite === true ? '<span class="tag approved">Listed</span>'
                    : s.onSite === false ? '<span class="tag dup">Not listed</span><div class="te">' + TR.esc(s.why || '') + '</div>'
                    : '<span class="sub">Unknown</span>';
                var sales = s.sales && s.sales.orders ? TR.money(s.sales.revenue) + '<div class="te">' + s.sales.orders + (s.sales.orders === 1 ? ' order' : ' orders') + (s.sales.last ? ', last ' + TR.esc(TR.fmtDate(s.sales.last)) : '') + '</div>' : '<span class="sub">' + (d.salesSince ? 'None' : '') + '</span>';
                var links = (s.missing ? '' : '<a target="_blank" rel="noopener" href="' + TR.esc(TR.STORE_URL + s.h) + '">Store</a>') +
                    (s.id ? ' · <a target="_blank" rel="noopener" href="' + TR.esc(TR.ADMIN + '/collections/' + TR.gidNum(s.id)) + '">Shopify</a>' : '') +
                    (s.req ? ' · <a href="#' + TR.esc(s.req.id) + '" data-open="' + TR.esc(s.req.id) + '">Request</a>' : '') +
                    // Only a store with a TAG rule can take new products from Build.
                    (!s.missing && s.tags && s.tags.length ? ' <button type="button" class="btn" data-addto="' + TR.esc(s.h) + '" style="margin-left:6px;padding:2px 8px">Add products</button>' : '');
                return '<tr><td><div class="tn">' + TR.esc(s.n) + '</div><div class="te">' + TR.esc(s.h) + (s.tags && s.tags.length ? ' · tag ' + TR.esc(s.tags.join(', ')) : '') + '</div></td>' +
                    '<td>' + site + '</td><td class="opt">' + (s.missing ? '<span class="sub">-</span>' : s.products) + '</td><td class="opt">' + sales + '</td>' +
                    '<td class="opt dim">' + (s.updated ? TR.esc(TR.ago(s.updated)) : '') + '</td><td class="stolinks">' + links + '</td></tr>';
            }).join('') + '</tbody></table>';
        var old = window.scrollY;
        el.innerHTML = head + tools + '<p class="sub" style="margin:4px 0 8px">' + rows.length + (rows.length === 1 ? ' store' : ' stores') + '. ' + salesNote + '</p>' +
            (rows.length ? table : '<p class="empty">No store matches.</p>') +
            (rows.length > MAX ? '<p class="sub">Showing the first ' + MAX + '. Search or filter to narrow it.</p>' : '');
        window.scrollTo(0, old);
        TR.wireStores();
    },

    wireStores: function () {
        var S = TR.st.sto, el = TR.$('detail');
        var qq = TR.$('sto-q');
        qq.oninput = function () { S.q = this.value; var pos = this.selectionStart; TR.renderStores(); var n = TR.$('sto-q'); n.focus(); n.setSelectionRange(pos, pos); };
        el.querySelectorAll('[data-sf]').forEach(function (b) { b.onclick = function () { S.f = b.dataset.sf; TR.renderStores(); }; });
        TR.$('sto-sort').onchange = function () { S.sort = this.value; TR.renderStores(); };
        TR.$('sto-refresh').onclick = function () { TR.loadStores(true); };
        el.querySelectorAll('[data-open]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); TR.open(a.dataset.open); }; });
        el.querySelectorAll('[data-addto]').forEach(function (b) {
            b.onclick = function () { TR.showCreate((S.data.stores || []).find(function (s) { return s.h === b.dataset.addto; })); };
        });
    },

    // ---------- placements: where a logo prints on each style ----------
    // Every box starts as the CATALOG's, and the catalog's boxes ARE Dan's
    // placement tool numbers: fcb, lcb, pb and loc in the builder catalog
    // are identical to his builder_data.json, which his render_mockups.py
    // draws from, measured on the trimmed garment photo (our catalog photos
    // are already trimmed). This tab stores only what staff CHANGE, zone by
    // zone, so a style nobody touched keeps following his numbers. A store
    // can still move its own logo on top of either.
    //
    // NOT imported, on purpose: the placements.json export that ships with
    // his tool. It is an older dataset, not what his renderer reads (several
    // garments carry one identical untouched default, ST350's back box is a
    // 12% wide sliver), and seeding it on 2026-11-05 pulled every mockup
    // away from his current numbers until it was removed the same day.
    PZ: {
        fc: { label: 'Full chest', side: 'f' },
        lc: { label: 'Left chest', side: 'f' },
        pb: { label: 'Front', side: 'f' },
        sl: { label: 'Sleeve', side: 'f', loc: 'Sleeve' },
        bk: { label: 'Back', side: 'b', loc: 'Back' },
        bn: { label: 'Back neck', side: 'b', loc: 'Back neck' },
    },

    // The zones a style has, in the order the placement tool lists them.
    plZones: function (p) {
        var z = p.ch ? ['fc', 'lc'] : (p.pb ? ['pb'] : []);
        ['sl', 'bk', 'bn'].forEach(function (k) {
            var l = p.loc && p.loc[TR.PZ[k].loc]; if (!l) return;
            if (l[0] === 'b' && !p.c.some(function (c) { return c[6]; })) return;
            z.push(k);
        });
        return z;
    },

    // What the one fixed placement of a style is called: its catalog pm.
    plLabel: function (p, z) {
        if (z !== 'pb') return TR.PZ[z].label;
        if (/headwear|bags|accessor/i.test(TR.st.CAT[p.s] || '')) return 'Front';
        return { lc: 'Left chest', lg: 'Left leg' }[p.pm] || 'Full chest';
    },

    plInches: function (p, z) {
        var s = TR.U.PRINT_IN[TR.U.plCode(TR.plLabel(p, z), TR.st.CAT[p.s])];
        return s ? s[0] + ' x ' + s[1] + ' in' : '';
    },

    // Dan's box for a zone, straight out of the catalog.
    danBox: function (p, z) {
        if (z === 'fc') return p.fcb || null; if (z === 'lc') return p.lcb || null; if (z === 'pb') return p.pb || null;
        var l = p.loc && p.loc[TR.PZ[z].loc]; return l ? l[1] : null;
    },

    // What is in force now: a saved staff change, else Dan's.
    liveBox: function (p, z) { var t = TR.tplOf(p); return (t && t[z]) || TR.danBox(p, z); },

    sameBox: function (a, b) {
        if (!a || !b) return !a && !b;
        var n = function (x) { x = TR.box5(x); return x.slice(0, 4).map(function (v) { return Math.round(v * 1000); }).concat([Math.round(x[4])]).join(','); };
        return n(a) === n(b);
    },

    // The box being edited: an unsaved draft, else what is in force.
    pzBox: function (p, z) {
        var d = TR.st.pl.drafts[p.s];
        return TR.box5((d && d[z]) || TR.liveBox(p, z));
    },

    pzUnsaved: function (s) {
        var d = TR.st.pl.drafts[s], p = TR.st.P[s]; if (!d || !p) return 0;
        return Object.keys(d).filter(function (z) { return !TR.sameBox(d[z], TR.liveBox(p, z)); }).length;
    },

    // A plain sample logo to place against: round (a crest) or wide (a
    // wordmark), the two shapes the placement tool tests with.
    sampleLogo: function (wide) {
        var svg = wide
            ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><rect width="300" height="100" rx="8" fill="#e0542a" fill-opacity=".85"/><text x="150" y="66" font-family="Arial" font-weight="700" font-size="48" fill="#fff" text-anchor="middle">TEAM</text></svg>'
            : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#e0542a" fill-opacity=".85"/><text x="50" y="60" font-family="Arial" font-weight="700" font-size="28" fill="#fff" text-anchor="middle">TEAM</text></svg>';
        return 'data:image/svg+xml,' + encodeURIComponent(svg);
    },

    showPlacements: function () {
        if (TR.st.dirty && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.dirty = false; TR.st.rec = null; TR.st.view = 'place';
        history.replaceState(null, '', location.pathname);
        TR.st.pl = TR.st.pl || { q: '', filter: 'all', style: null, zone: null, color: null, wide: false, drafts: {} };
        TR.renderList(); TR.renderPlacements();
        window.scrollTo(0, 0);
    },

    renderPlacements: function () {
        var S = TR.st.pl, el = TR.$('detail');
        if (!S || TR.st.view !== 'place') return;
        if (!TR.st.D) { el.innerHTML = '<p class="empty">Loading the product catalog...</p>'; return; }
        var TPL = TR.st.TPL || {}, q = S.q.toLowerCase();
        var all = Object.keys(TR.st.P).map(function (k) { return TR.st.P[k]; }).filter(function (p) { return TR.plZones(p).length; });
        var changedN = all.filter(function (p) { return TPL[p.s]; }).length;
        var styles = all.filter(function (p) {
            if (S.filter === 'changed' && !TPL[p.s] && !TR.pzUnsaved(p.s)) return false;
            return !q || (p.n + ' ' + p.s + ' ' + (p.b || '')).toLowerCase().indexOf(q) >= 0;
        });
        if (!S.style || !TR.st.P[S.style]) S.style = (styles[0] || all[0] || {}).s;
        var p = TR.st.P[S.style];
        // the list keeps the catalog's own category order
        var cats = TR.st.D.cats.map(function (c) { return c.name; }), html = '';
        cats.forEach(function (cn) {
            var rows = styles.filter(function (x) { return TR.st.CAT[x.s] === cn; });
            if (!rows.length) return;
            html += '<div class="pz-cat">' + TR.esc(cn) + '</div>' + rows.map(function (x) {
                var t = TPL[x.s], un = TR.pzUnsaved(x.s);
                var ch = t ? TR.plZones(x).filter(function (z) { return t[z]; }).map(function (z) { return TR.plLabel(x, z); }) : [];
                var sub = un ? '<span class="pz-un">Unsaved changes</span>' : ch.length ? '<span class="pz-ch">Changed: ' + TR.esc(ch.join(', ')) + '</span>' : '';
                return '<button type="button" class="pz-row' + (x.s === S.style ? ' on' : '') + '" data-s="' + TR.esc(x.s) + '"><span class="nm">' + TR.esc(x.n) + '</span><span class="cd">' + TR.esc(x.s) + '</span>' + sub + '</button>';
            }).join('');
        });
        var list = '<aside class="pz-list"><div class="tools"><input type="search" id="pz-q" placeholder="Find a style or brand" value="' + TR.esc(S.q) + '" aria-label="Find a style">' +
            '<div class="chips"><button type="button" class="chip' + (S.filter === 'all' ? ' on' : '') + '" data-pf="all">All ' + all.length + '</button><button type="button" class="chip' + (S.filter === 'changed' ? ' on' : '') + '" data-pf="changed">Changed here ' + changedN + '</button></div></div>' +
            (html || '<p class="empty">No style matches.</p>') + '</aside>';
        var main = '', side = '';
        if (p) {
            var zones = TR.plZones(p);
            if (zones.indexOf(S.zone) < 0) S.zone = zones[0];
            var t = TPL[p.s] || {}, d = S.drafts[p.s] || {}, z = S.zone, back = TR.PZ[z].side === 'b';
            var cols = p.c.filter(function (c) { return !c[4] && (back ? c[6] : c[2]); });
            if (!S.color || !cols.some(function (c) { return c[0] === S.color; })) S.color = cols[0] && cols[0][0];
            main = '<section class="pz-main"><div class="pz-title"><h2>' + TR.esc(p.n) + '</h2><span class="sub">' + TR.esc(p.s) + (p.b ? ' · ' + TR.esc(p.b) : '') + ' · ' + TR.esc(TR.st.CAT[p.s]) + '</span></div>' +
                '<div class="pz-zones" role="group" aria-label="Print location">' + zones.map(function (k) {
                    var state = d[k] && !TR.sameBox(d[k], TR.liveBox(p, k)) ? ' <em>unsaved</em>' : t[k] ? ' <em>changed</em>' : '';
                    return '<button type="button" class="chip' + (k === z ? ' on' : '') + '" data-z="' + k + '">' + TR.esc(TR.plLabel(p, k)) + state + '</button>';
                }).join('') + '</div>' +
                '<div class="pz-photo"><div class="pz-stage" id="pz-stage"></div></div>' +
                '<p class="sub" style="margin:8px 0 0">' + (back ? 'Back photo.' : 'Front photo.') + ' Dashed grey boxes are this style\'s other ' + (back ? 'back' : 'front') + ' spots' + (t[z] ? '; the dashed orange one is where Dan had it' : '') + '.</p></section>';
            var others = TR.st.D ? Object.keys(TR.st.P).filter(function (s) { var o = TR.st.P[s]; return s !== p.s && TR.plZones(o).indexOf(z) >= 0; }) : [];
            side = '<aside class="pz-side">' +
                '<div class="card"><h3>' + TR.esc(TR.plLabel(p, z)) + '</h3><p class="sub" style="margin:0 0 10px">Prints up to ' + TR.plInches(p, z) + '. ' +
                    (t[z] ? 'Changed here' + (t.by ? ' by ' + TR.esc(t.by) : '') + (t.at ? ', ' + TR.ago(t.at) : '') + '.' : 'Dan\'s box, from his placement tool.') + '</p>' +
                    '<div class="pz-nums">' + [['Left', 0], ['Top', 1], ['Width', 2], ['Height', 3]].map(function (a) {
                        return '<label>' + a[0] + ' %<input type="number" step="0.1" min="0" max="100" data-n="' + a[1] + '"></label>';
                    }).join('') + '</div>' +
                    '<label class="f" style="margin-top:12px" for="pz-tilt">Tilt <span id="pz-tilt-v"></span></label><input type="range" id="pz-tilt" min="-45" max="45" step="1" style="width:100%">' +
                    '<div class="row2" style="margin-top:10px"><button class="btn" type="button" id="pz-center">Center on garment</button>' +
                    '<button class="btn quiet" type="button" id="pz-dan"' + (TR.sameBox(TR.pzBox(p, z), TR.danBox(p, z)) ? ' hidden' : '') + '>Back to Dan\'s box</button></div></div>' +
                '<div class="card"><label class="f" for="pz-col">Preview on</label><select id="pz-col" style="width:100%">' + cols.map(function (c) { return '<option' + (c[0] === S.color ? ' selected' : '') + '>' + TR.esc(c[0]) + '</option>'; }).join('') + '</select>' +
                    '<label class="f" style="margin-top:10px">Sample logo</label><div class="chips"><button type="button" class="chip' + (S.wide ? '' : ' on') + '" data-w="0">Round</button><button type="button" class="chip' + (S.wide ? ' on' : '') + '" data-w="1">Wide</button></div>' +
                    '<label class="f" style="margin-top:10px" for="pz-copy">Copy this spot from another style</label><div class="row2"><select id="pz-copy" style="flex:1;min-width:0"><option value="">Pick a style</option>' +
                        others.map(function (s) { var o = TR.st.P[s]; return '<option value="' + TR.esc(s) + '">' + TR.esc(s + ' · ' + o.n) + '</option>'; }).join('') + '</select><button class="btn" type="button" id="pz-copy-go">Copy</button></div></div>' +
                '<div class="card"><div class="row2"><button class="btn pri" type="button" id="pz-save">Save</button><button class="btn quiet" type="button" id="pz-undo">Undo</button></div><p class="sub" id="pz-msg" style="margin:8px 0 0"></p></div>' +
                '<ul class="pz-help"><li>Every box starts where Dan\'s placement tool put it. Change one only when a logo looks wrong on this garment.</li>' +
                    '<li>Drag the box to move it, the corner to size it. Arrow keys nudge, shift and arrows resize, [ and ] tilt.</li>' +
                    '<li>Left chest and Sleeve are the wearer\'s left, so they sit on the right of the photo.</li>' +
                    '<li>The logo shrinks to fit the box and sits at its top, centred.</li>' +
                    '<li>Saving changes every new mockup, proof and build for this style. A store that moved its own logo keeps it.</li></ul>' +
                '</aside>';
        }
        // Every click redraws the page, so keep the list and the window where
        // they were. Without this the list jumps back to the top each time.
        var old = el.querySelector('.pz-list'), keep = old ? old.scrollTop : 0, wy = window.scrollY;
        el.innerHTML = '<div class="pz-head"><h2>Logo placements</h2><span class="sub">' + changedN + ' of ' + all.length + ' styles changed from Dan\'s boxes</span></div><div class="pz">' + list + main + side + '</div>';
        var nl = el.querySelector('.pz-list'); if (nl) nl.scrollTop = keep;
        if (old) window.scrollTo(0, wy);
        TR.wirePlacements();
    },

    // The stage: the photo, the box being edited with a sample logo, the
    // other spots on the same side as grey outlines, and Dan's original as
    // an orange one when it has been moved.
    drawPz: function () {
        var S = TR.st.pl, p = TR.st.P[S.style], stage = TR.$('pz-stage'); if (!p || !stage) return;
        var z = S.zone, back = TR.PZ[z].side === 'b', box = TR.pzBox(p, z);
        var c = p.c.filter(function (x) { return x[0] === S.color; })[0] || p.c[0], src = back ? c[6] : c[2];
        var ghost = function (b, label, cls) {
            b = TR.box5(b);
            return '<div class="pz-ghost' + (cls ? ' ' + cls : '') + '" style="left:' + b[0] * 100 + '%;top:' + b[1] * 100 + '%;width:' + b[2] * 100 + '%;height:' + b[3] * 100 + '%' + (b[4] ? ';transform:rotate(' + b[4] + 'deg)' : '') + '"><span>' + TR.esc(label) + '</span></div>';
        };
        var g = TR.plZones(p).filter(function (k) { return k !== z && TR.PZ[k].side === TR.PZ[z].side; }).map(function (k) { return ghost(TR.pzBox(p, k), TR.plLabel(p, k), ''); }).join('');
        var dan = TR.danBox(p, z);
        if (dan && !TR.sameBox(dan, box)) g += ghost(dan, 'Dan', 'dan');
        stage.innerHTML = '<span class="mk"><img class="g" crossorigin="anonymous" alt="' + TR.esc(p.n + ' in ' + c[0] + (back ? ', back' : '')) + '" src="' + TR.esc(src) + '">' + g + TR.lbHtml(box, TR.sampleLogo(S.wide), 'pz-lb') + '</span>';
        TR.wireBoxEditor({ stage: stage, id: 'pz-lb', get: function () { return TR.pzBox(p, z); }, set: function (b) { TR.pzSet(b); }, moved: TR.pzReadout, redraw: function () { TR.drawPz(); TR.pzReadout(); }, tilt: TR.$('pz-tilt') });
        TR.pzReadout();
    },

    pzSet: function (b) {
        var S = TR.st.pl;
        (S.drafts[S.style] = S.drafts[S.style] || {})[S.zone] = TR.box5(b).map(function (v, i) { return i < 4 ? Math.round(v * 10000) / 10000 : v; });
    },

    // The numbers, the tilt and the Save button, without redrawing the photo,
    // so dragging stays smooth.
    pzReadout: function () {
        var S = TR.st.pl, p = TR.st.P[S.style]; if (!p) return;
        var b = TR.pzBox(p, S.zone);
        document.querySelectorAll('.pz-nums input').forEach(function (i) { if (document.activeElement !== i) i.value = (b[+i.dataset.n] * 100).toFixed(1); });
        var tl = TR.$('pz-tilt'); if (tl) tl.value = b[4] || 0;
        var tv = TR.$('pz-tilt-v'); if (tv) tv.textContent = (b[4] || 0) + '°';
        var dn = TR.$('pz-dan'); if (dn) dn.hidden = TR.sameBox(b, TR.danBox(p, S.zone));
        var n = TR.pzUnsaved(S.style), sv = TR.$('pz-save'), un = TR.$('pz-undo');
        if (sv) { sv.disabled = !n; sv.textContent = n ? 'Save ' + n + (n === 1 ? ' change' : ' changes') : 'Saved'; }
        if (un) un.disabled = !n;
    },

    wirePlacements: function () {
        var S = TR.st.pl, el = TR.$('detail'), p = TR.st.P[S.style];
        var qq = TR.$('pz-q');
        qq.oninput = function () { S.q = this.value; var pos = this.selectionStart; TR.renderPlacements(); var n = TR.$('pz-q'); n.focus(); n.setSelectionRange(pos, pos); };
        el.querySelectorAll('[data-pf]').forEach(function (b) { b.onclick = function () { S.filter = b.dataset.pf; TR.renderPlacements(); }; });
        // Drafts are kept per style while the page is open, so moving to
        // another style or zone loses nothing.
        el.querySelectorAll('.pz-row').forEach(function (b) { b.onclick = function () { S.style = b.dataset.s; S.zone = null; TR.renderPlacements(); }; });
        if (!p) return;
        el.querySelectorAll('[data-z]').forEach(function (b) { b.onclick = function () { S.zone = b.dataset.z; TR.renderPlacements(); }; });
        el.querySelectorAll('[data-w]').forEach(function (b) { b.onclick = function () { S.wide = b.dataset.w === '1'; TR.renderPlacements(); }; });
        TR.$('pz-col').onchange = function () { S.color = this.value; TR.drawPz(); };
        TR.$('pz-tilt').oninput = function () { var b = TR.pzBox(p, S.zone); b[4] = Number(this.value) || 0; TR.pzSet(b); TR.drawPz(); };
        el.querySelectorAll('.pz-nums input').forEach(function (i) {
            i.onchange = function () {
                var v = Number(this.value); if (!isFinite(v)) return;
                var b = TR.pzBox(p, S.zone), k = +this.dataset.n;
                b[k] = Math.max(k > 1 ? 0.02 : 0, Math.min(1, v / 100));
                b[0] = Math.min(b[0], 1 - b[2]); b[1] = Math.min(b[1], 1 - b[3]);
                TR.pzSet(b); TR.drawPz();
            };
        });
        TR.$('pz-dan').onclick = function () { TR.pzSet(TR.danBox(p, S.zone)); TR.renderPlacements(); };
        TR.$('pz-copy-go').onclick = function () {
            var from = TR.st.P[TR.$('pz-copy').value]; if (!from) return;
            TR.pzSet(TR.liveBox(from, S.zone)); TR.renderPlacements();
            TR.$('pz-msg').textContent = 'Copied from ' + from.s + '. Check it fits this garment, then Save.';
        };
        // The garment's edges at the box's height, the placement tool's own
        // rule: a pixel is garment when R+G+B is under 735.
        TR.$('pz-center').onclick = function () {
            var img = TR.$('pz-stage').querySelector('img.g'), msg = TR.$('pz-msg');
            try {
                var cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
                var cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
                var b = TR.pzBox(p, S.zone), y = Math.min(cv.height - 1, Math.round((b[1] + b[3] / 2) * cv.height));
                var row = cx.getImageData(0, y, cv.width, 1).data, l = -1, r = -1;
                for (var x = 0; x < cv.width; x++) { var k = x * 4; if (row[k] + row[k + 1] + row[k + 2] < 735) { if (l < 0) l = x; r = x; } }
                if (l < 0) { msg.textContent = 'Could not find the garment edge at that height.'; return; }
                b[0] = Math.max(0, Math.min(1 - b[2], (l + r) / 2 / cv.width - b[2] / 2));
                TR.pzSet(b); TR.drawPz(); msg.textContent = 'Centred on the garment at the box\'s height.';
            } catch (e) { msg.textContent = 'Could not read the photo to centre it.'; }
        };
        TR.$('pz-undo').onclick = function () { delete S.drafts[S.style]; TR.renderPlacements(); };
        TR.$('pz-save').onclick = function () {
            var btn = this, msg = TR.$('pz-msg'), d = S.drafts[p.s] || {}, boxes = {};
            // Send every zone that differs from Dan's, saved before or
            // changed now. A zone put back to Dan's box is simply left out.
            TR.plZones(p).forEach(function (z) {
                var b = d[z] || TR.liveBox(p, z);
                if (b && !TR.sameBox(b, TR.danBox(p, z))) { b = TR.box5(b); boxes[z] = b[4] ? b : b.slice(0, 4); }
            });
            btn.disabled = true; msg.textContent = 'Saving...';
            TR.api('/team-requests/placements/save', { body: { style: p.s, by: TR.myName(), boxes: boxes } }).then(function (j) {
                if (j.__status !== 200) { btn.disabled = false; msg.textContent = j.error || j.reason || ('Could not save, HTTP ' + j.__status); return; }
                TR.st.TPL = j.placements; delete S.drafts[p.s]; TR.renderPlacements();
                TR.$('pz-msg').textContent = Object.keys(boxes).length ? 'Saved. New mockups, proofs and builds for ' + p.s + ' use it.' : 'Saved. ' + p.s + ' is back on Dan\'s boxes.';
            });
        };
        TR.drawPz();
    },

    // ---------- release calendar ----------
    // A request lands on its release date if staff set one, otherwise on the
    // date the customer asked for, drawn dashed so the two are never confused.
    // Archived requests are left off: the calendar is what is coming up.
    showCalendar: function () {
        if (TR.st.dirty && !window.confirm('You have unsaved changes on this request. Leave them?')) return;
        TR.st.dirty = false; TR.st.rec = null; TR.st.view = 'cal';
        history.replaceState(null, '', location.pathname);
        if (!TR.st.month) { var n = new Date(); TR.st.month = new Date(n.getFullYear(), n.getMonth(), 1); }
        TR.renderList(); TR.renderCalendar();
    },

    dayOf: function (r) {
        var iso = r.r || (/^\d{4}-\d{2}-\d{2}$/.test(r.d || '') ? r.d : '');
        return iso ? { iso: iso, asked: !r.r } : null;
    },

    renderCalendar: function () {
        var m = TR.st.month, y = m.getFullYear(), mo = m.getMonth();
        var first = new Date(y, mo, 1), start = new Date(y, mo, 1 - first.getDay());
        var live = TR.st.list.filter(function (r) { return r.s !== 'archived'; });
        var byDay = {}, undated = [];
        live.forEach(function (r) {
            var d = TR.dayOf(r);
            if (d) (byDay[d.iso] = byDay[d.iso] || []).push({ r: r, asked: d.asked }); else undated.push(r);
            // The close date is its own entry: a store is on the calendar
            // the day it opens and again the day orders stop.
            if (r.cl) (byDay[r.cl] = byDay[r.cl] || []).push({ r: r, close: true });
        });
        var iso = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
        var today = iso(new Date());
        var cells = '';
        for (var k = 0; k < 42; k++) {
            var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + k), key = iso(d);
            if (k === 35 && d.getMonth() !== mo) break;
            cells += '<div class="day' + (d.getMonth() !== mo ? ' out' : '') + (key === today ? ' today' : '') + '"><span class="dn">' + d.getDate() + '</span>' +
                (byDay[key] || []).map(function (x) {
                    if (x.close) return '<button type="button" class="ev close" data-id="' + x.r.id + '" title="Orders close for ' + TR.esc(x.r.t) + '">Orders close · ' + TR.esc(x.r.t || '(no name)') + '</button>';
                    return '<button type="button" class="ev ' + x.r.s + (x.asked ? ' asked' : '') + '" data-id="' + x.r.id + '" title="' + TR.esc(x.r.t) + ', ' + TR.STATUS[x.r.s] + (x.asked ? ', the customer\'s requested date, no release date set yet' : '') + '">' + TR.esc(x.r.t || '(no name)') + '</button>';
                }).join('') + '</div>';
        }
        TR.$('detail').innerHTML =
            '<div class="calhead"><button class="btn" type="button" id="cal-prev" aria-label="Previous month">‹</button>' +
            '<h2>' + m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) + '</h2>' +
            '<button class="btn" type="button" id="cal-next" aria-label="Next month">›</button><button class="btn" type="button" id="cal-today">Today</button>' +
            '<span class="sp"></span><span class="sub"><span class="key solid"></span> release date &nbsp; <span class="key dash"></span> customer\'s requested date &nbsp; <span class="key closek"></span> orders close</span></div>' +
            '<div class="cal"><div class="dow">Sun</div><div class="dow">Mon</div><div class="dow">Tue</div><div class="dow">Wed</div><div class="dow">Thu</div><div class="dow">Fri</div><div class="dow">Sat</div>' + cells + '</div>' +
            (undated.length ? '<h3 style="margin:20px 0 8px;font-size:15px">No date yet (' + undated.length + ')</h3><div class="chips">' + undated.map(function (r) {
                return '<button type="button" class="ev ' + r.s + '" data-id="' + r.id + '">' + TR.esc(r.t || '(no name)') + '</button>';
            }).join('') + '</div>' : '');
        TR.$('cal-prev').onclick = function () { TR.st.month = new Date(y, mo - 1, 1); TR.renderCalendar(); };
        TR.$('cal-next').onclick = function () { TR.st.month = new Date(y, mo + 1, 1); TR.renderCalendar(); };
        TR.$('cal-today').onclick = function () { var n = new Date(); TR.st.month = new Date(n.getFullYear(), n.getMonth(), 1); TR.renderCalendar(); };
        TR.$('detail').querySelectorAll('.ev').forEach(function (b) { b.onclick = function () { TR.open(b.dataset.id); }; });
    },

    // ---------- proof PDF ----------
    // What the customer approves: every product in every colour, drawn with
    // the same mockup code the build uses, so the proof and the store match.
    // jsPDF is loaded only when someone asks for a PDF.
    JSPDF: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',

    loadJsPdf: function () {
        if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
        return new Promise(function (res, rej) {
            var sc = document.createElement('script'); sc.src = TR.JSPDF; sc.async = true;
            sc.onload = function () { res(window.jspdf.jsPDF); }; sc.onerror = function () { rej(new Error('Could not load the PDF library')); };
            document.head.appendChild(sc);
        });
    },

    // Drawn onto white, so a transparent logo cannot come out black in a JPEG.
    imgData: function (src, max) {
        return TR.loadImg(src).then(function (im) {
            var sc = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
            var cv = document.createElement('canvas'); cv.width = Math.round(im.naturalWidth * sc); cv.height = Math.round(im.naturalHeight * sc);
            var x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, cv.width, cv.height); x.drawImage(im, 0, 0, cv.width, cv.height);
            return { url: cv.toDataURL('image/jpeg', 0.9), w: cv.width, h: cv.height };
        });
    },

    proofPdf: function (btn, after) {
        var r = TR.st.rec, w = r.work, q = r.req || {};
        if (TR.st.dirty) { TR.flash('Save your changes first, so the proof shows them.', 'warn'); return; }
        var items = w.items.filter(function (it) { return TR.st.P[it.style] && it.colors.some(function (n) { return TR.hasColor(TR.st.P[it.style], n); }); });
        if (!items.length) { TR.flash('There is nothing to put in a proof yet: add products with colours first.', 'warn'); return; }
        var label = btn.textContent; btn.disabled = true; btn.textContent = 'Making PDF...';
        var done = function () { btn.disabled = false; btn.textContent = label; };
        var jobs = [];
        items.forEach(function (it) {
            var p = TR.st.P[it.style];
            it.colors.forEach(function (n) {
                if (!TR.hasColor(p, n)) return;
                jobs.push({ it: it, color: n });
                if (TR.hasBack(it, p, n)) jobs.push({ it: it, color: n, back: true });
            });
        });
        var shots = {}, chain = Promise.resolve();
        jobs.forEach(function (j) {
            chain = chain.then(function () { return TR.mockupCanvas(j.it, j.color, 900, j.back); })
                .then(function (cv) { shots[j.it.style + '|' + j.color + (j.back ? '|b' : '')] = cv.toDataURL('image/jpeg', 0.86); });
        });
        var logo = null;
        var slot = (items[0].logo || 'main');
        chain = chain.then(function () {
            return TR.isImageLogo(slot) ? TR.logoSlotSrc(slot).then(function (src) { return src ? TR.imgData(src, 600) : null; }).catch(function () { return null; }) : null;
        }).then(function (l) { logo = l; });
        Promise.all([TR.loadJsPdf(), chain]).then(function (got) {
            var jsPDF = got[0];
            var doc = new jsPDF({ unit: 'pt', format: 'letter' });
            var W = 612, H = 792, M = 48, team = String(w.team || 'Team');
            var ink = [13, 20, 32], dim = [90, 102, 121], navy = [19, 40, 79];
            var text = function (t, x, y, o) { doc.text(String(t), x, y, o || {}); };
            var release = w.release || q.date || '';

            // cover
            doc.setFillColor(navy[0], navy[1], navy[2]); doc.rect(0, 0, W, 140, 'F');
            doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); text('THE RUN HOUSE  /  TEAM STORE PROOF', M, 46);
            var title = team + ' Team Store', tmax = W - 2 * M - (logo ? 130 : 0), fs = 28;
            doc.setFontSize(fs);
            while (fs > 16 && doc.getTextWidth(title) > tmax) { fs -= 1; doc.setFontSize(fs); }
            var tl = doc.splitTextToSize(title, tmax).slice(0, 2);
            tl.forEach(function (l, k) { text(l, M, (tl.length > 1 ? 84 : 96) + k * (fs + 4)); });
            if (logo) {
                var lw = 110, lh = 110 * logo.h / logo.w; if (lh > 110) { lh = 110; lw = 110 * logo.w / logo.h; }
                doc.setFillColor(255, 255, 255); doc.rect(W - M - 120, 15, 120, 120, 'F');
                doc.addImage(logo.url, 'JPEG', W - M - 60 - lw / 2, 75 - lh / 2, lw, lh);
            }
            doc.setTextColor(ink[0], ink[1], ink[2]); doc.setFont('helvetica', 'normal'); doc.setFontSize(11);
            var y = 176;
            var row = function (k, v) { doc.setTextColor(dim[0], dim[1], dim[2]); text(k, M, y); doc.setTextColor(ink[0], ink[1], ink[2]); text(v, M + 110, y); y += 18; };
            var pc = TR.contactOf(TR.st.rec);
            row('Prepared for', (pc.name || '') + (pc.email ? '  (' + pc.email + ')' : ''));
            row('Store opens', release ? TR.fmtDate(release) : 'To be confirmed');
            row('Products', items.length + (items.length === 1 ? ' product' : ' products') + ', ' + jobs.length + (jobs.length === 1 ? ' colour' : ' colours'));
            row('Date of proof', new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }));
            y += 10;
            doc.splitTextToSize('Here is your store as we will build it. Please check every product, colour, size range and logo position, then reply to approve it or tell us what to change. Nothing goes live until you approve.', W - 2 * M).forEach(function (l) { text(l, M, y); y += 15; });
            y += 14;
            // summary table
            doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(dim[0], dim[1], dim[2]);
            text('PRODUCT', M, y); text('COLOURS', M + 250, y); text('PRICE', W - M, y, { align: 'right' }); y += 8;
            doc.setDrawColor(219, 227, 239); doc.line(M, y, W - M, y); y += 16;
            doc.setFont('helvetica', 'normal'); doc.setTextColor(ink[0], ink[1], ink[2]);
            items.forEach(function (it) {
                var p = TR.st.P[it.style];
                var nameL = doc.splitTextToSize(p.n + ' (' + p.s + ')', 235), colL = doc.splitTextToSize(it.colors.join(', '), 190);
                var hh = Math.max(nameL.length, colL.length) * 13;
                if (y + hh > H - 70) { doc.addPage(); y = M + 10; }
                nameL.forEach(function (l, k) { text(l, M, y + k * 13); });
                colL.forEach(function (l, k) { text(l, M + 250, y + k * 13); });
                text(it.price ? '$' + TR.U.sellPrice(it).toFixed(2) : '', W - M, y, { align: 'right' });
                y += hh + 8;
            });

            // Products flow down the page, three mockups across. A product
            // starts a new page only when its heading and first row of
            // mockups would not fit, so a short store is a short PDF.
            doc.addPage(); y = M + 6;
            var GAP = 14, size = (W - 2 * M - 2 * GAP) / 3, ROW = size + 26, BOTTOM = H - 56;
            items.forEach(function (it) {
                var p = TR.st.P[it.style], cols = it.colors.filter(function (n) { return TR.hasColor(p, n); });
                var head = function (cont) {
                    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(ink[0], ink[1], ink[2]);
                    text(doc.splitTextToSize(p.n + (cont ? ' (continued)' : ''), W - 2 * M)[0], M, y); y += 17;
                    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(dim[0], dim[1], dim[2]);
                    var bits = [p.s];
                    if (it.price) bits.push('$' + TR.U.sellPrice(it).toFixed(2));
                    if ((it.sizes || []).length) bits.push('Sizes ' + it.sizes.join(', '));
                    bits.push('Logo: ' + (it.placement || 'as shown') + TR.U.extrasOf(it).map(function (e) { return ', plus ' + e.at.toLowerCase(); }).join(''));
                    if (it.names && it.names.on) bits.push('Optional name on the ' + String(it.names.where).toLowerCase() + (/^back/i.test(it.names.where) ? ' in Winner Bold, all caps' : '') + ', ' + ({ '#ffffff': 'white', '#111111': 'black' }[it.names.color || '#ffffff'] || it.names.color) + ', +$' + Number(it.names.price || 0).toFixed(2));
                    doc.splitTextToSize(bits.join('   /   '), W - 2 * M).forEach(function (l) { text(l, M, y); y += 13; });
                    y += 6;
                };
                if (y + 40 + ROW > BOTTOM) { doc.addPage(); y = M + 6; }
                head(false);
                // A colour's back view follows its front, labelled as such.
                var tiles = [];
                cols.forEach(function (n) {
                    tiles.push({ key: it.style + '|' + n, label: n });
                    if (shots[it.style + '|' + n + '|b']) tiles.push({ key: it.style + '|' + n + '|b', label: n + ', back' });
                });
                tiles.forEach(function (t, k) {
                    if (k % 3 === 0 && k > 0) y += ROW;
                    if (k % 3 === 0 && y + ROW > BOTTOM) { doc.addPage(); y = M + 6; head(true); }
                    var x = M + (k % 3) * (size + GAP);
                    doc.setDrawColor(219, 227, 239); doc.rect(x, y, size, size);
                    doc.addImage(shots[t.key], 'JPEG', x + 1, y + 1, size - 2, size - 2);
                    doc.setFontSize(9.5); doc.setTextColor(ink[0], ink[1], ink[2]); text(doc.splitTextToSize(t.label, size)[0], x, y + size + 13);
                });
                y += ROW + 16;
            });

            // footer on every page
            var pages = doc.getNumberOfPages();
            for (var pg = 1; pg <= pages; pg++) {
                doc.setPage(pg); doc.setFontSize(8.5); doc.setTextColor(dim[0], dim[1], dim[2]);
                text('Mockups show logo size and position on catalog photos. Garment colours can look different on screen.', M, H - 28);
                text('The Run House  /  teamstores@therunhouse.com  /  Page ' + pg + ' of ' + pages, W - M, H - 16, { align: 'right' });
            }
            doc.save(team.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() + '-store-proof.pdf');
            done();
            if (after) after();
        }).catch(function (e) { done(); TR.flash('Could not make the PDF: ' + e.message, 'bad'); });
    },

};

document.addEventListener('DOMContentLoaded', TR.init);
