// Altra order prep: our SKU is Altra's own stock key, the account, and the
// never-place guard. Every SKU here is a real one, off Altra's own file and
// two submitted drop ships, 2026-12-10.
import fs from 'node:fs';
import vm from 'node:vm';

let failures = 0;
const check = (name, ok) => { console.log((ok ? '  ok    ' : '  FAIL  ') + name); if (!ok) failures++; };
const ctx = { window: {}, globalThis: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../common.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.RHPrep;
const L = (sku, qty = 1, title = 'x') => ({ sku, qty, title, upc: '' });

const a = P.altraLine(L('AL0A85UJ315110500M'));
check('a submitted drop ship key reads as style AL0A85UJ, colour 315, size 10.5, medium', a && a.style === 'AL0A85UJ' && a.colour === '315' && a.size === 10.5 && a.width === 'M');
check('the grid key IS the SKU, nothing rebuilt', a && a.key === 'AL0A85UJ315110500M');
const w = P.altraLine(L('AL0A85XQ87V109500W'));
check('a wide reads as W, and a colour can carry letters (87V)', w && w.width === 'W' && w.colour === '87V' && w.size === 9.5);
check('a whole size reads whole: AL0A85UH72C105500M is 5.5, AL0A85UJ315107000M is 7', P.altraLine(L('AL0A85UH72C105500M')).size === 5.5 && P.altraLine(L('AL0A85UJ315107000M')).size === 7);
check('lower case and stray spaces read the same', P.altraLine(L(' al0a85uj315110500m ')).key === 'AL0A85UJ315110500M');
check('a sock (AL16301R76R100S000), a bare style, a UPC, junk or no SKU is not read',
  ['AL16301R76R100S000', 'AL0A85UJ', 'AL0A85UJ315', '198266740072', 'AL0A85UJ315110500X', '', null].every((s) => P.altraLine(L(s)) === null));

const g = P.altraGroups([L('AL0A85UJ315110500M', 1, 'Torin'), L('AL0A85UJ922110500M', 1, 'Torin'), L('AL0A85UJ315107000M'), L('AL0A85UJ315110500M')]);
check('grouped by style and colour, so two colours of one style are two groups', g.length === 2 && g[0].prefix === 'AL0A85UJ315' && g[1].prefix === 'AL0A85UJ922');
check('the search term is the style, shared by both colours', g[0].style === 'AL0A85UJ' && g[1].style === 'AL0A85UJ');
check('the same size twice adds up', JSON.stringify(g[0].pairs.map((p) => [p.key, p.qty])) === JSON.stringify([['AL0A85UJ315110500M', 2], ['AL0A85UJ315107000M', 1]]));
let threw = false; try { P.altraGroups([L('AL0A85UJ315110500M'), L('nonsense')]); } catch (e) { threw = /cannot read/.test(e.message); }
check('a line that cannot be read stops the draft, never guessed', threw);

// The rule is duplicated in staff.js and late.js (a browser global each), so
// all three must agree on every SKU above.
const staff = fs.readFileSync(new URL('../staff.js', import.meta.url), 'utf8');
const late = fs.readFileSync(new URL('../../../late.js', import.meta.url), 'utf8');
const reOf = (src) => { const m = /\/\^AL\[0-9A-Z\]\{6\}[^/]*\$\/i/.exec(src); return m && eval(m[0]); };
const samples = ['AL0A85UJ315110500M', 'AL0A85XQ87V109500W', 'AL0A85UH72C105500M', 'AL16301R76R100S000', 'AL0A85UJ', '198266740072'];
check('staff.js accepts exactly the SKUs altraLine reads', reOf(staff) && samples.every((s) => reOf(staff).test(s) === !!P.altraLine(L(s))));
check('late.js offers Draft in Altra for exactly those too', reOf(late) && samples.every((s) => reOf(late).test(s) === !!P.altraLine(L(s))));
check('late.js knows the vendor as Altra', /key: 'altra', name: 'Altra'/.test(late));

const src = fs.readFileSync(new URL('../altra.js', import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '');
check('altra.js presses through one guarded press(), never a bare .click() on a control', (src.match(/\.click\(\)/g) || []).length === 1 && /tile\.click\(\)/.test(src) && /FORBIDDEN\.test\(text\)/.test(src));
check('it never names Place Order as something to press', !/['"\/]\^?Place/.test(src));
check('the guard refuses Place Order and Submit, and allows what Elastic needs', ['Place Order', 'Submit'].every((t) => P.FORBIDDEN.test(t)) && ['Proceed to Checkout', 'Add', 'Save', 'GOT IT!', 'New Order'].every((t) => !P.FORBIDDEN.test(t)));
check('it needs exactly one account, the store, before touching anything', /accts\.length !== 1 \|\| !STORE\.test/.test(src) && src.indexOf('STORE.test') < src.indexOf('await newOrder()'));
check('only on the Fall 26 (US) catalog, and the new order must be empty', /const CATALOG = 'Fall 26 \(US\)'/.test(src) && /const CATALOG_KEY = 'AL_US_F26'/.test(src) && /h\.number \|\| h\.units !== 0 \|\| !h\.inCatalog/.test(src));
check('it refuses an international order or one with no address, before anything', src.indexOf('job.international || !job.address') > 0 && src.indexOf('job.international || !job.address') < src.indexOf('await newOrder()'));
check('the product is opened by its exact style link, never the fuzzy search result', /quantity-entry-link-' \+ g\.style \+ '"\]/.test(src));
check('a colour block is found by its own code, and a box by its size heading', /function colourBlock\(code\)/.test(src) && /function boxFor\(block, size, width\)/.test(src));
check('a box must line up with exactly one heading, or the pair is listed, not guessed', /near\.length === 1 \? near\[0\] : null/.test(src) && /no box: not sold/.test(src));
check('more than Altra can ship today is never typed', /have < p\.qty/.test(src));
check('the cart must grow by exactly what was typed, after every style', /header\(\)\.units === want/.test(src));
check('the overview is reached through the Cart button, since Altra has no Proceed to Checkout on the catalog page', /nav-cart-btn/.test(src) && src.indexOf('nav-cart-btn') < src.indexOf('cart,overview'));
check('it no longer waits for New Balance keyed grid, which Altra does not have', !/product-card-quantity-input/.test(src));
check('it reads the draft back and checks the pairs, PO, address, catalog and account', /sameItems\(doc, added\)/.test(src) && /doc\.catalog_key !== CATALOG_KEY/.test(src) && /String\(doc\.customer\) !== String\(account\)/.test(src));
check('it only ever picks up an Altra job', /job\.supplier !== 'altra'/.test(src));

const man = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
check('the manifest loads common.js then altra.js on b2b.altrarunning.com only', man.content_scripts.some((c) => c.matches.join() === 'https://b2b.altrarunning.com/*' && c.js.join() === 'common.js,altra.js') && man.host_permissions.includes('https://b2b.altrarunning.com/*'));
const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
check('the background can open Altra, and only its own host', /altra: \{ url: 'https:\/\/b2b\.altrarunning\.com\/', match: 'https:\/\/b2b\.altrarunning\.com\/\*' \}/.test(bg));

console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
