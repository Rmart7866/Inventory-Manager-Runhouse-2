// Puma order prep: our SKU is Puma's own grid key, the account, and the
// never-place guard. SKUs here are real: three submitted Puma drop ships and
// the Master / ATS grid, 2026-12-10.
import fs from 'node:fs';
import vm from 'node:vm';

let failures = 0;
const check = (name, ok) => { console.log((ok ? '  ok    ' : '  FAIL  ') + name); if (!ok) failures++; };
const ctx = { window: {}, globalThis: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../common.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.RHPrep;
const L = (sku, qty = 1, title = 'x') => ({ sku, qty, title, upc: '' });

const a = P.pumaLine(L('312128-03-7.5'));
check('a submitted drop ship key reads as style 312128, colour 03, size 7.5', a && a.style === '312128' && a.colour === '03' && a.size === '7.5');
check('the grid key IS the SKU, nothing rebuilt', a && a.key === '312128-03-7.5' && P.pumaLine(L('313606-01-6')).key === '313606-01-6');
check('the size is kept as Puma spells it, 11 not 11.0', P.pumaLine(L('312123-19-11')).size === '11');
check('lower case and stray spaces read the same', P.pumaLine(L(' 312128-03-7.5 ')).key === '312128-03-7.5');
check('a bare style, a UPC, a three digit colour, junk or no SKU is not read',
  ['312128', '312128-03', '199259534531', '312128-003-7', 'AL0A85UJ315110500M', '', null].every((s) => P.pumaLine(L(s)) === null));

const g = P.pumaGroups([L('312128-03-7.5', 1, 'Velocity'), L('312128-04-7.5'), L('312128-03-8'), L('312128-03-7.5')]);
check('grouped by style and colour, the prefix ends in a hyphen so 03 cannot catch 030', g.length === 2 && g[0].prefix === '312128-03-' && g[1].prefix === '312128-04-');
check('the search term is the six digit style', g[0].style === '312128');
check('the same size twice adds up', JSON.stringify(g[0].pairs.map((p) => [p.key, p.qty])) === JSON.stringify([['312128-03-7.5', 2], ['312128-03-8', 1]]));
let threw = false; try { P.pumaGroups([L('312128-03-7.5'), L('nonsense')]); } catch (e) { threw = /cannot read/.test(e.message); }
check('a line that cannot be read stops the draft, never guessed', threw);

const staff = fs.readFileSync(new URL('../staff.js', import.meta.url), 'utf8');
const late = fs.readFileSync(new URL('../../../late.js', import.meta.url), 'utf8');
const reOf = (src) => { const m = /\/\^\\d\{6\}-\\d\{2\}-\[0-9A-Z\.\]\{1,5\}\$\/i/.exec(src); return m && eval(m[0]); };
const samples = ['312128-03-7.5', '313606-01-6', '312123-19-11', '312128', '199259534531', '312128-003-7'];
check('staff.js accepts exactly the SKUs pumaLine reads', reOf(staff) && samples.every((s) => reOf(staff).test(s) === !!P.pumaLine(L(s))));
check('late.js offers Draft in Puma for exactly those too', reOf(late) && samples.every((s) => reOf(late).test(s) === !!P.pumaLine(L(s))));
check('late.js knows the vendor as Puma', /key: 'puma', name: 'Puma'/.test(late));

const src = fs.readFileSync(new URL('../puma.js', import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '');
check('puma.js presses through one guarded press(), never a bare .click() on a control', (src.match(/\.click\(\)/g) || []).length === 1 && /tile\.click\(\)/.test(src) && /FORBIDDEN\.test\(text\)/.test(src));
check('it never names Place Order as something to press', !/['"\/]\^?Place/.test(src));
check('it needs exactly one account, the store, before touching anything', /accts\.length !== 1 \|\| !STORE\.test/.test(src) && src.indexOf('STORE.test') < src.indexOf('await newOrder()'));
check('only on the Master / ATS catalog, and the new order must be empty', /const CATALOG = 'Master \/ ATS'/.test(src) && /const CATALOG_KEY = 'Master'/.test(src) && /h\.number \|\| h\.units !== 0 \|\| !h\.inCatalog/.test(src));
check('it refuses an international order or one with no address, before anything', src.indexOf('job.international || !job.address') > 0 && src.indexOf('job.international || !job.address') < src.indexOf('await newOrder()'));
check('a box is found by its exact key, and more than the box max is never typed', /product-card-quantity-input-' \+ k/.test(src) && /have < p\.qty/.test(src));
check('it reads the draft back and checks the pairs, PO, address, catalog and account', /sameItems\(doc, added\)/.test(src) && /doc\.catalog_key !== CATALOG_KEY/.test(src) && /String\(doc\.customer\) !== String\(account\)/.test(src));
check('it only ever picks up a Puma job, and uses Puma grouping', /job\.supplier !== 'puma'/.test(src) && /P\.pumaGroups\(/.test(src) && !/nbGroups|TEAM|0241523/.test(src));

const man = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
check('the manifest loads common.js then puma.js on pumab2b.com only', man.content_scripts.some((c) => c.matches.join() === 'https://pumab2b.com/*' && c.js.join() === 'common.js,puma.js') && man.host_permissions.includes('https://pumab2b.com/*'));
const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
check('the background can open Puma, and only its own host', /puma: \{ url: 'https:\/\/pumab2b\.com\/', match: 'https:\/\/pumab2b\.com\/\*' \}/.test(bg));

console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
