// team-request-utils.mjs, The Run House.
//
// The rules a team store draft is built from: its size ladder, the default
// logo box, how a logo fits that box, the colour option text. Every case
// below is a size string that really occurs in the builder catalog.
//
// Run: node test/team-request-utils.mjs
//
// House style: no em dashes. Use commas, periods, or the word "to".

import { createRequire } from 'node:module';
const U = createRequire(import.meta.url)('../team-request-utils.js');

let failures = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) console.log('  ok    ' + name);
  else { failures++; console.log('  FAIL  ' + name + '\n          got  ' + a + '\n          want ' + b); }
};

console.log('\nSize ladders from the catalog text');
eq('Adult XS-4XL', U.sizesFrom('Adult Sizes: XS-4XL'), ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL']);
eq('double space after the colon', U.sizesFrom('Adult Sizes:  XS-6XL').length, 10);
eq('Youth XS-XL', U.sizesFrom('Youth Sizes: XS-XL'), ['XS', 'S', 'M', 'L', 'XL']);
eq('no prefix, S-3XL', U.sizesFrom('Sizes: S-3XL'), ['S', 'M', 'L', 'XL', '2XL', '3XL']);
eq('XXS start', U.sizesFrom('Sizes: XXS-3XL')[0], 'XXS');
eq('toddler range', U.sizesFrom('Toddler Sizes: 2T-5T'), ['2T', '3T', '4T', '5T']);
eq('toddler list', U.sizesFrom('Toddler Sizes: 2T, 3T, 4T'), ['2T', '3T', '4T']);
eq('infant list with newborn', U.sizesFrom('INFANT SIZES: NEWBORN, 6M, 12M, 18M, 24M'), ['NB', '6M', '12M', '18M', '24M']);
eq('one size', U.sizesFrom('One Size Fits Most'), ['One Size']);
eq('OSFA', U.sizesFrom('OSFA'), ['One Size']);
eq('adult plus tall', U.sizesFrom('Adult Sizes: XS-4XL & Tall Sizes: LT-4XLT').slice(-5), ['LT', 'XLT', '2XLT', '3XLT', '4XLT']);
eq('cap sizes it cannot read come back EMPTY, not guessed', U.sizesFrom('SM, MD-LG (One Size Fits Most), XL'), []);
eq('prose with no sizes is empty', U.sizesFrom('Unisex & Youth Sizes'), []);
eq('nothing is empty', U.sizesFrom(''), []);
eq('a blank on a bag is one size', U.sizesFor({ z: '' }, 'Bags'), ['One Size']);
eq('a blank on a tee is UNKNOWN, staff must set it', U.sizesFor({ z: '' }, 'Short Sleeve T-Shirts'), []);
eq('unreadable cap text stays unknown even in Headwear', U.sizesFor({ z: 'SM, MD-LG (One Size Fits Most), XL' }, 'Headwear'), []);

console.log('\nWhere the logo goes');
const tee = { ch: 1, pb: [0.29, 0.21, 0.4, 0.49], fcb: [0.29, 0.21, 0.4, 0.49], lcb: [0.55, 0.22, 0.13, 0.18] };
eq('a chest choice defaults to full chest', U.defaultBox(tee, 'Full chest'), tee.fcb);
eq('and left chest when asked', U.defaultBox(tee, 'Left chest'), tee.lcb);
eq('a staff box for one colour wins for that colour', U.boxFor({ placement: 'Full chest', boxes: { Navy: [0.1, 0.1, 0.2, 0.2] } }, tee, 'Navy'), [0.1, 0.1, 0.2, 0.2]);
eq('an all-colours box covers the rest', U.boxFor({ placement: 'Full chest', boxes: { '*': [0.3, 0.3, 0.1, 0.1] } }, tee, 'Red'), [0.3, 0.3, 0.1, 0.1]);

console.log('\nFitting a logo in its box, in pixels');
// A square box on a portrait 300x400 photo is 120x160 px. A square logo
// should come out 120x120 px, top aligned, not stretched to the box.
const f = U.fitLogo([0.3, 0.2, 0.4, 0.4], 500, 500, 300, 400);
eq('square logo keeps its shape on a portrait photo', [Math.round(f.w * 300), Math.round(f.h * 400)], [120, 120]);
eq('and sits at the top of the box', f.y, 0.2);
const g = U.fitLogo([0.3, 0.2, 0.4, 0.4], 100, 400, 400, 400);
eq('a tall logo is centred across the box', +(g.x + g.w / 2).toFixed(4), 0.5);

console.log('\nThe colour option value');
eq('matches the hand-built stores', U.colorLabel('Navy', 'Left chest', 'Main logo'), 'Navy w/ Left Chest Logo');
eq('names a second logo when that is the one used', U.colorLabel('Red', 'Full chest', 'Second logo'), 'Red w/ Full Chest Second logo');

console.log('\nThe back office automation\'s rules');
eq('full chest is FC', U.plCode('Full chest', 'Short Sleeve T-Shirts'), 'FC');
eq('left chest is LC', U.plCode('Left chest', 'Hoodies'), 'LC');
eq('anything on a hat is HAT', U.plCode('Front', 'Headwear'), 'HAT');
eq('back neck is BN, not BK', U.plCode('Back neck', 'Hoodies'), 'BN');
eq('back is BK', U.plCode('Back', 'Hoodies'), 'BK');
eq('the colour value carries the code', U.codeLabel('Jet Black', 'D055', 'FC'), 'Jet Black (D055 (FC))');
const hood = { loc: { Back: ['b', [0.3, 0.1, 0.4, 0.32]], Sleeve: ['f', [0.83, 0.31, 0.09, 0.09]] } };
eq('a back second logo prints on the back', U.loc2({ second_logo: 'Back' }, hood).side, 'b');
eq('a sleeve prints on the front photo', U.loc2({ second_logo: 'Sleeve' }, hood).side, 'f');
eq('no second logo is null', U.loc2({ second_logo: '' }, hood), null);

const white = { samples: [[250, 250, 250], [240, 240, 240]] }, navy = { samples: [[20, 30, 70], [10, 20, 60]] };
eq('a white logo shows better on black than a navy one', U.autoKey({ main: navy, dark: white }, '#1c1c1c'), 'dark');
eq('and the main logo wins on white', U.autoKey({ main: navy, dark: white }, '#ffffff'), 'main');
eq('with one logo there is nothing to pick', U.autoKey({ main: navy }, '#1c1c1c'), 'main');
const it = { logo: 'auto', logo2: 'auto', logoBy: { Kelly: { f: 'main', x: '' } } };
eq('the customer\'s per colour pick wins', U.resolveLogo(it, 'Kelly', 'f', { main: navy, dark: white }, '#1c1c1c'), 'main');
eq('a colour they did not pick falls back to auto', U.resolveLogo(it, 'Black', 'f', { main: navy, dark: white }, '#1c1c1c'), 'dark');
eq('a fixed staff choice beats auto', U.resolveLogo({ logo: 'main', logoBy: {} }, 'Black', 'f', { main: navy, dark: white }, '#1c1c1c'), 'main');
eq('a pick of a logo that is gone falls back', U.resolveLogo({ logo: 'l3', logoBy: {} }, 'Black', 'f', { main: navy }, '#1c1c1c'), 'main');

console.log('\nStyle templates');
const tee2 = { ch: 1, pb: [0.1, 0.1, 0.1, 0.1], fcb: [0.29, 0.21, 0.4, 0.49], lcb: [0.55, 0.22, 0.13, 0.18], loc: { Back: ['b', [0.3, 0.1, 0.4, 0.32]] } };
const tpl = { fc: [0.3, 0.25, 0.38, 0.3], lc: [0.56, 0.23, 0.11, 0.1, 5], bk: [0.31, 0.12, 0.38, 0.3] };
eq('a style template beats the catalog box', U.boxFor({ placement: 'Full chest', boxes: {} }, tee2, 'Navy', tpl), tpl.fc);
eq('left chest uses the template left chest, tilt and all', U.boxFor({ placement: 'Left chest', boxes: {} }, tee2, 'Navy', tpl), tpl.lc);
eq('a per store box still beats the template', U.boxFor({ placement: 'Full chest', boxes: { '*': [0.2, 0.2, 0.2, 0.2] } }, tee2, 'Navy', tpl), [0.2, 0.2, 0.2, 0.2]);
eq('no template falls back to the catalog', U.boxFor({ placement: 'Full chest', boxes: {} }, tee2, 'Navy', null), tee2.fcb);
eq('a template missing that zone falls back too', U.boxFor({ placement: 'Left chest', boxes: {} }, tee2, 'Navy', { fc: tpl.fc }), tee2.lcb);
eq('a hat uses the front box', U.boxFor({ placement: 'Front', boxes: {} }, { pb: [0, 0, 1, 1] }, 'Red', { pb: [0.3, 0.3, 0.3, 0.2] }), [0.3, 0.3, 0.3, 0.2]);
eq('a back logo uses the template back box', U.loc2({ second_logo: 'Back' }, tee2, tpl).box, tpl.bk);
eq('and the catalog one without a template', U.loc2({ second_logo: 'Back' }, tee2, null).box, [0.3, 0.1, 0.4, 0.32]);
const tee3 = { ch: 1, fcb: tee2.fcb, lcb: tee2.lcb, loc: { 'Back neck': ['b', [0.43, 0.06, 0.14, 0.07]], Sleeve: ['f', [0.84, 0.23, 0.09, 0.09]] } };
eq('a changed back neck box is used', U.loc2({ second_logo: 'Back neck' }, tee3, { bn: [0.42, 0.05, 0.15, 0.08] }).box, [0.42, 0.05, 0.15, 0.08]);
eq('a changed sleeve box is used, on the front', U.loc2({ second_logo: 'Sleeve' }, tee3, { sl: [0.8, 0.2, 0.1, 0.1, 10] }).box, [0.8, 0.2, 0.1, 0.1, 10]);
eq('a back box change does not move the back neck', U.loc2({ second_logo: 'Back neck' }, tee3, { bk: [0.3, 0.1, 0.4, 0.3] }).box, [0.43, 0.06, 0.14, 0.07]);

console.log('\nSupplier stock');
const sup = { at: 'x', alias: { athleticmaroon: 'Ath Maroon', black: 'Black', red: 'Red', onesize: 'Hat' },
  colors: { 'Ath Maroon': { q: { S: 3632, M: 3233, L: 5046, XL: 3704, '2XL': 1624, '5XL': 2 } }, Black: { q: { S: 40, M: 0, L: 12, XL: 900 } }, Red: { q: { S: 30, M: 20, L: 30, XL: 30 } } } };
const ladder = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
eq('our long name reaches SanMar\'s short one', U.stockOf(sup, 'Athletic Maroon', ladder).state, 'ok');
eq('a thin 5XL does not flag a whole colour', U.stockOf(sup, 'Athletic Maroon', ladder).short, []);
eq('a core size at zero is out, and says which', U.stockOf(sup, 'Black', ladder).short, [['M', 0], ['L', 12]]);
eq('out beats low', U.stockOf(sup, 'Black', ladder).state, 'out');
eq('under the threshold is low', U.stockOf(sup, 'Red', ladder).state, 'low');
eq('no data is unknown, never out', U.stockOf(sup, 'Electric Purple', ladder).state, 'unknown');
eq('one size goods are judged on their one size', U.stockOf({ alias: { navy: 'Navy' }, colors: { Navy: { q: { 'One Size': 3 } } } }, 'Navy', ['One Size']).state, 'low');
eq('youth with no adult core sizes uses its own', U.stockOf({ alias: { navy: 'Navy' }, colors: { Navy: { q: { '2T': 0, '3T': 50 } } } }, 'Navy', ['2T', '3T']).state, 'out');
eq('heathered matches the heather key', U.colorKey('Heathered Navy'), 'heathernavy');

// SanMar's own spellings (2026-11-24): tried only after the exact join, and
// only one SanMar colour may fit. Real cases from the builder catalog.
const mk = (names) => ({ alias: {}, colors: Object.fromEntries(names.map((n) => [n, { q: { M: 1 }, n }])) });
const pick = (sup, name) => { const r = U.supplierColor(sup, name); return r ? r.n : null; };
eq('abbreviations spelled out: "TrNv/White" is True Navy/ White', pick(mk(['TrNv/White', 'True Navy']), 'True Navy/ White'), 'TrNv/White');
eq('"BrillOrng" is Brilliant Orange', pick(mk(['BrillOrng', 'Black']), 'Brilliant Orange'), 'BrillOrng');
eq('one letter off on a long name: "Terracota" is Terracotta', pick(mk(['Terracota', 'Navy']), 'Terracotta'), 'Terracota');
eq('but a short name is never "one letter off" (Red is not Rd)', pick(mk(['Rd', 'Navy']), 'Red'), null);
eq('a two-tone without "Athletic": "Black/Royal" is Black/ Athletic Royal', pick(mk(['Black/Royal', 'Athletic Royal', 'Black']), 'Black/ Athletic Royal'), 'Black/Royal');
eq('and plain "Athletic Royal" is not taken for it', pick(mk(['Athletic Royal', 'Black']), 'Black/ Athletic Royal'), null);
eq('two SanMar colours fit: no guess', pick(mk(['TrNv/Wht', 'TrNv/White']), 'True Navy/ White'), null);
eq('an exact match still wins', pick({ alias: { navy: 'Navy' }, colors: { Navy: { n: 'Navy' }, Nvy: { n: 'Nvy' } } }, 'Navy'), 'Navy');

console.log('\nMore than one extra logo, and an optional charge (2026-12-10)');
{
  // PC380's real catalog locations.
  const P = { s: 'PC380', loc: { 'Back': ['b', [0.3, 0.1005, 0.4, 0.32]], 'Back neck': ['b', [0.4194, 0.065, 0.14, 0.07]], 'Sleeve': ['f', [0.8362, 0.3151, 0.0931, 0.0918]] } };
  const old = { second_logo: 'Back', boxes2: {}, logo2: 'auto', logoBy: {}, price: 25 };
  eq('a store saved before this reads exactly as it did', U.locsOf(old, P, null, 'Navy').map((l) => [l.name, l.which]), [['Back', 'x']]);
  eq('loc2 still answers for the second logo', U.loc2(old, P, null, 'Navy').box, [0.3, 0.1005, 0.4, 0.32]);
  eq('an old store has no logo charge, price unchanged', [U.logoCharges(old), U.sellPrice(old)], [0, 25]);
  const it = { second_logo: 'Back', charge2: 0, price: 25, logoBy: {}, more: [{ at: 'Back neck', logo: 'auto', boxes: {}, by: {}, charge: 0 }, { at: 'Sleeve', logo: 'auto', boxes: {}, by: {}, charge: 0 }, { at: 'Right sleeve', logo: 'auto', boxes: {}, by: {}, charge: 0 }] };
  const ls = U.locsOf(it, P, null, 'Navy');
  eq('four extra logos, in the order added', ls.map((l) => l.name), ['Back', 'Back neck', 'Sleeve', 'Right sleeve']);
  eq('two on the back photo, two on the front', ls.map((l) => l.side).join(''), 'bbff');
  eq('the right sleeve mirrors the catalog sleeve across the photo', ls[3].box.map((v) => Math.round(v * 10000) / 10000), [0.0707, 0.3151, 0.0931, 0.0918]);
  eq('the extra spots offered: the front, the catalog three and the other sleeve', U.extraSpots(P), ['Front', 'Back', 'Back neck', 'Sleeve', 'Right sleeve']);
  // The same spot more than once: each repeat starts just below the last.
  const P2 = { s: 'PC380', ch: 1, fcb: [0.29, 0.2, 0.4, 0.3], lcb: [0.55, 0.22, 0.13, 0.18], loc: P.loc };
  const two = { placement: 'Left chest', second_logo: 'Back', more: [{ at: 'Back' }, { at: 'Back' }, { at: 'Front' }] };
  const tl = U.locsOf(two, P2, null, 'Navy');
  eq('three logos on the back, each below the last, never on top', tl.slice(0, 3).map((l) => Math.round(l.box[1] * 1000)), [101, 469, 650]);
  eq('a third that would run off the photo holds at the bottom', tl[2].box[1] + tl[2].box[3] <= 0.97 + 1e-9, true);
  eq('a second front logo starts below the main one, in its own box', tl[3].side + ' ' + tl[3].box.map((v) => Math.round(v * 1000)).join(','), 'f 550,427,130,180');
  eq('a move still wins over the stacking', U.locOf({ second_logo: 'Back', more: [{ at: 'Back', boxes: { '*': [0.1, 0.5, 0.2, 0.1] } }] }, P2, null, 'Navy', 'm0').box, [0.1, 0.5, 0.2, 0.1]);
  eq('a hat with no catalog spots can still take a second front logo', U.locsOf({ more: [{ at: 'Front' }] }, { pb: [0.3, 0.3, 0.4, 0.2] }, null, 'X').map((l) => l.side), ['f']);
  eq('no charge unless one is set: the price is the garment price', U.sellPrice(it), 25);
  it.charge2 = 3; it.more[1].charge = 2.5;
  eq('charges add to what every unit sells for', [U.logoCharges(it), U.sellPrice(it)], [5.5, 30.5]);
  eq('no garment price means no price, charge or not', U.sellPrice({ second_logo: 'Back', charge2: 3 }), 0);
  eq('a negative or junk charge counts as none', U.logoCharges({ second_logo: 'Back', charge2: -4, more: [{ at: 'Sleeve', charge: 'x' }] }), 0);
  // Each extra logo's own picks and moves stay with it.
  const L = { main: { samples: [[255, 255, 255]] }, dark: { samples: [[0, 0, 0]] } };
  it.more[0].by = { Navy: 'dark' }; it.more[0].boxes = { '*': [0.1, 0.1, 0.2, 0.1] };
  eq('a later logo uses its own per colour pick', U.resolveLogo(it, 'Navy', 'm0', L, '#000080'), 'dark');
  eq('and its own fixed pick on other colours', (it.more[1].logo = 'main', U.resolveLogo(it, 'Red', 'm1', L, '#ff0000')), 'main');
  eq('and its own move', U.locOf(it, P, null, 'Navy', 'm0').box, [0.1, 0.1, 0.2, 0.1]);
  eq('a spot the garment does not have is skipped, never guessed', U.locsOf({ more: [{ at: 'Back' }] }, { loc: { Sleeve: ['f', [0, 0, 1, 1]] } }, null, 'X'), []);
}

console.log(failures ? `\n${failures} FAILED\n` : '\nall passed\n');
process.exit(failures ? 1 : 0);
