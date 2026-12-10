// Opens the supplier's cart when the staff page asks. Only the fixed cart
// addresses below can be opened, whatever a message says. An already open tab
// of that supplier is REUSED (sent to the cart and brought forward), so
// pressing Prep several times does not pile up cart tabs; otherwise a new tab
// opens next to the Late orders tab, in the same tab group.
//
// House style: no em dashes. Use commas, periods, or the word "to".
const CARTS = {
  hoka: { url: 'https://hokaus.deckersb2b.deckers.com/order-center/#/orderCenter/shoppingCar', match: 'https://hokaus.deckersb2b.deckers.com/*' },
  // ON has no cart: a dropship order starts as a re-order (owner, 2026-11-09).
  on: { url: 'https://backstage.on-running.com/orders/create/re-order/product-selection', match: 'https://backstage.on-running.com/*' },
  // Brooks starts at the basket, which must be empty before anything is added.
  brooks: { url: 'https://fasttrack.brooksrunning.com/basket', match: 'https://fasttrack.brooksrunning.com/*' },
  // ASICS: the dashboard; asics.js works from ASICS' own basket data, then
  // goes to that basket's checkout itself.
  asics: { url: 'https://b2b.asics.com/dashboard', match: 'https://b2b.asics.com/*' },
  // Saucony (Envoy): the catalogs page ON the drop ship account, 193344. One
  // login holds two accounts and the url picks which; saucony.js checks it.
  saucony: { url: 'https://saucony.orderwwwbrands.com/envoy/catalogs?a=E&ac=193344', match: 'https://saucony.orderwwwbrands.com/*' },
  // Merrell is the same Envoy on its own host, same account (saucony.js).
  merrell: { url: 'https://merrell.orderwwwbrands.com/envoy/catalogs?a=E&ac=193344', match: 'https://merrell.orderwwwbrands.com/*' },
  // New Balance (Elastic Suite): the home page; newbalance.js starts a new
  // Consumer Drop Ship order from there itself.
  newbalance: { url: 'https://newbalanceus.elasticsuite.com/', match: 'https://newbalanceus.elasticsuite.com/*' },
  // Altra is the same Elastic Suite; altra.js starts a new Fall 26 order itself.
  altra: { url: 'https://b2b.altrarunning.com/', match: 'https://b2b.altrarunning.com/*' },
  // Puma too; puma.js starts a new Master / ATS order itself.
  puma: { url: 'https://pumab2b.com/', match: 'https://pumab2b.com/*' },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const cart = msg && msg.type === 'open-cart' && CARTS[msg.supplier];
  if (!cart) return false;
  const from = sender.tab;
  chrome.tabs.query({ url: cart.match }, (open) => {
    const tab = (open || [])[0];
    if (tab) {
      // Reload onto the cart even if it is already there, so the content
      // script starts fresh and picks up the new job.
      chrome.tabs.update(tab.id, { url: cart.url, active: true }, () => {
        if (tab.url === cart.url) chrome.tabs.reload(tab.id);
        chrome.windows.update(tab.windowId, { focused: true });
      });
      return;
    }
    const opts = { url: cart.url };
    if (from) { opts.openerTabId = from.id; opts.index = from.index + 1; opts.windowId = from.windowId; }
    chrome.tabs.create(opts, (t) => {
      if (from && typeof from.groupId === 'number' && from.groupId >= 0 && t) {
        chrome.tabs.group({ groupId: from.groupId, tabIds: [t.id] }, () => void chrome.runtime.lastError);
      }
    });
  });
  reply({ ok: true });
  return false;
});
