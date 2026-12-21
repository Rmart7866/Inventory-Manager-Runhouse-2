// late-orders.js, The Run House. Dropship orders still waiting on the
// supplier: every line open at NEEDHAM, oldest first, for late-orders.html.
//
// READ ONLY against Shopify. The only thing it stores is the staff's own
// chase notes ("HOKA says backorder, ships 11/20"), under latechase:<order>,
// so the next person can see the rep was already asked.
//
// "Late" is one number for every brand, owner decision 2026-11-09: a late
// order is late whoever makes the shoe. The page holds the number (5 days by
// default, changeable there); this file just reports days waiting.
//
// Measured 2026-11-09: 278 candidate orders, 49 open Needham lines, 3.5 s,
// six pages of a query filtered to unshipped and partial orders, so it is
// read live rather than cached.
//
// House style: no em dashes. Use commas, periods, or the word "to".

import { createShopifyClient } from './shopify.js';
import { dropshipWatch, dropshipName, countsAsDropship } from './dropship.js';

const CHASE = 'latechase:';
const CHASE_TTL = 180 * 86400;
const LOOKBACK_DAYS = 90;

async function readJson(request) { try { return await request.json(); } catch (e) { return {}; } }

// One order's open Needham lines, as rows. Pure, so the test drives it.
export function openNeedhamLines(order, needhamId) {
  const lines = [];
  for (const fo of order.fulfillmentOrders || []) {
    if (!['OPEN', 'IN_PROGRESS'].includes(fo.status)) continue;
    if (!fo.assignedLocation || !fo.assignedLocation.location || !countsAsDropship(fo.assignedLocation.location.id, order.createdAt, needhamId)) continue;
    for (const l of fo.lineItems || []) {
      if (l.remainingQuantity > 0) lines.push({ vendor: l.lineItem.vendor || '', title: l.lineItem.title || '', variant: l.lineItem.variantTitle || '', qty: l.remainingQuantity,
        variantId: (l.lineItem.variant && l.lineItem.variant.id) || null });
    }
  }
  return lines;
}

// SUPPLIER STOCK ON A WAITING LINE, so staff place the order before the last
// pairs go (owner, 2026-12-21). The dropship location's count IS the supplier's
// stock as of the last nightly write, and COMMITTED there is every open order
// already promised against it, this one included. So:
//   out   the supplier shows none, or more orders wait on it than it has
//   low   the supplier has LOW_STOCK or fewer left
// A line with no reading (an untracked or deleted variant) gets no flag: a
// missing number is not the same as zero. Pure, so the test drives it.
export const LOW_STOCK = 5;
export function stockFlag(level) {
  if (!level || !Number.isFinite(level.onHand)) return null;
  const committed = Number.isFinite(level.committed) ? level.committed : 0;
  if (level.onHand <= 0 || committed > level.onHand) return 'out';
  if (level.onHand <= LOW_STOCK) return 'low';
  return null;
}
// The worst flag across a row's lines: out beats low beats nothing.
export function worstFlag(items) {
  const f = (items || []).map((i) => i.flag);
  return f.includes('out') ? 'out' : f.includes('low') ? 'low' : null;
}

// One read per 100 variants: on hand and committed at the dropship location.
const STOCK_Q = `query($ids:[ID!]!, $loc:ID!){ nodes(ids:$ids){ ... on ProductVariant { id
  inventoryItem{ tracked inventoryLevel(locationId:$loc){ quantities(names:["on_hand","committed"]){ name quantity } } } } } }`;
