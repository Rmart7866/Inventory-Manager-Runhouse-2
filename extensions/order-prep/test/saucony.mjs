// Saucony order prep: our line to Envoy's cart, the UPC match, the account,
// and the no-submit guard. Every SKU shape here is a real one off the store,
// measured 2026-11-29 over 11,084 Saucony variants.
import fs from 'node:fs';
import vm from 'node:vm';

let failures = 0;
const check = (name, ok) => { console.log((ok ? '  ok    ' : '  FAIL  ') + name); if (!ok) failures++; };
const ctx = { window: {}, globalThis: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../common.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.RHPrep;
const L = (sku, upc, qty = 1, title = 'x') => ({ sku, upc, qty, title });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const code = (sku, upc = '195021981190') => { const r = P.sauconyLine(L(sku, upc)); return r && r.code; };

check('a five digit style: S10939-125-10.0 is product S10939-125', code('S10939-125-10.0') === 'S10939-125');
check('a six digit style: S101566-1002-7.0 is product S101566-1002', code('S101566-1002-7.0') === 'S101566-1002');
check('a two digit colour: S20810-25-10.5 is product S20810-25', code('S20810-25-10.5') === 'S20810-25');
check('a kids size: S100981-1019-M3.5-W5.0 is product S100981-1019', code('S100981-1019-M3.5-W5.0') === 'S100981-1019');
check('a SKU with no size still names its product: S20720-15', code('S20720-15') === 'S20720-15');
check('lower case reads the same', code('s101329-1015-7.0') === 'S101329-1015');
check('apparel (SAW800486-WH-S) is not read: not the footwear At Once catalog', code('SAW800486-WH-S') === null);
check('a bare UPC as the SKU, or junk, is not read', ['195017692741', 'S1093-125-10', 'SAUCONY', '', null].every((s) => code(s) === null));
check('no barcode means no line, never a guess', P.sauconyLine(L('S10939-125-10.0', '')) === null && P.sauconyLine(L('S10939-125-10.0', 'abc')) === null);

const g = P.sauconyGroups([L('S101329-1015-7.0', '195021981190', 1, 'Azura'), L('S101329-1015-8.0', '195021981213', 2, 'Azura'), L('S10939-125-10.0', '195017692741'), L('S101329-1015-7.0', '195021981190', 1, 'Azura')]);
check('grouped by product, one stock call covers every size of it', g.length === 2 && g[0].code === 'S101329-1015' && g[1].code === 'S10939-125');
check('the same UPC twice adds up rather than sending two cart lines', same(g[0].pairs.map((p) => [p.upc, p.qty]), [['195021981190', 2], ['195021981213', 2]]));
let threw = false; try { P.sauconyGroups([L('S10939-125-10.0', '195017692741'), L('nonsense', '1')]); } catch (e) { threw = /cannot read/.test(e.message); }
check('a line that cannot be read stops the draft, never guessed', threw);

// The UPC match: about 430 store barcodes lost their leading zeros.
const theirs = ['044209123456', '195021981190', '195021981206'];
check('an exact UPC matches itself', P.sauconyUpcMatch('195021981190', theirs) === '195021981190');
check('a barcode that lost its leading zero matches its own UPC', P.sauconyUpcMatch('44209123456', theirs) === '044209123456');
check('but never a different UPC that merely ends the same way', P.sauconyUpcMatch('1981190', theirs) === null && P.sauconyUpcMatch('21981190', theirs) === null);
check('a barcode not on this shoe matches nothing', P.sauconyUpcMatch('195000000000', theirs) === null && P.sauconyUpcMatch('195021981190', []) === null);
check('two candidates is no match, not the first one', P.sauconyUpcMatch('123', ['000000000123', '0000000000123']) === null);

// The guard, shared with the other suppliers.
check('the guard refuses Submit, Review and submit, Delete and "Yes, clear my cart"', ['Submit', 'Submit Order', 'Delete', 'Yes, clear my cart', 'Place order'].every((t) => P.FORBIDDEN.test(t)));
check('and allows what Envoy needs: Checkout, Create Order, Add Drop Ship Address, Save, Next, No', ['Checkout', 'Create Order', 'Add Drop Ship Address', 'Save', 'Next', 'No', 'the cart button'].every((t) => !P.FORBIDDEN.test(t)));

// saucony.js itself.
const src = fs.readFileSync(new URL('../saucony.js', import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '');
check('saucony.js clicks nothing itself: every click goes through safeClick', !/\.click\(\)/.test(src) && !/new MouseEvent\('click'/.test(src) && !/new PointerEvent/.test(src));
check('it never presses Review or Submit by name', !/['"]Review['"]/.test(src) && !/['"]Submit/.test(src));
check('it works only on the drop ship account 193344, the one with 90 of 91 drop ships', /const ACCOUNT = '193344'/.test(src) && /await account\(\)\) !== ACCOUNT/.test(src));
check('it refuses a cart that is not empty', /already holds/.test(src) && /\(c\.products \|\| \[\]\)\.length/.test(src));
check('it refuses an international order or one with no address, before touching the cart', /job\.international \|\| !job\.address/.test(src) && src.indexOf('job.international || !job.address') < src.indexOf('await cart()'));
check('its writes are the cart save and the ATS and order reads, nothing else by API', (src.match(/call\('(POST|PUT|PATCH|DELETE)'/g) || []).sort().join() === "call('POST',call('PUT'" && /\/api\/b2b\/ats\/search/.test(src));
check('the cart is emptied only after the draft is checked to hold every pair', src.indexOf('sameItems(o, job.products)') > 0 && src.indexOf('sameItems(o, job.products)') < src.indexOf('products: [] }'));
check('the drop ship address is read back from Envoy, not trusted from the page', /isDropShip/.test(src) && /await order\(job\.orderId\)/.test(src));
check('Envoy\'s pop-ups are fixed, so nothing in saucony.js uses the offsetParent visible() (the first live run timed out on it)', !/\bvisible\(/.test(src) && !/filter\(visible\)/.test(src) && /const shown = /.test(src) && !/offsetParent/.test(src));
check('the address is stored by the header\'s Save and Continue, then read back (the form\'s Save alone keeps nothing)', /control\(document, \/\^Save and Continue\$\/\)/.test(src) && src.indexOf("'Save and Continue')") < src.indexOf('await order(job.orderId)') && !/\^Next\$/.test(src));
check('controls are found as button, link OR submit input, greyed by a "disabled" class too (Create Order and Save are links)', /querySelectorAll\('button, a, \[role="button"\], input\[type="submit"\], input\[type="button"\]'\)/.test(src) && /classList\.contains\('disabled'\)/.test(src) && !/querySelectorAll\('button'\)/.test(src) && !/\.modal button/.test(src) && /control\(modal, \/\^create order\$\/i\)/.test(src) && /control\(modal, \/\^Save\$\/\)/.test(src));
check('the zip is typed one digit at a time (all at once, Envoy never searches)', /for \(const ch of zip\) \{ document\.execCommand\('insertText', false, ch\)/.test(src) && !/execCommand\('insertText', false, zip\)/.test(src));
check('the drop ship name is cut to Envoy\'s 35 characters', /NAME_MAX = 35/.test(src));
check('a zip Envoy places in another state stops the draft', /Envoy puts zip/.test(src));

// The manifest, background, staff.js and late.js agree that Saucony exists.
const man = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
check('the manifest runs common.js then saucony.js on saucony.orderwwwbrands.com', man.content_scripts.some((c) => c.matches.includes('https://saucony.orderwwwbrands.com/*') && same(c.js, ['common.js', 'saucony.js'])) && man.host_permissions.includes('https://saucony.orderwwwbrands.com/*'));
const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
check('the background opens Envoy ON account 193344', /saucony: \{ url: 'https:\/\/saucony\.orderwwwbrands\.com\/envoy\/catalogs\?a=E&ac=193344'/.test(bg));
const staff = fs.readFileSync(new URL('../staff.js', import.meta.url), 'utf8');
const late = fs.readFileSync(new URL('../../../late.js', import.meta.url), 'utf8');
const re = /\/\^S\\d\{5,6\}-\\d\{2,4\}\(-\|\$\)\/i/;
check('staff.js and late.js accept the same Saucony SKU shape, and both need a UPC', re.test(staff) && re.test(late) && /'saucony'/.test(staff) && /key: 'saucony'/.test(late));
const shape = vm.runInNewContext(re.exec(late)[0]);
check('and that shape agrees with sauconyLine on every case above', ['S10939-125-10.0', 'S101566-1002-7.0', 'S20810-25-10.5', 'S100981-1019-M3.5-W5.0', 'S20720-15'].every((s) => shape.test(s) && P.sauconyLine(L(s, '195021981190'))) && ['SAW800486-WH-S', '195017692741', 'S1093-125-10'].every((s) => !shape.test(s) && !P.sauconyLine(L(s, '195021981190'))));

console.log(failures ? `\n${failures} FAILED\n` : '\nall passed\n');
process.exit(failures ? 1 : 0);
