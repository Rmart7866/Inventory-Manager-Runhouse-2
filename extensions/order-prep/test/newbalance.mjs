// New Balance order prep: our SKU is NB's own size key, the account, and the
// never-place guard. Every SKU and key here is a real one off the store and
// the live Consumer Drop Ship grid, 2026-12-01.
import fs from 'node:fs';
import vm from 'node:vm';

let failures = 0;
const check = (name, ok) => { console.log((ok ? '  ok    ' : '  FAIL  ') + name); if (!ok) failures++; };
const ctx = { window: {}, globalThis: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('../common.js', import.meta.url), 'utf8'), ctx);
const P = ctx.window.RHPrep;
const L = (sku, qty = 1, title = 'x') => ({ sku, qty, title, upc: '' });
const key = (s) => { const r = P.nbLine(L(s)); return r && r.key; };

check('a seven letter colour pads to nine: GR740BM  M  07 is the grid key "GR740BM  M  07"', key('GR740BM  M  07') === 'GR740BM  M  07');
check('an eight letter colour pads to nine: W1540BK4 D  10', key('W1540BK4 D  10') === 'W1540BK4 D  10');
check('a two letter width pads to three: W1540BK4 2E 075', key('W1540BK4 2E 075') === 'W1540BK4 2E 075');
check('one space or three, the key comes out the same', key('W1540BK4   2E  075') === 'W1540BK4 2E 075' && key('GR740BM M 07') === 'GR740BM  M  07');
check('lower case and stray outer spaces read the same', key(' w1540bk4 d  10 ') === 'W1540BK4 D  10');
check('the older shape (MMORAG4), a bare colour, junk or no SKU is not read', ['MMORAG4', 'GR740BM', 'GR740BM M', '', null, '196307417648'].every((s) => key(s) === null));
const g = P.nbGroups([L('W1540BK4 D  10'), L('W1540BK4 2E 075', 2), L('GR740BM  M  07'), L('W1540BK4 D  10')]);
check('grouped by colour, one search covers every size of it', g.length === 2 && g[0].colour === 'W1540BK4' && g[1].colour === 'GR740BM');
check('the same size twice adds up', JSON.stringify(g[0].pairs.map((p) => [p.key, p.qty])) === JSON.stringify([['W1540BK4 D  10', 2], ['W1540BK4 2E 075', 2]]));
let threw = false; try { P.nbGroups([L('W1540BK4 D  10'), L('nonsense')]); } catch (e) { threw = /cannot read/.test(e.message); }
check('a line that cannot be read stops the draft, never guessed', threw);
check('the guard refuses Place Order and Submit', ['Place Order', 'Place order', 'Submit'].every((t) => P.FORBIDDEN.test(t)));
check('and allows what Elastic needs: Proceed to Checkout, Add, Save, Got it, New Order', ['Proceed to Checkout', 'Add', 'Save', 'GOT IT!', 'New Order', 'Edit'].every((t) => !P.FORBIDDEN.test(t)));

const src = fs.readFileSync(new URL('../newbalance.js', import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '');
check('newbalance.js presses through one guarded press(), never a bare .click() on a control', (src.match(/\.click\(\)/g) || []).length === 1 && /tile\.click\(\)/.test(src) && /FORBIDDEN\.test\(text\)/.test(src));
check('it never names Place Order as something to press', !/['"\/]\^?Place/.test(src));
check('it works only on the store account 0241523', /const ACCOUNT = '0241523';/.test(src) && /cust\.includes\(ACCOUNT\)/.test(src));
check('it refuses the TEAM account before touching anything', /TEAM\.test\(c\.number\)/.test(src) && src.indexOf('TEAM.test(c.number)') < src.indexOf('await newOrder()'));
check('the TEAM rule catches the real TEAM name and spares the store', /TEAM|^0241523T$/i.test('THE RUN HOUSE STORE LLC - TEAM - 0241523T') && !/TEAM|^0241523T$/i.test('THE RUN HOUSE STORE LLC - 0241523') && !/TEAM|^0241523T$/i.test('0241523'));
check('only on the Consumer Drop Ship catalog, and the new order must be empty', /const CATALOG = 'Consumer Drop Ship - CDS ASAP'/.test(src) && /h\.number \|\| h\.units !== 0 \|\| !h\.cds/.test(src));
check('it refuses an international order or one with no address, before anything', src.indexOf('job.international || !job.address') > 0 && src.indexOf('job.international || !job.address') < src.indexOf('await newOrder()'));
check('a grid box is found by its key, and more than the box max is never typed', /product-card-quantity-input-' \+ k/.test(src) && /have < p\.qty/.test(src));
check('dijit boxes are set with the native setter, not execCommand (it appended on the test draft)', /async function dset/.test(src) && !/execCommand/.test(src));
check('an address Elastic cannot match is saved on its own second Save, and said so', /could not find a match/.test(src) && /unverified = true/.test(src));
check('the draft is read back from New Balance: PO, address, the pairs, still a draft', /api\('\/api\/documents\/' \+ id\)/.test(src) && /sameItems\(doc, added\)/.test(src) && /doc\.state !== 'draft'/.test(src));
check('it writes nothing by API itself: every fetch is a GET', !/method:\s*'(POST|PUT|PATCH|DELETE)'/.test(src));

const man = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
check('the manifest runs common.js then newbalance.js on newbalanceus.elasticsuite.com', man.content_scripts.some((c) => c.matches.includes('https://newbalanceus.elasticsuite.com/*') && JSON.stringify(c.js) === '["common.js","newbalance.js"]') && man.host_permissions.includes('https://newbalanceus.elasticsuite.com/*'));
const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
check('the background opens the Elastic home page', /newbalance: \{ url: 'https:\/\/newbalanceus\.elasticsuite\.com\/'/.test(bg));
const staff = fs.readFileSync(new URL('../staff.js', import.meta.url), 'utf8');
const late = fs.readFileSync(new URL('../../../late.js', import.meta.url), 'utf8');
const re = /\/\^\[A-Z0-9\]\{5,9\}\\s\+\[A-Z0-9\]\{1,3\}\\s\+\[0-9\]\{2,4\}\$\/i/;
check('staff.js and late.js accept the same NB SKU shape', re.test(staff) && re.test(late) && /'newbalance'/.test(staff) && /key: 'newbalance'/.test(late));
const shape = vm.runInNewContext(re.exec(late)[0]);
check('and that shape agrees with nbLine', ['GR740BM  M  07', 'W1540BK4 D  10', 'W1540BK4 2E 075'].every((s) => shape.test(s) && key(s)) && ['MMORAG4', 'GR740BM'].every((s) => !shape.test(s) && !key(s)));

console.log(failures ? `\n${failures} FAILED\n` : '\nall passed\n');
process.exit(failures ? 1 : 0);