async function supplierStock(client, variantIds, locationId) {
  const out = new Map();
  const ids = [...new Set(variantIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await client.graphql(STOCK_Q, { ids: ids.slice(i, i + 100), loc: locationId });
    for (const n of (r.data && r.data.nodes) || []) {
      const lv = n && n.inventoryItem && n.inventoryItem.tracked && n.inventoryItem.inventoryLevel;
      if (!lv) continue;
      const q = Object.fromEntries(lv.quantities.map((x) => [x.name, x.quantity]));
      out.set(n.id, { onHand: q.on_hand, committed: q.committed });
    }
  }
  return out;
}

const Q = `query($c:String, $q:String){ orders(first: 50, after:$c, sortKey: CREATED_AT, reverse: true, query:$q){ pageInfo{ hasNextPage endCursor }
  nodes{ id name createdAt test
    shippingAddress{ lastName countryCodeV2 } billingAddress{ lastName }
    fulfillmentOrders(first: 10){ nodes{ status assignedLocation{ location{ id } }
      lineItems(first: 30){ nodes{ remainingQuantity lineItem{ vendor title variantTitle variant{ id } } } } } }
    events(first: 20, sortKey: CREATED_AT, reverse: true){ nodes{ __typename createdAt ... on CommentEvent { rawMessage } } } } } }`;

// ALREADY ORDERED WITH THE SUPPLIER. Staff mark it by posting the PO as a
// timeline COMMENT on the order (owner, 2026-11-09), e.g. "93307_Smith".
// Read off the live store: 5 of 16 recent dropship orders carried exactly
// that, and the order NOTE field is not used for it (1 note in 54). The
// comment's author needs read_users, which this app does not have and does
// not need. The newest 20 events are read, newest first. Pure.
export function orderedMarker(name, events) {
  const num = String(name || '').replace(/^#/, '');
  if (!num) return null;
  const re = new RegExp('(^|[^0-9])' + num + '_', 'i');
  for (const e of events || []) {
    if (e.__typename !== 'CommentEvent') continue;
    const text = String(e.rawMessage || '');
    if (re.test(text)) return { at: e.createdAt, text: text.trim().slice(0, 80) };
  }
  return null;
}

// GET /orders/late  (staff, write secret)
export async function handleLateOrders(request, env) {
  const client = createShopifyClient(env);
  // Every location still holding open dropship orders (the dropship location
  // plus, during a changeover, the old one). See dropship.js.
  const needham = dropshipWatch(env);
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86400e3).toISOString().slice(0, 10);
  const q = 'created_at:>=' + since + ' -status:cancelled (fulfillment_status:unshipped OR fulfillment_status:partial)';
  const rows = [];
  let cursor = null, pages = 0;
  do {
    const r = await client.graphql(Q, { c: cursor, q });
    for (const o of r.data.orders.nodes) {
      if (o.test) continue;
      const items = openNeedhamLines({ fulfillmentOrders: o.fulfillmentOrders.nodes.map((f) => ({ ...f, lineItems: f.lineItems.nodes })) }, needham);
      if (!items.length) continue;
      const last = (o.shippingAddress && o.shippingAddress.lastName) || (o.billingAddress && o.billingAddress.lastName) || '';
      const num = o.name.replace(/^#/, '');
      rows.push({
        id: o.id.split('/').pop(), name: o.name, at: o.createdAt,
        days: Math.floor((Date.now() - Date.parse(o.createdAt)) / 86400e3),
        po: num + (last ? '_' + last.replace(/\s+/g, '') : ''),
        country: (o.shippingAddress && o.shippingAddress.countryCodeV2) || '',
        brands: [...new Set(items.map((i) => i.vendor).filter(Boolean))], items,
        ordered: orderedMarker(o.name, o.events && o.events.nodes),
      });
    }
    cursor = r.data.orders.pageInfo.hasNextPage ? r.data.orders.pageInfo.endCursor : null;
  } while (cursor && ++pages < 20);

  // What the shipping email reader knows about each order, newest first.
  const mail = new Map();
  let c2;
  do {
    const p = await env.CATALOG.list({ prefix: 'trk:', cursor: c2 });
    for (const k of p.keys) {
      const m = k.metadata || {};
      if (m.o && !mail.has(m.o)) mail.set(m.o, { st: m.st, r: m.r || '', t: m.t || '', at: m.at });
    }
    c2 = p.list_complete ? null : p.cursor;
  } while (c2);
  // Chase notes.
  const chase = new Map();
  let c3;
  do {
    const p = await env.CATALOG.list({ prefix: CHASE, cursor: c3 });
    for (const k of p.keys) chase.set(k.name.slice(CHASE.length), k.metadata || {});
    c3 = p.list_complete ? null : p.cursor;
  } while (c3);

  // Supplier stock on every waiting line. A failed read costs the flags, never
  // the page: the list of late orders matters more than the warning on it.
  let stock = new Map();
  try {
    stock = await supplierStock(client, rows.flatMap((r) => r.items.map((i) => i.variantId)), needham.current);
  } catch (e) { stock = new Map(); }

  for (const row of rows) {
    row.mail = mail.get(row.name) || null;
    row.chase = chase.get(row.id) || null;
    for (const i of row.items) {
      const lv = i.variantId ? stock.get(i.variantId) : null;
      i.stock = lv || null;
      i.flag = stockFlag(lv);
      delete i.variantId;
    }
    row.stockFlag = worstFlag(row.items);
  }
  rows.sort((a, b) => b.days - a.days || String(a.at).localeCompare(String(b.at)));
  return { body: { at: new Date().toISOString(), rows } };
}

// ORDER PREP, for the "Prep in HOKA" button (extensions/order-prep). Everything
// a supplier cart needs for ONE order: its open Needham lines with UPC and
// quantity, the PO, and the ship-to address. An order shipping abroad comes to
// the store first (owner, 2026-11-09), so its address is withheld and the
// supplier ships to the account's own ship-to. Pure, so the test drives it.
export function shapePrep(order, needhamId) {
  const lines = [];
  for (const fo of order.fulfillmentOrders || []) {
    if (!['OPEN', 'IN_PROGRESS'].includes(fo.status)) continue;
    if (!fo.assignedLocation || !fo.assignedLocation.location || !countsAsDropship(fo.assignedLocation.location.id, order.createdAt, needhamId)) continue;
    for (const l of fo.lineItems || []) {
      if (!(l.remainingQuantity > 0)) continue;
      const li = l.lineItem || {};
      lines.push({ vendor: li.vendor || '', title: li.title || '', variant: li.variantTitle || '', sku: li.sku || (li.variant && li.variant.sku) || '', upc: String((li.variant && li.variant.barcode) || '').replace(/\D/g, ''), qty: l.remainingQuantity });
    }
  }
  const a = order.shippingAddress || null;
  const country = (a && a.countryCodeV2) || '';
  const last = (a && a.lastName) || (order.billingAddress && order.billingAddress.lastName) || '';
  const num = String(order.name || '').replace(/^#/, '');
  return {
    id: String(order.id || '').split('/').pop(), name: order.name, po: num + (last ? '_' + last.replace(/\s+/g, '') : ''),
    international: !!country && country !== 'US',
    address: a && (!country || country === 'US') ? {
      firstName: a.firstName || '', lastName: a.lastName || '', phone: a.phone || order.phone || '',
      street1: a.address1 || '', street2: a.address2 || '', city: a.city || '', state: a.provinceCode || '', zip: a.zip || '', country: country || 'US',
    } : null,
    lines,
  };
}

const PREP_Q = `query($id: ID!){ order(id: $id){ id name createdAt phone
  shippingAddress{ firstName lastName address1 address2 city provinceCode zip countryCodeV2 phone } billingAddress{ lastName }
  fulfillmentOrders(first: 10){ nodes{ status assignedLocation{ location{ id } }
    lineItems(first: 30){ nodes{ remainingQuantity lineItem{ vendor title variantTitle sku variant{ sku barcode } } } } } } } }`;

// GET /orders/prep?id=<order id>  (staff, write secret): one order, shaped for a cart.
export async function handleOrderPrep(request, env) {
  const id = String(new URL(request.url).searchParams.get('id') || '').replace(/\D/g, '');
  if (!id) return { status: 400, body: { error: 'An order id is needed' } };
  const client = createShopifyClient(env);
  const r = await client.graphql(PREP_Q, { id: 'gid://shopify/Order/' + id });
  const o = r.data && r.data.order;
  if (!o) return { status: 404, body: { error: 'No such order' } };
  const prep = shapePrep({ ...o, fulfillmentOrders: o.fulfillmentOrders.nodes.map((f) => ({ ...f, lineItems: f.lineItems.nodes })) }, dropshipWatch(env));
  if (!prep.lines.length) return { status: 409, body: { error: 'Nothing open at ' + dropshipName(env) + ' on ' + o.name } };
  return { body: prep };
}

// GET /orders/late/chase?id=<order id>  (staff): every note on one order.
export async function handleLateChaseGet(request, env) {
  const id = String(new URL(request.url).searchParams.get('id') || '').replace(/\D/g, '');
  const rec = id ? await env.CATALOG.get(CHASE + id, 'json') : null;
  return { body: { notes: (rec && rec.notes) || [] } };
}

// POST /orders/late/chase { id, note, by }  (staff, write secret): add a note.
export async function handleLateChase(request, env) {
  const b = await readJson(request);
  const id = String(b.id || '').replace(/\D/g, '');
  const note = String(b.note || '').trim().slice(0, 300);
  if (!id || !note) return { status: 400, body: { error: 'An order and a note are needed' } };
  const rec = (await env.CATALOG.get(CHASE + id, 'json')) || { notes: [] };
  const entry = { at: new Date().toISOString(), by: String(b.by || '').trim().slice(0, 40), note };
  rec.notes = [entry, ...rec.notes].slice(0, 20);
  await env.CATALOG.put(CHASE + id, JSON.stringify(rec), { expirationTtl: CHASE_TTL, metadata: { at: entry.at, by: entry.by, note: note.slice(0, 200), n: rec.notes.length } });
  return { body: { ok: true, notes: rec.notes } };
}
