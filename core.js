// core.js — stable, separable layer for Portfolio Terminal.
//
// Holds the parts that change rarely and don't touch rendering/DOM, split out
// of index.html for readability. Not just "low-level primitives" — any code
// that is naturally separable (no render/DOM dependency) and stable lives here:
//   • data migrations (position/ticker split chain + dict seeding)
//   • ticker & position accessors (getTicker*/setTicker*/getPosition*)
//   • ISIN helpers (isKnownIsin, ISIN_UNRESOLVED_MARKER)
//   • formatters (f2/fSign/fPct/fmtK, todayLocalISO)
//   • portfolio/broker accessors (currentPortfolio, getCurrency, get*Broker)
//   • local storage primitives (get/savePortfolios, *TickerDataLS, saveDicts…)
//   • network primitives (fetchFxRate, fetchIsin)
//   • position filtering (filterActive/filterPositions/applyFilter…)
//   • aggregation & market totals (aggregatePositions, computeUsdMarketTotal…)
//
// Loaded before fundamentals.js and the main index.html script, so every
// definition here is available to both. This is a shared-globals split (ES5,
// no modules): everything lives in one global scope — no import/export. Code
// here may read globals and call functions that still live in index.html
// (portfolios, tickerData, activeFilter, closeMode, save*, getHistoricalClose…);
// that's safe because all of it runs after both files have loaded (from the
// window 'load' handler and event callbacks), never at parse time.

// ── Data migrations ─────────────────────────────────────────────────────────
// When cloud payload contains legacy `tickerAlerts` (flat) but not `tickerData`,
// merge the alerts into the nested structure. Used by all cloud/backup readers.
function migrateLegacyTickerAlertsFromCloud(data) {
  if (!data) return;
  if (data.tickerData && typeof data.tickerData === 'object') {
    tickerData = data.tickerData;
  } else {
    tickerData = {};
  }
  if (data.tickerAlerts && typeof data.tickerAlerts === 'object') {
    Object.keys(data.tickerAlerts).forEach(function(t) {
      var arr = data.tickerAlerts[t];
      if (arr && arr.length) {
        if (!tickerData[t]) tickerData[t] = {};
        if (!tickerData[t].alerts) tickerData[t].alerts = arr;
      }
    });
  }
}
function newAlertId() {
  return String(Date.now()) + '_' + Math.random().toString(36).slice(2, 8);
}
function initPortfolios() {
  portfolios = getPortfolios();
  // Migrate legacy data (pt_v3) into default portfolio if no portfolios exist
  if (Object.keys(portfolios).length === 0) {
    var legacy = [];
    try { legacy = JSON.parse(localStorage.getItem('pt_v3') || '[]'); } catch(e) {}
    var id = 'p_' + Date.now();
    portfolios[id] = { name: 'MY PORTFOLIO', positions: legacy };
    savePortfolios();
  }
  // Load ticker-level data and the alerts store from localStorage. Both must be
  // in place before the migrations below, which move data between them.
  loadTickerDataLS();
  loadAlertsLS();
  loadAlertCheckSettingsLS();
  loadFlagDefsLS();
  // Lift any position-level category/region/sector into tickerData and strip
  // them from positions. Idempotent and cheap — safe to run every startup;
  // this also cleans up stray null attribute keys left by older versions.
  liftAttrsFromPositions();
  repairPositionNumbers();
  migrateSoldPositions();
  migrateMetaToTicker();
  migrateNotesToTicker();
  stripMigratedFieldsFromPositions();
  stripNullPositionFields();
  stripTradeFieldsFromZeroQty();
  migrateAlertsToOwnStore();
  // Restore last active portfolio
  currentPortfolioId = localStorage.getItem('pt_current');
  if (!currentPortfolioId || !portfolios[currentPortfolioId]) {
    currentPortfolioId = Object.keys(portfolios)[0];
  }
}
// The actual lift+strip, reusable for both LS init and cloud loads. Idempotent:
// if positions carry no attribute fields (already migrated), it does nothing.
// A field is stripped whenever it's PRESENT on the position — including when
// its value is null (older positions stored empty attrs as null; a truthy
// guard would leave those null keys behind and they'd show up in backups).
// The value is lifted into tickerData only when it's actually meaningful.
function liftAttrsFromPositions() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      ['category', 'region', 'sector'].forEach(function(f) {
        if (f in pos) {
          if (pos[f] && !getTickerAttr(pos.ticker, f)) setTickerAttr(pos.ticker, f, pos[f]);
          delete pos[f];
          changed = true;
        }
      });
    });
  });
  if (changed) {
    saveTickerDataLS();
    savePortfolios();
  }
}

// Migration: give existing sold positions their own sellPrice and sellCurrency
// (frozen at sale). Historically a sold position stored the sale price in
// `current` and shared `currency`; these move to dedicated fields so the sale
// stays historically correct regardless of later ticker changes. Idempotent —
// only fills a field that's absent, so it's safe to run every startup and after
// every cloud load (self-healing). Runs BEFORE stripMigratedFieldsFromPositions
// so the old `current` is converted to sellPrice before it's deleted.
// Repair: every lot's qty and entry must be numbers. A lot without them (an
// entry left empty when a qty=0 watch lot was added in a regular portfolio
// was kept as NaN, which storage turns into null or drops) makes 0 × entry
// NaN, and one NaN blanks the whole portfolio's P&L and RETURN. Anything not
// a finite number becomes 0 — for a qty=0 lot that's what it meant. Idempotent,
// so it runs every startup and after every cloud load, like the migrations.
function repairPositionNumbers() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      ['qty', 'entry'].forEach(function(f) {
        var v = pos[f];
        if (typeof v === 'number' && isFinite(v)) return;
        var n = parseFloat(v);
        pos[f] = isFinite(n) ? n : 0;
        changed = true;
      });
    });
  });
  if (changed) savePortfolios();
}

function migrateSoldPositions() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    var ownerBase = (portfolios[pid].currencyCode || 'USD');
    (portfolios[pid].positions || []).forEach(function(pos) {
      if (!pos.sold) return;
      if (!('sellPrice' in pos)) {
        pos.sellPrice = (pos.current != null ? pos.current : null);
        changed = true;
      }
      if (!('sellCurrency' in pos)) {
        pos.sellCurrency = pos.currency || ownerBase;
        changed = true;
      }
    });
  });
  if (changed) savePortfolios();
}

// Migration: physically remove migrated fields from position objects.
// current/currency/metadata now live in tickerData and are read via helpers;
// the copies left on positions are dead weight. Safe-guard: before deleting a
// field, ensure its value is preserved in tickerData (self-sufficient — does
// not rely on migrateMetaToTicker having run first). Sold positions keep their
// frozen sellPrice/sellCurrency; their dead current/currency are removed too.
// Idempotent: only touches fields that are physically present.
var STRIP_POSITION_FIELDS = ['current', 'currency', 'shortName', 'instrumentType', 'exchangeName', 'marketState', 'priceType', 'regularMarketPrice', 'previousClose'];
function stripMigratedFieldsFromPositions() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      // Preserve into tickerData before stripping (active positions only — a
      // sold position's current/currency are its historical sale values, held
      // in sellPrice/sellCurrency, and must not seed the live ticker).
      if (!pos.sold) {
        STRIP_POSITION_FIELDS.forEach(function(f) {
          if (pos[f] != null && getTickerMeta(pos.ticker, f) == null) {
            setTickerMeta(pos.ticker, f, pos[f]);
          }
        });
      }
      STRIP_POSITION_FIELDS.forEach(function(f) {
        if (f in pos) { delete pos[f]; changed = true; }
      });
    });
  });
  if (changed) {
    saveTickerDataLS();
    savePortfolios();
  }
}

// Migration: remove optional position fields that are present but empty/null
// (note, purchaseDate, broker). Older edits stored a cleared field as null;
// add and the current edit path omit it entirely. This normalizes existing
// records so a position carries only real data — consistent across
// localStorage, cloud, and backups. Idempotent: only touches keys that are
// present AND empty; real values are never removed.
var NULLABLE_POSITION_FIELDS = ['purchaseDate', 'broker'];
function stripNullPositionFields() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      NULLABLE_POSITION_FIELDS.forEach(function(f) {
        if (f in pos && !pos[f]) { delete pos[f]; changed = true; }
      });
    });
  });
  if (changed) savePortfolios();
}

// Migration: remove trade fields that cannot apply to an observe-only lot.
// A qty=0 position has no broker, and with no entry price it has no purchase
// date either — the same rule the add/edit paths now enforce. This converges
// records written by older versions, notably watchlist adds: the form hid the
// broker/date inputs but addPosition still read them, so those positions were
// stored with today's date and a stale broker. Sold positions are skipped —
// they always carry a real qty, so this is a no-op for them, and the guard
// keeps a data anomaly from ever costing their historical trade fields.
// Idempotent: only touches keys that are physically present.
function stripTradeFieldsFromZeroQty() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      if (pos.sold || pos.qty !== 0) return;
      if ('broker' in pos) { delete pos.broker; changed = true; }
      if (!pos.entry && 'purchaseDate' in pos) { delete pos.purchaseDate; changed = true; }
    });
  });
  if (changed) savePortfolios();
}

// One-time migration: a lot without a broker used to count as the default
// broker's, so moving the default silently moved those lots. Each now gets the
// broker it was shown under — the default at this moment — written on it.
// Watch lots (qty 0) have no broker and stay so. Unlike the migrations above it
// must not repeat: from here on a lot may have no broker on purpose. So the
// data carries a mark, brokersAssigned, in the cloud record and in backups; a
// record without it (an old backup, a device not updated yet) is migrated when
// loaded. Needs the dictionaries, so at startup it runs after loadDicts.
var _brokersAssigned = false;
function assignMissingBrokers() {
  if (_brokersAssigned) return;
  var def = getDefaultBroker();
  if (def) {
    Object.keys(portfolios).forEach(function(pid) {
      (portfolios[pid].positions || []).forEach(function(pos) {
        if (!pos.broker && pos.qty !== 0) pos.broker = def;
      });
    });
    savePortfolios();
  }
  _brokersAssigned = true;
  saveDicts();
}

// Migration: copy ticker-level market metadata (plus current/currency, active
// positions only) from positions into tickerData. Idempotent — only fills a
// tickerData field that's absent, so repeated runs (startup + after each cloud
// load) are safe. Deletion of the now-dead position copies is handled
// separately by stripMigratedFieldsFromPositions. Uses the last-seen position
// value per ticker (they're all the same ticker, so any is fine; later
// positions don't overwrite an already-set tickerData value).
var TICKER_META_FIELDS = ['shortName', 'instrumentType', 'exchangeName', 'marketState', 'priceType', 'regularMarketPrice', 'previousClose'];
function migrateMetaToTicker() {
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      TICKER_META_FIELDS.forEach(function(f) {
        if (pos[f] != null && getTickerMeta(pos.ticker, f) == null) {
          setTickerMeta(pos.ticker, f, pos[f]);
        }
      });
      // current is ticker-level too, but only an ACTIVE position's current is
      // the market price. A sold position's current is its sale price (now in
      // sellPrice), so it must not seed tickerData.current.
      if (!pos.sold && pos.current != null && getTickerMeta(pos.ticker, 'current') == null) {
        setTickerMeta(pos.ticker, 'current', pos.current);
      }
      // currency is ticker-level; only an active position's currency is the
      // live ticker currency. A sold position freezes its own sellCurrency, so
      // it must not seed tickerData.currency.
      if (!pos.sold && pos.currency != null && getTickerMeta(pos.ticker, 'currency') == null) {
        setTickerMeta(pos.ticker, 'currency', pos.currency);
      }
    });
  });
  saveTickerDataLS();
}

// Notes were originally per-position, but a note like "sell at 300" describes
// the ticker, not one lot — and in aggregated view there was no lot to attach
// it to. Move every position note up to the ticker (concatenating when several
// lots of the same ticker carried notes) and drop the key from positions.
// Idempotent: after the first run no position has a note key, so re-runs no-op.
function migrateNotesToTicker() {
  var changed = false;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      if (!('note' in pos)) return;
      var n = pos.note;
      if (n) {
        var existing = getTickerAttr(pos.ticker, 'note');
        setTickerAttr(pos.ticker, 'note', existing ? existing + ' • ' + n : n);
      }
      delete pos.note;
      changed = true;
    });
  });
  if (changed) { saveTickerDataLS(); savePortfolios(); }
}

// ── Alerts ──────────────────────────────────────────────────────────────────
// Alerts live in their own top-level store rather than inside tickerData: the
// cloud record carries them as a plaintext sibling of the encrypted blob, so a
// scheduled worker can evaluate them while the app is closed.
// Shape: { ticker: [ { id, condition, value }, ... ] }.
// There is no stored `triggered` flag — it is derived from the current price
// when rendering, which keeps the dot consistent with the price on screen and
// means a price refresh never has to rewrite the alert list.
// Settings for the scheduled server-side alert check. They live with the
// alerts because the worker reads both from the same place, and they're shared
// across devices — there is one server-side check, so one set of settings.
//   enabled       off means the worker skips this key entirely
//   fromHour/toHour   daily window; toHour < fromHour crosses midnight
//                     (7 → 1), equal hours mean around the clock
//   everyMinutes  how often to check within the window
//   tz            IANA zone name, not an offset, so the window survives DST
var ALERT_CHECK_DEFAULTS = { enabled: false, fromHour: 7, toHour: 24, everyMinutes: 10, moversMinutes: 0, tz: '' };
var alertCheckSettings = {};

function loadAlertCheckSettingsLS() {
  var v = null;
  try { v = JSON.parse(localStorage.getItem('pt_alert_checks')); } catch(e) {}
  alertCheckSettings = Object.assign({}, ALERT_CHECK_DEFAULTS, (v && typeof v === 'object') ? v : {});
  if (!alertCheckSettings.tz) alertCheckSettings.tz = localTimeZoneName();
}
function saveAlertCheckSettingsLS() {
  try { localStorage.setItem('pt_alert_checks', JSON.stringify(alertCheckSettings)); } catch(e) {}
}
function localTimeZoneName() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; }
  catch(e) { return 'UTC'; }
}
// Whether a moment falls inside the configured window. Bounds are compared in
// minutes with the upper end inclusive, matching the worker: a window ending at
// 01:00 covers 01:00 exactly rather than stretching to 01:59. Equal bounds mean
// around the clock; a to-hour below the from-hour crosses midnight.
function isInCheckWindow(minuteOfDay, fromHour, toHour) {
  if (fromHour === toHour) return true;
  var from = fromHour * 60, to = toHour * 60;
  // Midnight carries minuteOfDay 0, so a window ending at 24:00 would miss the
  // very moment it names — read that 0 as the end of the day instead.
  var m = (toHour === 24 && minuteOfDay === 0) ? 1440 : minuteOfDay;
  return from < to
    ? (m >= from && m <= to)
    : (m >= from || m <= to);
}

var alertStore = {};

function loadAlertsLS() {
  try {
    var v = JSON.parse(localStorage.getItem('pt_alerts'));
    if (v && typeof v === 'object') alertStore = v;
  } catch(e) {}
}
function saveAlertsLS() {
  try { localStorage.setItem('pt_alerts', JSON.stringify(alertStore)); } catch(e) {}
}

function getTickerAlerts(ticker) {
  if (!ticker) return [];
  var arr = alertStore[ticker];
  return (arr && arr.length) ? arr : [];
}
function setTickerAlerts(ticker, arr) {
  if (!ticker) return;
  if (arr && arr.length) alertStore[ticker] = arr;
  else delete alertStore[ticker];
}
function addTickerAlert(ticker, alertObj) {
  if (!ticker || !alertObj) return;
  if (!alertStore[ticker]) alertStore[ticker] = [];
  alertStore[ticker].push(alertObj);
}
function removeTickerAlert(ticker, id) {
  if (!ticker || !alertStore[ticker]) return;
  alertStore[ticker] = alertStore[ticker].filter(function(a) { return a.id !== id; });
  if (!alertStore[ticker].length) delete alertStore[ticker];
}

// Migration: alerts used to live in tickerData[ticker].alerts. Move them into
// the top-level store, dropping the stored `triggered` flag (now derived).
// Self-healing — runs at startup and after every cloud load, so data written by
// an older build, restored from an old backup, or synced from another device
// converges on the new shape.
function migrateAlertsToOwnStore() {
  var changed = false;
  Object.keys(tickerData).forEach(function(t) {
    var arr = tickerData[t] && tickerData[t].alerts;
    if (!arr || !arr.length) return;
    if (!alertStore[t]) alertStore[t] = [];
    arr.forEach(function(a) {
      if (!a || !a.id) return;
      var exists = alertStore[t].some(function(x) { return x.id === a.id; });
      if (exists) return;
      alertStore[t].push({ id: a.id, condition: a.condition, value: a.value });
    });
    delete tickerData[t].alerts;
    if (!Object.keys(tickerData[t]).length) delete tickerData[t];
    changed = true;
  });
  if (changed) { saveAlertsLS(); saveTickerDataLS(); }
}
// ── Ticker-level attributes: category / region / sector ────────────────────
// These describe the security, not the trade, so they live on the ticker
// (like isin/alerts) rather than being copied across every position. One
// ticker → one value, shared by all its positions in every portfolio.
// User-defined attention flags: { id, name, icon }. Tickers store the id, so a
// rename leaves every marked ticker untouched — only deletion has to reach into
// them, since the reference would otherwise dangle. Kept top-level like sets,
// which carries them to the cloud and into backups by the same path.
var flagDefs = [];

function loadFlagDefsLS() {
  try {
    var v = JSON.parse(localStorage.getItem('pt_flags'));
    if (Array.isArray(v)) flagDefs = v;
  } catch (e) {}
}
function saveFlagDefsLS() {
  try { localStorage.setItem('pt_flags', JSON.stringify(flagDefs)); } catch (e) {}
}
function getFlagDefs() {
  return flagDefs.slice().sort(function(a, b) {
    return (a.name || '').localeCompare(b.name || '');
  });
}
function getFlagDef(id) {
  for (var i = 0; i < flagDefs.length; i++) if (flagDefs[i].id === id) return flagDefs[i];
  return null;
}
function createFlagDef(name, icon) {
  var id = 'flag_' + Date.now();
  flagDefs.push({ id: id, name: (name || '').trim() || 'FLAG', icon: (icon || '').trim() });
  saveFlagDefsLS();
  return id;
}
function updateFlagDef(id, updates) {
  flagDefs = flagDefs.map(function(f) {
    return f.id === id ? Object.assign({}, f, updates) : f;
  });
  saveFlagDefsLS();
}
function deleteFlagDef(id) {
  flagDefs = flagDefs.filter(function(f) { return f.id !== id; });
  saveFlagDefsLS();
  // Clear the flag from every ticker carrying it — a reference to a flag that
  // no longer exists would show as nothing and be impossible to clear.
  Object.keys(tickerData).forEach(function(t) {
    if (tickerData[t] && tickerData[t].flag === id) setTickerAttr(t, 'flag', '');
  });
  saveTickerDataLS();
}
function getFlagIcon(id) {
  var f = getFlagDef(id);
  return f ? (f.icon || '') : '';
}

// Which flag a ticker carries: the id of a flagDefs entry, or nothing. Storing
// the id rather than the name is what lets a flag be renamed or re-iconed
// without touching a single marked ticker.
// Ticker-level like notes and alerts, so a flag set in one portfolio shows
// wherever that ticker appears.
function getTickerFlag(ticker) {
  return getTickerAttr(ticker, 'flag');
}
function setTickerFlag(ticker, flagId) {
  setTickerAttr(ticker, 'flag', flagId || '');
}

function getTickerAttr(ticker, field) {
  if (!ticker) return null;
  var d = tickerData[ticker];
  return (d && d[field]) || null;
}
function setTickerAttr(ticker, field, val) {
  if (!ticker) return;
  var v = val && String(val).trim();
  if (v) {
    if (!tickerData[ticker]) tickerData[ticker] = {};
    tickerData[ticker][field] = v;
  } else if (tickerData[ticker]) {
    delete tickerData[ticker][field];
    if (!Object.keys(tickerData[ticker]).length) delete tickerData[ticker];
  }
}

// Raw grouping value for the "simple" ticker-level rubrics — category, region,
// sector. These are the only rubrics routed here; currency/exchange/broker/isin
// need special handling (fallbacks, ISIN→country) and are
// resolved by dedicated branches at the analytics call sites instead.
function rubricRawValue(p, rubric) {
  return getTickerAttr(p.ticker, rubric);
}

// Ticker-level market metadata from Yahoo (shortName, instrumentType,
// exchangeName, marketState, priceType, regularMarketPrice, previousClose).
// Unlike getTickerAttr/setTickerAttr (which trim strings for hand-typed
// cat/reg/sec), these store the value verbatim — Yahoo data isn't edited, and
// numeric fields (regularMarketPrice/previousClose) must not be stringified.
// null/undefined clears the field; empty tickerData entry is pruned.
function getTickerMeta(ticker, field) {
  if (!ticker) return null;
  var d = tickerData[ticker];
  return (d && d[field] != null) ? d[field] : null;
}
function setTickerMeta(ticker, field, val) {
  if (!ticker) return;
  if (val != null) {
    if (!tickerData[ticker]) tickerData[ticker] = {};
    tickerData[ticker][field] = val;
  } else if (tickerData[ticker]) {
    delete tickerData[ticker][field];
    if (!Object.keys(tickerData[ticker]).length) delete tickerData[ticker];
  }
}

// Current price of a ticker (ticker-level — alerts etc. test against it).
// Reads from tickerData via the meta accessor.
function getTickerCurrentPrice(ticker) {
  return getTickerMeta(ticker, 'current');
}

// The ticker's market price for views about the ticker rather than a lot —
// its chart, its fundamentals: the live price, or with `regular` the
// regular-session one. Never a position's price: when a lot of the ticker is
// sold, that is its sale price. Null for a ticker left only in realized (or
// foreign) portfolios, which price refresh skips — the stored price is stale.
function getTickerLivePrice(ticker, regular) {
  var refreshed = Object.keys(portfolios).some(function(pid) {
    var pf = portfolios[pid];
    return pf && !pf.archive && !pf.foreign
      && (pf.positions || []).some(function(p) { return p.ticker === ticker; });
  });
  if (!refreshed) return null;
  return getTickerMeta(ticker, regular ? 'regularMarketPrice' : 'current');
}

// ── ISIN (thin wrappers over tickerData[ticker].isin) ──────────────────────
// Three states: string ISIN | 'UNRESOLVED*' marker | absent (falsy).
// Yahoo lookup fires only when falsy — UNRESOLVED and known ISIN don't re-query.
function getTickerIsin(ticker) {
  if (!ticker) return undefined;
  var d = tickerData[ticker];
  return d ? d.isin : undefined;
}
function setTickerIsin(ticker, v) {
  if (!ticker) return;
  if (v) {
    if (!tickerData[ticker]) tickerData[ticker] = {};
    tickerData[ticker].isin = v;
  } else if (tickerData[ticker]) {
    delete tickerData[ticker].isin;
    if (!Object.keys(tickerData[ticker]).length) delete tickerData[ticker];
  }
}
// True when v is a real ISIN string, not a "we tried" marker. Any string
// starting with 'UNRESOLVED' is treated as a marker — the current one is
// the bare 'UNRESOLVED'; any future provider-specific variant (e.g.
// 'UNRESOLVED_V2') is covered by the same prefix check.
// The marker records "lookup ran, no ISIN found" so refreshTicker won't
// re-query it every time. Global so both the add flow and refreshTicker write
// the same value.
var ISIN_UNRESOLVED_MARKER = 'UNRESOLVED';
function isKnownIsin(v) {
  return !!(v && typeof v === 'string' && v.length >= 2 && v.indexOf('UNRESOLVED') !== 0);
}

// True if the position is an equity or ETF — the only instrument types
// that carry meaningful company-level metadata (CAT/REG/SEC/ISIN). Everything
// else (indices, futures, crypto, currencies, options) has no such meta:
// their CAT/REG/SEC/ISIN rows are hidden in expanded views, and ISIN
// lookups are skipped. Returns false while instrumentType is unknown (never
// refreshed yet) — the safe default; one Yahoo refresh fixes the state.
function isRealSecurity(p) {
  var t = getPositionInstrumentType(p);
  return t === 'EQUITY' || t === 'ETF';
}

// ── Position accessors ──────────────────────────────────────────────────────
// Currency of a position. A sold position keeps its frozen sellCurrency; an
// active one reads the ticker-level currency from tickerData. Optional
// fallbackCode lets cross-portfolio callers pass the OWNER portfolio's currency
// (not the current one); the fallback chain (fallbackCode → current portfolio →
// USD) guards the case where the ticker has no currency yet (added offline /
// before first refresh, or a legacy record). Single-portfolio callers omit it.
function getPositionCurrencySymbol(pos, fallbackCode) {
  var code = getPositionCurrencyCode(pos, fallbackCode);
  return CURRENCY_SYMBOLS[code] || code;
}
function getPositionCurrencyCode(pos, fallbackCode) {
  if (pos.sold && pos.sellCurrency) return pos.sellCurrency;
  return getTickerMeta(pos.ticker, 'currency') || fallbackCode || currentPortfolio().currencyCode || 'USD';
}
// Price of a position for display and P&L math. A sold position reports its
// frozen sellPrice (with a legacy fallback to pos.current for records migrated
// before sellPrice existed); an active one reads the ticker-level current from
// tickerData. Returns null when no price is available.
function getPositionCurrent(pos) {
  if (!pos) return null;
  if (pos.sold) {
    if (pos.sellPrice != null) return pos.sellPrice;
    return pos.current != null ? pos.current : null; // fallback: un-migrated sold
  }
  return getTickerMeta(pos.ticker, 'current');
}
// Market-data fields describing the ticker's live/last state. These are
// meaningful only for active positions — sold positions never consult them
// (callers gate on p.sold first, or show a distinct sold icon). They read the
// ticker-level values from tickerData; no sold branch is needed by design.
function getPositionRegularMarketPrice(pos) {
  return pos ? getTickerMeta(pos.ticker, 'regularMarketPrice') : null;
}
function getPositionPreviousClose(pos) {
  return pos ? getTickerMeta(pos.ticker, 'previousClose') : null;
}
function getPositionMarketState(pos) {
  return pos ? getTickerMeta(pos.ticker, 'marketState') : null;
}
function getPositionPriceType(pos) {
  return pos ? getTickerMeta(pos.ticker, 'priceType') : null;
}
// Descriptive ticker metadata (company name, instrument kind, listing venue).
// Like the market-data fields, these describe the ticker, not the trade, and
// read the ticker-level values from tickerData.
function getPositionShortName(pos) {
  return pos ? getTickerMeta(pos.ticker, 'shortName') : null;
}
function getPositionInstrumentType(pos) {
  return pos ? getTickerMeta(pos.ticker, 'instrumentType') : null;
}
function getPositionExchange(pos) {
  return pos ? getTickerMeta(pos.ticker, 'exchangeName') : null;
}

// Dict migration: seed cat/reg/sec dictionaries from existing tickerData
// (one-time, keyed on absence of pt_cat_dict).
function migrateDicts() {
  if (localStorage.getItem('pt_cat_dict') !== null) return;
  Object.keys(tickerData).forEach(function(t) {
    var d = tickerData[t];
    if (d.category) addToDict(catDict, d.category);
    if (d.region)   addToDict(regDict, d.region);
    if (d.sector)   addToDict(secDict, d.sector);
  });
  saveDicts();
}

// ── Formatters ──────────────────────────────────────────────────────────────
// YYYY-MM-DD in local timezone, used as default purchaseDate for new positions
function todayLocalISO() {
  return new Date().toLocaleDateString('en-CA');
}
function f2(n) {
  if (n === null || n === undefined || isNaN(n)) return '&mdash;';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
// An amount with its symbol, a bare dash when there is none.
function fMoney(sym, n) {
  if (n === null || n === undefined || isNaN(n)) return '&mdash;';
  return sym + f2(n);
}
function fSign(n) {
  if (n === null || n === undefined || isNaN(n)) return '&mdash;';
  return (n >= 0 ? '+' : '') + f2(n);
}
function fPctNoSign(n) {
  if (n === null || n === undefined || isNaN(n)) return '&mdash;';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
}
function fPct(n) {
  if (n === null || n === undefined || isNaN(n)) return '&mdash;';
  return (n >= 0 ? '+' : '') + f2(n) + '%';
}
function fmtK(v) {
  if (Math.abs(v) >= 1000000) return (v / 1000000).toFixed(2) + 'M';
  if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1) + 'K';
  return v.toFixed(0);
}

// ── Portfolio / broker accessors ────────────────────────────────────────────
function currentPortfolio() {
  return portfolios[currentPortfolioId] || { name: 'MY PORTFOLIO', positions: [] };
}
function getCurrency() {
  var p = currentPortfolio();
  var code = p.currencyCode || 'USD';
  return CURRENCY_SYMBOLS[code] || code;
}
// The default broker is what a new lot starts with, nothing more: a lot's own
// broker is only ever what's written on it (see assignMissingBrokers).
function getDefaultBroker() {
  if (_defaultBroker && brokerDict.indexOf(_defaultBroker) !== -1) return _defaultBroker;
  return brokerDict[0] || null;
}
function getPositionBroker(p) {
  return (p && p.broker) || null;
}

// ── Local storage primitives ─────────────────────────────────────
function getPortfolios() {
  try { return JSON.parse(localStorage.getItem('pt_portfolios') || '{}'); } catch(e) { return {}; }
}
function savePortfolios() {
  try { localStorage.setItem('pt_portfolios', JSON.stringify(portfolios)); } catch(e) {}
}
// Loads from new key; one-time migration from legacy pt_ticker_alerts (flat
// { ticker: [alerts] } shape) into new nested { ticker: { alerts: [...] } }.
// Migration is destructive on the LS side — after successful move, the old
// key is deleted so subsequent loads skip this path.
function loadTickerDataLS() {
  try { tickerData = JSON.parse(localStorage.getItem('pt_ticker_data') || '{}'); } catch(e) { tickerData = {}; }
  // One-time migration from legacy per-ticker alerts key
  try {
    var legacyRaw = localStorage.getItem('pt_ticker_alerts');
    if (legacyRaw) {
      var legacy = JSON.parse(legacyRaw);
      Object.keys(legacy || {}).forEach(function(t) {
        var arr = legacy[t];
        if (arr && arr.length) {
          if (!tickerData[t]) tickerData[t] = {};
          if (!tickerData[t].alerts) tickerData[t].alerts = arr;
        }
      });
      localStorage.removeItem('pt_ticker_alerts');
      saveTickerDataLS();
    }
  } catch(e) {}
}
function saveTickerDataLS() {
  try { localStorage.setItem('pt_ticker_data', JSON.stringify(tickerData)); } catch(e) {}
}
function saveLocal() {
  portfolios[currentPortfolioId].positions = positions;
  savePortfolios();
}
function saveDicts() {
  try { localStorage.setItem('pt_cat_dict', JSON.stringify(catDict)); } catch(e) {}
  try { localStorage.setItem('pt_reg_dict', JSON.stringify(regDict)); } catch(e) {}
  try { localStorage.setItem('pt_sec_dict', JSON.stringify(secDict)); } catch(e) {}
  try { localStorage.setItem('pt_grp_dict', JSON.stringify(grpDict)); } catch(e) {}
  try { localStorage.setItem('pt_cash_cat_dict', JSON.stringify(cashCatDict)); } catch(e) {}
  try { localStorage.setItem('pt_broker_dict', JSON.stringify(brokerDict)); } catch(e) {}
  try {
    if (_defaultBroker) localStorage.setItem('pt_default_broker', _defaultBroker);
    else localStorage.removeItem('pt_default_broker');
  } catch(e) {}
  try {
    if (_brokersAssigned) localStorage.setItem('pt_brokers_assigned', '1');
    else localStorage.removeItem('pt_brokers_assigned');
  } catch(e) {}
}
function addToDict(dict, value) {
  value = String(value).trim();
  if (!value) return;
  for (var i = 0; i < dict.length; i++) { if (dict[i] === value) return; }
  dict.push(value);
  dict.sort(function(a, b) { return a.localeCompare(b); });
}

// The ALL POSITIONS sets store (top-level, unlike portfolio sets which live
// inside the portfolio object and are saved along with it).
function loadAllPositionSetsLS() {
  try {
    var v = JSON.parse(localStorage.getItem('pt_all_sets'));
    if (v && typeof v.length === 'number') allPositionSets = v;
  } catch(e) {}
}
function saveAllPositionSetsLS() {
  try { localStorage.setItem('pt_all_sets', JSON.stringify(allPositionSets)); } catch(e) {}
}

// ── Ticker rename ───────────────────────────────────────────────────────────
// When a company changes its symbol (HURA.TO → URA.TO), everything keyed by
// the ticker moves to the new one: lots in every portfolio — realized,
// watchlists and foreign included, sold lots too — the ticker's own data
// (category, region, sector, group, ISIN, note, flag), its alerts, and its
// place in position sets. Lots keep everything but the ticker.

// Market fields describe the old listing; the new one brings its own.
var TICKER_MARKET_FIELDS = TICKER_META_FIELDS.concat(['current', 'currency']);

// What a rename of `ticker` would touch.
function tickerRenameScope(ticker) {
  var lots = 0, sold = 0, names = [], liveOnlyInWatchlists = true;
  Object.keys(portfolios).forEach(function(pid) {
    var pf = portfolios[pid];
    var n = (pf.positions || []).filter(function(p) { return p.ticker === ticker; });
    if (!n.length) return;
    lots += n.length;
    sold += n.filter(function(p) { return p.sold; }).length;
    names.push(pf.name);
    if (!pf.watchlist) liveOnlyInWatchlists = false;
  });
  var sets = 0;
  function countSets(list) { (list || []).forEach(function(s) { if ((s.tickers || []).indexOf(ticker) !== -1) sets++; }); }
  Object.keys(portfolios).forEach(function(pid) { countSets(portfolios[pid].positionSets); });
  countSets(allPositionSets);
  // Attributes that move: everything of the ticker's own but market data and
  // the rename trail — an ISIN only when it's a real one, and the alerts,
  // which live in their own store.
  var d = tickerData[ticker] || {};
  var attrs = Object.keys(d).filter(function(k) {
    if (TICKER_MARKET_FIELDS.indexOf(k) !== -1 || k === 'formerly' || k === 'alerts') return false;
    if (d[k] == null || d[k] === '') return false;
    return k !== 'isin' || isKnownIsin(d[k]);
  });
  if ((alertStore[ticker] || []).length) attrs.push('alerts');
  return {
    lots: lots, sold: sold, portfolios: names, sets: sets, attrs: attrs,
    // Regular and realized portfolios hold stocks and ETFs only.
    needsSecurity: lots > 0 && !liveOnlyInWatchlists
  };
}

// Do it. `current` is the array of lots on screen, kept apart from its
// portfolio while being edited, so it's renamed too. Where the new ticker is
// already known, its own values win and the old ones only fill the gaps;
// alerts are combined. The old symbol is kept in `formerly`.
function renameTickerEverywhere(oldT, newT, current) {
  function renameLots(list) { (list || []).forEach(function(p) { if (p.ticker === oldT) p.ticker = newT; }); }
  Object.keys(portfolios).forEach(function(pid) { renameLots(portfolios[pid].positions); });
  renameLots(current);

  function renameInSets(list) {
    (list || []).forEach(function(s) {
      var i = (s.tickers || []).indexOf(oldT);
      if (i === -1) return;
      if (s.tickers.indexOf(newT) !== -1) s.tickers.splice(i, 1); else s.tickers[i] = newT;
    });
  }
  Object.keys(portfolios).forEach(function(pid) { renameInSets(portfolios[pid].positionSets); });
  renameInSets(allPositionSets);
  saveAllPositionSetsLS();

  var from = tickerData[oldT] || {}, to = tickerData[newT] || {};
  Object.keys(from).forEach(function(k) {
    if (TICKER_MARKET_FIELDS.indexOf(k) !== -1 || k === 'formerly') return;
    // The UNRESOLVED marker only means a lookup found nothing: a real ISIN
    // from the old ticker beats it. (A symbol change keeps the ISIN.)
    var empty = to[k] == null || to[k] === '' || (k === 'isin' && !isKnownIsin(to[k]) && isKnownIsin(from[k]));
    if (empty) to[k] = from[k];
  });
  var formerly = (to.formerly || []).concat(from.formerly || [], [oldT]);
  to.formerly = formerly.filter(function(t, i) { return t !== newT && formerly.indexOf(t) === i; });
  tickerData[newT] = to;
  delete tickerData[oldT];
  saveTickerDataLS();

  var alerts = (alertStore[newT] || []).concat(alertStore[oldT] || []);
  delete alertStore[oldT];
  if (alerts.length) alertStore[newT] = alerts;
  saveAlertsLS();

  // Cached fundamentals, earnings and chart history of the old symbol.
  try {
    var drop = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k === 'yfund_' + oldT || k === 'yearn_' + oldT || k.indexOf('chart_hist_' + oldT + '_') === 0) drop.push(k);
    }
    drop.forEach(function(k) { localStorage.removeItem(k); });
  } catch (e) {}
}

// ── Network primitives ──────────────────────────────────────────
// Resolves to the rate, to the last one this device saw when it can't be loaded
// (marked failed, so the view says how old it is), or to null if there never
// was one. The cache outlives the session for that.
function fetchFxRate(baseUrl, token, ticker) {
  var now = Date.now();
  var cached = fxRateCache[ticker];
  if (cached && (now - cached.ts) < FX_CACHE_TTL) {
    return Promise.resolve(cached.rate);
  }
  // Return existing in-flight promise if one exists
  if (fxRateInflight[ticker]) return fxRateInflight[ticker];
  function lastKnown() {
    delete fxRateInflight[ticker];
    var last = fxRateCache[ticker];
    if (!last) return null;
    last.failed = true;
    return last.rate;
  }
  var url = baseUrl + '/api/quote?ticker=' + encodeURIComponent(ticker);
  var opts = token ? { headers: { 'X-API-Token': token } } : {};
  var p = fetchWithTimeout(url, opts, 10000).then(function(d) {
    if (!d || !d.price) return lastKnown();
    delete fxRateInflight[ticker];
    fxRateCache[ticker] = { rate: d.price, ts: Date.now() };
    saveFxRatesLS();
    return d.price;
  }).catch(lastKnown);
  fxRateInflight[ticker] = p;
  return p;
}
function loadFxRatesLS() {
  try { return JSON.parse(localStorage.getItem('pt_fx_rates') || '{}') || {}; } catch(e) { return {}; }
}
function saveFxRatesLS() {
  var out = {};
  Object.keys(fxRateCache).forEach(function(t) { out[t] = { rate: fxRateCache[t].rate, ts: fxRateCache[t].ts }; });
  try { localStorage.setItem('pt_fx_rates', JSON.stringify(out)); } catch(e) {}
}
// Fetch ISIN for a ticker via the worker's /api/isin endpoint. Currently the
// worker returns { isin: null } for everything — no free provider supplies
// ISIN data (see worker comment). The pipeline stays intact so users can
// enter ISINs manually and a real provider can be wired into the worker
// later without touching the frontend. Returns the ISIN string on success,
// null when unavailable, or throws on network/HTTP errors.
function fetchIsin(ticker) {
  if (!ticker) return Promise.resolve(null);
  var baseUrl = getApiKey();
  if (!baseUrl) return Promise.reject(new Error('no_key'));
  baseUrl = baseUrl.replace(/\/+$/, '');
  var token = getToken();
  var url = baseUrl + '/api/isin?ticker=' + encodeURIComponent(ticker);
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = controller ? setTimeout(function() { controller.abort(); }, 15000) : null;
  var opts = controller ? { signal: controller.signal } : {};
  if (token) opts.headers = { 'X-API-Token': token };
  return fetch(url, opts).then(function(r) {
    if (timer) clearTimeout(timer);
    if (!r.ok) throw new Error('http_' + r.status);
    return r.json();
  }).then(function(data) {
    if (!data || data.error) return null;
    return data.isin || null;
  });
}

// ── Position filter ────────────────────────────────────────
// A global, persisted filter for REGULAR ACTIVE portfolios. When active it
// restricts which positions are shown AND which an aggregate operation acts on.
// applyFilter is the single choke point — every display/operation path routes
// its position list through it, so adding a view or a condition needs no new
// wiring here. The activeFilter state itself lives in index.

// True when the filter should apply in the current individual-portfolio
// context: a filter is set AND the current portfolio is a regular active one
// (not watchlist, not archive).
function filterActive() {
  if (!activeFilter) return false;
  // Cross-portfolio views (All Positions) gate on the view, not on the
  // last-opened portfolio: a filter set here applies to the union. Realized
  // views are filtered too — reviewing past sales is what it's most for.
  if (isCrossPortfolioContext()) return true;
  var pf = currentPortfolio();
  return !!pf && !pf.watchlist;
}
// True when the filter should apply to a cross-portfolio view (ALL POSITIONS /
// Σ SUMMARY). Same global filter, but the gate is the view — active summaries
// filter, realized (archive) summaries don't. Callers pass whether the current
// summary context is the realized one.
// Realized summaries are filtered like the active ones (the argument is kept
// so call sites still say which kind they are).
function filterActiveForSummary(isRealized) {
  return !!activeFilter;
}
// The filter's broker value for lots that have none; no broker at all in the
// filter means any.
var FILTER_NO_BROKER = '__none__';

// Pure filter: reduce a position array to the filter's SET, with NO context
// gate. Each active condition is a FULL predicate — including its own base
// requirement — and predicates combine by AND (a position must satisfy every
// active condition). Only conditions present in activeFilter apply.
//   • purchaseDateFrom → entry != 0 AND purchaseDate present AND >= threshold
//       (a qty-0 lot with an entry is a fully-sold buy; its date still matters)
//   • broker           → qty != 0 AND getPositionBroker(p) === broker
//       (broker is meaningless for a qty-0 lot, so it's excluded here)
// This DEFINES the working set; each view then applies its own logic on top —
// identical for individual portfolios and cross-portfolio views. Extensible:
// new conditions slot in as further AND predicates.
function filterPositions(posns) {
  if (!activeFilter) return posns;
  var setTickers = null;
  if (activeFilter.setId) {
    var set = (allPositionSets || []).find(function(s) { return s.id === activeFilter.setId; });
    // A set that no longer exists filters nothing in (empty result), matching
    // how a stale condition behaves: if the user picked it, honor it literally.
    setTickers = set ? set.tickers : [];
  }
  return posns.filter(function(p) {
    if (setTickers && setTickers.indexOf(p.ticker) === -1) return false;
    if (activeFilter.purchaseDateFrom) {
      if (!p.entry) return false;
      if (!p.purchaseDate) return false;
      if (p.purchaseDate < activeFilter.purchaseDateFrom) return false;
    }
    if (activeFilter.sellDateFrom) {
      // A sale date filter is about sales: anything unsold — and a sold lot
      // with no recorded date — counts as sold at -infinity and drops out.
      if (!p.sold || !p.sellDate) return false;
      if (p.sellDate < activeFilter.sellDateFrom) return false;
    }
    if (activeFilter.broker) {
      if (!(p.qty !== 0)) return false;
      if ((getPositionBroker(p) || FILTER_NO_BROKER) !== activeFilter.broker) return false;
    }
    return true;
  });
}
// Individual-view filter: gate on the current portfolio, then filter.
function applyFilter(posns) {
  if (!filterActive()) return posns;
  return filterPositions(posns);
}
// True if any condition is actually set (drives the lit filter icon).
function hasActiveFilter() {
  return !!(activeFilter && (activeFilter.purchaseDateFrom || activeFilter.sellDateFrom || activeFilter.broker || activeFilter.setId));
}

// ── Position aggregation & market totals ────────────────────────
// Data transforms that prepare positions for the views (group by ticker,
// weighted-average an aggregate, sum a market total in USD). No rendering.
// `byBroker` keeps a ticker's lots at different brokers apart — for the CSV
// export, where a row has one broker.
function aggregatePositions(posns, byBroker) {
  // Group key is ticker + currency (not ticker alone). In one portfolio a
  // ticker has a single currency so this is identical to grouping by ticker;
  // across portfolios it stops two lots of the same ticker in different
  // currencies from being blended into one nonsensical weighted-average entry.
  function keyOf(p) { return p.ticker + '|' + getPositionCurrencyCode(p) + (byBroker ? '|' + (getPositionBroker(p) || '') : ''); }

  // Build maps: active by key, sold by key; qty=0 kept as-is
  var activeMap = {}, soldMap = {};
  posns.forEach(function(p) {
    if (!p.sold && p.qty > 0) {
      var ka = keyOf(p);
      if (!activeMap[ka]) activeMap[ka] = [];
      activeMap[ka].push(p);
    } else if (p.sold) {
      var ks = keyOf(p);
      if (!soldMap[ks]) soldMap[ks] = [];
      soldMap[ks].push(p);
    }
  });

  // Build aggregated entries
  function makeEntry(group, isSold) {
    if (group.length === 1) return { agg: false, pos: group[0] };
    var totalQty = 0, totalCost = 0, totalSell = 0;
    group.forEach(function(p) { totalQty += p.qty; totalCost += p.qty * p.entry; if (isSold) totalSell += p.qty * getPositionCurrent(p); });
    var avgSell = totalQty > 0 ? totalSell / totalQty : 0;
    var rep = Object.assign({}, group[0], {
      qty: totalQty,
      entry: totalQty > 0 ? totalCost / totalQty : 0,
      current: isSold ? avgSell : getPositionCurrent(group[0])
    });
    if (isSold) {
      // Aggregate reads its price via the sold branch, so give it a real
      // sellPrice (weighted-average sale price) instead of relying on the
      // current-fallback. sellCurrency is frozen per ticker (same for the group).
      rep.sellPrice = avgSell;
      rep.sellCurrency = group[0].sellCurrency || getPositionCurrencyCode(group[0]);
    }
    return { agg: true, count: group.length, pos: rep, group: group };
  }

  // Emit in the order of first appearance in posns
  var seen = {}, result = [];
  posns.forEach(function(p) {
    if (!p.sold && p.qty === 0) {
      result.push({ agg: false, pos: p });
    } else if (!p.sold && p.qty > 0) {
      var key = 'a:' + keyOf(p);
      if (!seen[key]) { seen[key] = true; result.push(makeEntry(activeMap[keyOf(p)], false)); }
    } else if (p.sold) {
      var key2 = 's:' + keyOf(p);
      if (!seen[key2]) { seen[key2] = true; result.push(makeEntry(soldMap[keyOf(p)], true)); }
    }
  });
  return result;
}
// Rate from a currency into a view's base, from the map the view fetched (keyed
// 'EUR' or 'EURUSD'). NaN when it didn't load: everything built on it then shows
// a dash (the formatters turn NaN into one) instead of a figure converted at 1.
function rateTo(map, code, baseCode) {
  return code === baseCode ? 1 : (map[code + baseCode] || map[code] || NaN);
}
function usdRate(rates, code) { return rateTo(rates, code, 'USD'); }
// Rate between two currencies; the same one needs no rate at all.
function rateBetween(rates, from, to) {
  return from === to ? 1 : usdRate(rates, from) / usdRate(rates, to);
}
// Shared USD market-total accumulator: sums a position array into USD close/
// current values using the same price logic as the per-portfolio summary
// (sold freezes at sellPrice; closeMode/currentMode pick close/current price).
// fxRates maps currency→USD. Returns { closeUSD, currentUSD, hasAny }. Reused
// by Σ SUMMARY (per-portfolio) and All Positions MARKET (whole set).
function computeUsdMarketTotal(posns, fxRates) {
  var closeUSD = 0, currentUSD = 0, hasAny = false;
  (posns || []).forEach(function(pos) {
    var pcur = getPositionCurrent(pos);
    if (pcur == null || !(pos.qty > 0)) return;
    var pc = getPositionCurrencyCode(pos);
    var rateToUSD = usdRate(fxRates, pc);
    var closePrice = pos.sold ? pcur : (HIST_MODES.indexOf(closeMode) !== -1 ? (getHistoricalClose(pos.ticker, closeMode) || getPositionRegularMarketPrice(pos) || pcur) : (closeMode === 'prev' ? (getPositionPreviousClose(pos) || getPositionRegularMarketPrice(pos) || pcur) : (getPositionRegularMarketPrice(pos) || pcur)));
    var curPrice = pos.sold ? pcur : (currentMode === 'reg' ? (getPositionRegularMarketPrice(pos) || pcur) : pcur);
    closeUSD += pos.qty * closePrice * rateToUSD;
    currentUSD += pos.qty * curPrice * rateToUSD;
    hasAny = true;
  });
  return { closeUSD: closeUSD, currentUSD: currentUSD, hasAny: hasAny };
}

// ── Position sorting ────────────────────────────────────────
// Pure data sorts (return ordered arrays). Read sort-state globals from index.
function getSortKey() { return _isArc() ? archiveSortKey : sortKey; }
function getSortDir() { return _isArc() ? archiveSortDir : sortDir; }
function setSortState(key, dir) {
  if (_isArc()) { archiveSortKey = key; archiveSortDir = dir; try { localStorage.setItem('pt_sort_arc', JSON.stringify({key:key,dir:dir})); } catch(e) {} }
  else { sortKey = key; sortDir = dir; try { localStorage.setItem('pt_sort', JSON.stringify({key:key,dir:dir})); } catch(e) {} }
}
function getSorted(srcPositions) {
  var sortKey = getSortKey(), sortDir = getSortDir();
  var base = applyFilter(srcPositions || positions);
  if (!sortKey) return base.slice();
  return base.slice().sort(function(a, b) {
    var va, vb;
    if (sortKey === 'ticker') { var cmp = sortDir * a.ticker.localeCompare(b.ticker); if (cmp !== 0) return cmp; return (a.sold ? 0 : 1) - (b.sold ? 0 : 1); }
    if (sortKey === 'qty')    { va = a.qty; vb = b.qty; }
    if (sortKey === 'entry')  { va = a.entry; vb = b.entry; }
    if (sortKey === 'current'){ var ac0 = getPositionCurrent(a), bc0 = getPositionCurrent(b); va = ac0 !== null ? ac0 : -Infinity; vb = bc0 !== null ? bc0 : -Infinity; }
    if (sortKey === 'pnl')    { var ac1 = getPositionCurrent(a), bc1 = getPositionCurrent(b); va = (ac1 !== null) ? (ac1 - a.entry) * a.qty : -Infinity; vb = (bc1 !== null) ? (bc1 - b.entry) * b.qty : -Infinity; }
    if (sortKey === 'pnlpct') { var ac2 = getPositionCurrent(a), bc2 = getPositionCurrent(b); va = (ac2 !== null && a.entry) ? (ac2 - a.entry) / a.entry : -Infinity; vb = (bc2 !== null && b.entry) ? (bc2 - b.entry) / b.entry : -Infinity; }
    return sortDir * (va > vb ? 1 : va < vb ? -1 : 0);
  });
}
function getSortedForRender(srcPositions) {
  var src = srcPositions || positions;
  var sortKey = getSortKey(), sortDir = getSortDir();
  if (!isAggregated()) return getSorted(src).map(function(p) { return { agg: false, pos: p }; });
  // Aggregate first on unsorted positions, then sort aggregated entries.
  // Filter applies BEFORE aggregation, so ×N counts only visible lots.
  var entries = aggregatePositions(applyFilter(src));
  if (!sortKey) return entries;
  return entries.slice().sort(function(a, b) {
    var pa = a.pos, pb = b.pos;
    var va, vb;
    if (sortKey === 'ticker') { var cmp = sortDir * pa.ticker.localeCompare(pb.ticker); if (cmp !== 0) return cmp; return (pa.sold ? 0 : 1) - (pb.sold ? 0 : 1); }
    if (sortKey === 'qty')    { va = pa.qty; vb = pb.qty; }
    if (sortKey === 'entry')  { va = pa.entry; vb = pb.entry; }
    if (sortKey === 'current'){ var pac0 = getPositionCurrent(pa), pbc0 = getPositionCurrent(pb); va = pac0 !== null ? pac0 : -Infinity; vb = pbc0 !== null ? pbc0 : -Infinity; }
    if (sortKey === 'pnl')    { var pac1 = getPositionCurrent(pa), pbc1 = getPositionCurrent(pb); va = (pac1 !== null) ? (pac1 - pa.entry) * pa.qty : -Infinity; vb = (pbc1 !== null) ? (pbc1 - pb.entry) * pb.qty : -Infinity; }
    if (sortKey === 'pnlpct') { var pac2 = getPositionCurrent(pa), pbc2 = getPositionCurrent(pb); va = (pac2 !== null && pa.entry) ? (pac2 - pa.entry) / pa.entry : -Infinity; vb = (pbc2 !== null && pb.entry) ? (pbc2 - pb.entry) / pb.entry : -Infinity; }
    return sortDir * (va > vb ? 1 : va < vb ? -1 : 0);
  });
}
// A value to sort by: one without its exchange rate ranks as the smallest.
function sortNum(v) { return isNaN(v) ? -Infinity : v; }
// Sorted by value in the base currency, which is what the weight column is
// computed from. Comparing native-currency figures would order the table by
// numbers that match no column: ₪4800 would outrank $2085 despite being the
// smaller holding. fxMap/baseCode are optional — without them this falls back
// to native values, which is correct for a single-currency portfolio.
function getWeightSorted(items, totVal, fxMap, baseCode) {
  function baseValue(p) {
    var cur = getPositionCurrent(p);
    if (cur === null || !(p.qty > 0)) return -Infinity;
    var native = p.qty * cur;
    if (!fxMap || !baseCode) return native;
    return sortNum(native * rateTo(fxMap, getPositionCurrencyCode(p), baseCode));
  }
  return items.slice().sort(function(a, b) {
    if (weightSort.key === 'ticker') {
      return weightSort.dir * a.ticker.localeCompare(b.ticker);
    }
    // 'weight' and 'value' rank identically: weight is value over a shared total.
    var va = baseValue(a), vb = baseValue(b);
    return weightSort.dir * (va > vb ? 1 : va < vb ? -1 : 0);
  });
}
function getMarketSorted(items) {
  if (!marketSort.key) return items.slice(); // portfolio order
  return items.slice().sort(function(a, b) {
    var va, vb;
    if (marketSort.key === 'ticker') {
      return marketSort.dir * a.ticker.localeCompare(b.ticker);
    }
    // delta% — use previousClose same as render
    var aBase = HIST_MODES.indexOf(closeMode) !== -1 ? (getHistoricalClose(a.ticker, closeMode) || getPositionPreviousClose(a) || getPositionRegularMarketPrice(a)) : ((getPositionMarketState(a) === 'REGULAR') ? (getPositionPreviousClose(a) || getPositionRegularMarketPrice(a)) : ((closeMode === 'prev' ? getPositionPreviousClose(a) : getPositionRegularMarketPrice(a)) || getPositionRegularMarketPrice(a)));
    var bBase = HIST_MODES.indexOf(closeMode) !== -1 ? (getHistoricalClose(b.ticker, closeMode) || getPositionPreviousClose(b) || getPositionRegularMarketPrice(b)) : ((getPositionMarketState(b) === 'REGULAR') ? (getPositionPreviousClose(b) || getPositionRegularMarketPrice(b)) : ((closeMode === 'prev' ? getPositionPreviousClose(b) : getPositionRegularMarketPrice(b)) || getPositionRegularMarketPrice(b)));
    var acur = getPositionCurrent(a), bcur = getPositionCurrent(b);
    va = (acur != null && aBase) ? (acur - aBase) / aBase * 100 : null;
    vb = (bcur != null && bBase) ? (bcur - bBase) / bBase * 100 : null;
    if (marketSort.key === 'absdelta') {
      va = va !== null ? Math.abs(va) : -Infinity;
      vb = vb !== null ? Math.abs(vb) : -Infinity;
      return vb - va;
    }
    if (va === null) va = -Infinity;
    if (vb === null) vb = -Infinity;
    return marketSort.dir * (va > vb ? 1 : va < vb ? -1 : 0);
  });
}
function getWatchlistSorted(items) {
  if (!watchlistSort.key) return items.slice();
  return items.slice().sort(function(a, b) {
    if (watchlistSort.key === 'ticker') return watchlistSort.dir * a.ticker.localeCompare(b.ticker);
    var aBase = getPositionPreviousClose(a) || getPositionRegularMarketPrice(a);
    var bBase = getPositionPreviousClose(b) || getPositionRegularMarketPrice(b);
    var acur = getPositionCurrent(a), bcur = getPositionCurrent(b);
    var va = (acur != null && aBase) ? (acur - aBase) / aBase * 100 : null;
    var vb = (bcur != null && bBase) ? (bcur - bBase) / bBase * 100 : null;
    if (watchlistSort.key === 'absdelta') {
      va = va !== null ? Math.abs(va) : -Infinity;
      vb = vb !== null ? Math.abs(vb) : -Infinity;
      return vb - va;
    }
    if (va === null) va = -Infinity;
    if (vb === null) vb = -Infinity;
    return watchlistSort.dir * (va > vb ? 1 : va < vb ? -1 : 0);
  });
}


// ── View-context predicates ─────────────────────────────────
// Boolean predicates over the current view/portfolio state (globals in index).
function isWatchlist() {
  return !!(currentPortfolio().watchlist);
}
function isSummaryByPortfolio() {
  return SUMMARY_BY_PORTFOLIO_VIEWS.indexOf(viewMode) !== -1;
}
function isAllPositions() {
  return ALL_POSITIONS_VIEWS.indexOf(viewMode) !== -1;
}
function isRealizedAllPositions() {
  return REALIZED_ALL_POSITIONS_VIEWS.indexOf(viewMode) !== -1;
}
// The realized summary: its P&L and its HISTORY chart. Like bonds and cash,
// a context of its own, outside the cross-portfolio groups.
function isArchiveSummaryContext() {
  return viewMode === 'archive-summary' || viewMode === 'archive-history';
}
function isCrossPortfolioContext() {
  return isSummaryByPortfolio() || isAllPositions() || isRealizedAllPositions();
}
function isArchivePortfolio(p) {
  return !!(p && p.archive);
}
function isAggregated() {
  return aggregatedMode;
}

// ── Config & misc primitives ─────────────────────────────────
function getApiKey() { return localStorage.getItem('pt_finnhub') || ''; }
function getToken() { return localStorage.getItem('pt_token') || ''; }
function _isArc() { var p = portfolios[currentPortfolioId]; return !!(p && p.archive); }

var catDict = [];
var regDict = [];
var secDict = [];
var grpDict = [];   // GROUP: tickers that represent one theme, merged in WEIGHTS
var brokerDict = [];
var _defaultBroker = null;
// Sets for the ALL POSITIONS context. Portfolio sets ride inside the portfolio
// object (and so reach the cloud for free); this one is top-level and must be
// persisted/synced explicitly.
var allPositionSets = [];

// --- Local storage ---
function loadLocal() {
  positions = currentPortfolio().positions;
}

// ── Chart price cache (localStorage, per-day) ────────────────────
function getHistoricalClose(ticker, mode) {
  var pts = chartCacheGet(ticker, mode);
  return (pts && pts.length > 0) ? pts[0].c : null;
}
function chartCacheKey(ticker, range) {
  return 'chart_hist_' + ticker + '_' + range;
}
function chartCacheGet(ticker, range) {
  var today = new Date().toISOString().slice(0, 10);
  try {
    var raw = localStorage.getItem(chartCacheKey(ticker, range));
    if (!raw) return null;
    var entry = JSON.parse(raw);
    if (entry.date !== today) return null;
    return entry.points;
  } catch(e) { return null; }
}
function chartCacheSet(ticker, range, points) {
  var today = new Date().toISOString().slice(0, 10);
  try {
    // Purge all stale chart cache entries
    var toDelete = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf('chart_hist_') === 0) {
        try {
          var e = JSON.parse(localStorage.getItem(k));
          if (e.date !== today) toDelete.push(k);
        } catch(e2) { toDelete.push(k); }
      }
    }
    toDelete.forEach(function(k) { localStorage.removeItem(k); });
    localStorage.setItem(chartCacheKey(ticker, range), JSON.stringify({ date: today, points: points }));
  } catch(e) {}
}

// ── Exchange-rate history (localStorage, kept until replaced) ────
// Unlike a ticker's prices it isn't dropped the next day: when the rates can't
// be loaded, a chart runs on the last ones saved. Any daily history that
// reaches back far enough serves a shorter period.
var FX_HIST_RANGES = ['5d', '1mo', '3mo', '6mo', '1y', '5y'];
function fxHistKey(ticker, range) { return 'fx_hist_' + ticker + '_' + range; }
function fxHistRead(ticker, range) {
  try {
    var e = JSON.parse(localStorage.getItem(fxHistKey(ticker, range)) || 'null');
    return e && e.points && e.points.length ? e : null;
  } catch(e2) { return null; }
}
// Today's copy for the period or a longer one, or null.
function fxHistToday(ticker, range) {
  var today = new Date().toISOString().slice(0, 10);
  for (var i = FX_HIST_RANGES.indexOf(range); i >= 0 && i < FX_HIST_RANGES.length; i++) {
    var e = fxHistRead(ticker, FX_HIST_RANGES[i]);
    if (e && e.date === today) return e.points;
  }
  return null;
}
// Everything saved for the pair, joined by day; the later copy wins.
function fxHistLast(ticker) {
  var byDay = {};
  FX_HIST_RANGES.map(function(r) { return fxHistRead(ticker, r); })
    .filter(function(e) { return e; })
    .sort(function(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
    .forEach(function(e) { e.points.forEach(function(pt) { byDay[dateKey(pt.t)] = pt; }); });
  var points = Object.keys(byDay).sort().map(function(d) { return byDay[d]; });
  return points.length ? points : null;
}
function fxHistSave(ticker, range, points) {
  try {
    localStorage.setItem(fxHistKey(ticker, range), JSON.stringify({ date: new Date().toISOString().slice(0, 10), points: points }));
    // A shorter copy has nothing this one doesn't.
    FX_HIST_RANGES.slice(0, FX_HIST_RANGES.indexOf(range)).forEach(function(r) { localStorage.removeItem(fxHistKey(ticker, r)); });
  } catch(e) {}
}

// ── Dictionary helpers (cat/reg/sec/broker lookups) ───────────────
// Pure lookups over the dict globals (which live in index). The mutating dict
// actions (add/remove/setDefault) stay in index — they re-render the panel.
function loadDicts() {
  try { catDict = JSON.parse(localStorage.getItem('pt_cat_dict')) || []; } catch(e) { catDict = []; }
  try { regDict = JSON.parse(localStorage.getItem('pt_reg_dict')) || []; } catch(e) { regDict = []; }
  try { secDict = JSON.parse(localStorage.getItem('pt_sec_dict')) || []; } catch(e) { secDict = []; }
  try { grpDict = JSON.parse(localStorage.getItem('pt_grp_dict')) || []; } catch(e) { grpDict = []; }
  try { cashCatDict = JSON.parse(localStorage.getItem('pt_cash_cat_dict')) || []; } catch(e) { cashCatDict = []; }
  try { brokerDict = JSON.parse(localStorage.getItem('pt_broker_dict')) || []; } catch(e) { brokerDict = []; }
  try { _defaultBroker = localStorage.getItem('pt_default_broker') || null; } catch(e) { _defaultBroker = null; }
  try { _brokersAssigned = localStorage.getItem('pt_brokers_assigned') === '1'; } catch(e) { _brokersAssigned = false; }
}
function countPositionsWithBroker(broker) {
  var n = 0;
  Object.keys(portfolios).forEach(function(pid) {
    (portfolios[pid].positions || []).forEach(function(pos) {
      if (pos.broker === broker) n++;
    });
  });
  return n;
}
// Lookup helpers used by the field-driven dict UI (which lives in index).
function _dictHiddenId(field) {
  return field === 'cat' ? 'editCategory'
       : field === 'reg' ? 'editRegion'
       : field === 'sec' ? 'editSector'
       : field === 'ccat' ? 'editCashCategory'
       : field === 'bro' ? 'editBroker'
       : field === 'broAdd' ? 'addBroker'
       : '';
}
function _dictRef(field) {
  return field === 'cat' ? catDict
       : field === 'reg' ? regDict
       : field === 'sec' ? secDict
       : field === 'ccat' ? cashCatDict
       : (field === 'bro' || field === 'broAdd') ? brokerDict
       : null;
}

// ── Position sets: read + per-view selection ────────────────────
// Reading sets and the chart/fundamentals selection (localStorage). The
// mutating actions (save/create/update/delete) stay in index: they go through
// the save path → cloudSave → UI status, so they are not part of the pure layer.
//
// Sets and selection are per CONTEXT, not per portfolio: a regular portfolio is
// its own context, and ALL POSITIONS is a separate cross-portfolio one with its
// own sets (allPositionSets, a top-level store) and its own selection keys.
// Without this, All Positions would silently reuse — and overwrite — the keys of
// whatever portfolio happened to be open last.
var ALL_POSITIONS_CTX = '__all__';
// A pinned set appears in the portfolio switcher as a view of its own. The flag
// lives on the set, so it travels to the other devices with everything else.
function isSetPinned(setId) {
  var sets = getPositionSets(ALL_POSITIONS_CTX);
  for (var i = 0; i < sets.length; i++) if (sets[i].id === setId) return !!sets[i].pinned;
  return false;
}
function getPinnedSets() {
  return getPositionSets(ALL_POSITIONS_CTX).filter(function(s) { return s.pinned; });
}
// Positions a pinned set shows: the All Positions union, kept to the set's
// tickers. Sold lots and archives are excluded there already.
function getSetContextPositions(setId) {
  var wanted = {};
  if (focusTicker) {
    // Transient single-ticker view — no stored set behind it.
    wanted[focusTicker] = true;
  } else {
    var sets = getPositionSets(ALL_POSITIONS_CTX);
    var set = null;
    for (var i = 0; i < sets.length; i++) if (sets[i].id === setId) set = sets[i];
    if (!set) return [];
    (set.tickers || []).forEach(function(t) { wanted[t] = true; });
  }
  var out = [];
  Object.keys(portfolios).forEach(function(pid) {
    var p = portfolios[pid];
    if (!p || p.archive || p.foreign) return;
    (p.positions || []).forEach(function(pos) {
      if (pos.sold || !wanted[pos.ticker]) return;
      out.push(pos);
    });
  });
  return out;
}

// A pinned set opened from the switcher, or — arriving from a notification — a
// single ticker shown the same way. The transient one is deliberately not a
// stored set: it would otherwise appear in manage sets, ride along on the next
// save into the cloud, and need cleaning up if the app closed before the user
// dismissed it.
var currentSetId = null;
var focusTicker = null;
function isSetContext() {
  return (!!currentSetId || !!focusTicker) && isAllPositions();
}
function isFocusContext() {
  return !!focusTicker && isAllPositions();
}

// Positions of one portfolio as the current context sees them. The
// cross-portfolio views walk portfolios directly instead of using the context
// helpers, so a pinned set has to narrow them here or it would have no effect.
function ctxPortfolioPositions(pid) {
  // Foreign portfolios never feed a cross-portfolio view.
  if (isForeignPortfolio(portfolios[pid])) return [];
  var list = (portfolios[pid] && portfolios[pid].positions) || [];
  if (!isSetContext()) return list;
  var wanted = {};
  if (focusTicker) {
    wanted[focusTicker] = true;
  } else {
    var sets = getPositionSets(ALL_POSITIONS_CTX);
    var set = null;
    for (var i = 0; i < sets.length; i++) if (sets[i].id === currentSetId) set = sets[i];
    if (!set) return list;
    (set.tickers || []).forEach(function(t) { wanted[t] = true; });
  }
  return list.filter(function(pos) { return wanted[pos.ticker]; });
}

// Context key for per-view selections (chart set, fundamentals set, sets list).
// An open pinned set shares the ALL POSITIONS key: it's a subset of it and
// reuses its views, so their chart/fundamentals selections are the same one.
// A portfolio someone else owns: tracked here, but never part of my totals.
// Archives can be foreign too — the flag is independent of the others.
function isForeignPortfolio(p) {
  return !!(p && p.foreign);
}
// Whether a portfolio feeds the cross-portfolio aggregates (summary, All
// Positions, global sets). Archives and watchlists are excluded where each
// caller already decides; foreign ones are excluded everywhere.
function countsTowardTotals(p) {
  return !!p && !p.archive && !p.foreign;
}

function getSelCtx() {
  return isAllPositions() ? ALL_POSITIONS_CTX : currentPortfolioId;
}
function getPositionSets(ctx) {
  var c = ctx || getSelCtx();
  var list;
  if (c === ALL_POSITIONS_CTX) list = allPositionSets || [];
  else { var p = portfolios[c]; list = (p && p.positionSets) ? p.positionSets : []; }
  // Sorted copy (A-Z by name) — storage order is left untouched; callers that
  // mutate work by id, so reordering here is safe.
  return list.slice().sort(function(a, b) {
    return (a.name || '').localeCompare(b.name || '');
  });
}
function getChartSelectedSet() {
  // Returns 'portfolio' | setId | null
  try {
    var v = localStorage.getItem('pt_chart_set_' + getSelCtx());
    if (v) return v;
  } catch(e) {}
  // All Positions has no single-portfolio total, so it has no 'portfolio'
  // option — same as a watchlist: a set must be chosen.
  return isAllPositions() ? null : 'portfolio';
}
function setChartSelectedSet(v) {
  try { localStorage.setItem('pt_chart_set_' + getSelCtx(), v); } catch(e) {}
}
function getFundamentalsSelectedSet() {
  try {
    var v = localStorage.getItem('pt_fund_set_' + getSelCtx());
    if (v) return v;
  } catch(e) {}
  return null; // default for fundamentals: no selection
}
function setFundamentalsSelectedSet(v) {
  try {
    if (v == null) localStorage.removeItem('pt_fund_set_' + getSelCtx());
    else localStorage.setItem('pt_fund_set_' + getSelCtx(), v);
  } catch(e) {}
}

// (pad2: zero-padded number, used by date formatting)
function pad2(n) { return n < 10 ? '0' + n : '' + n; }



// --- Chart history cache ---
// Key: chart_hist_{ticker}_{range}, Value: { date, points }
// Expires daily - stale entries purged on each write




var HIST_MODES = ['5d','1mo','3mo','6mo','1y','5y'];

function closeModeLabel(mode) {
  var map = { 'prev': 'PREV.CLOSE', 'reg': 'REG.PRICE', '5d': '5D', '1mo': '1M', '3mo': '3M', '6mo': '6M', '1y': '1Y', '5y': '5Y' };
  return map[mode] || mode.toUpperCase();
}

// ── Chart selection & cache-point helpers ───────────────────────
// Which tickers/set the chart shows, and point bucketing/keys. Pure data.
function getChartSelKey() {
  return 'pt_chart_sel_' + getSelCtx();
}
function getChartSelection() {
  // Returns array of tickers for the currently selected set, or [] if no set
  // selected. 'portfolio' is handled separately (returns all unique tickers).
  var sel = getChartSelectedSet();
  if (sel === 'portfolio') return getChartUniqueTickers();
  // The id came from the selection key, which is scoped by getSelCtx() — look
  // it up in that same context rather than relying on the default matching.
  var set = getPositionSets(getSelCtx()).find(function(s) { return s.id === sel; });
  if (!set) return [];
  // Filter to tickers actually present in current portfolio
  var allTickers = getChartUniqueTickers();
  return set.tickers.filter(function(t) { return allTickers.indexOf(t) !== -1; });
}
// Positions the chart draws from, per context. For a regular portfolio that's
// the open portfolio's lots; for ALL POSITIONS it's the union across every
// non-archive portfolio (watchlist included, sold lots excluded) — the same set
// the All Positions views list. No type restriction: charting an index next to
// your holdings is a legitimate comparison.
// Positions the All Positions P&L draws from: every active regular portfolio
// (no watchlist, no archive), equity/ETF only, sold lots included (rendered like
// a portfolio would; their move/sell/archive actions are hidden in this view).
// Distinct from getChartContextPositions, which spans watchlist and all types.
function getMainContextPositions() {
  if (isSetContext()) {
    return getSetContextPositions(currentSetId).filter(function(pos) {
      return isRealSecurity(pos) && pos.qty !== 0;
    });
  }
  if (!isAllPositions()) return positions || [];
  var out = [];
  Object.keys(portfolios).forEach(function(pid) {
    var p = portfolios[pid];
    if (!p || p.archive || p.watchlist || p.foreign) return;
    (p.positions || []).forEach(function(pos) {
      if (!isRealSecurity(pos)) return;
      if (pos.qty === 0) return; // observe-only lots (not bought) — no P&L
      out.push(pos);
    });
  });
  return out;
}

function getChartContextPositions() {
  // A pinned set narrows the same union to its own tickers.
  if (isSetContext()) return getSetContextPositions(currentSetId);
  if (!isAllPositions()) return positions || [];
  var out = [];
  Object.keys(portfolios).forEach(function(pid) {
    var p = portfolios[pid];
    if (!p || p.archive || p.foreign) return;
    (p.positions || []).forEach(function(pos) {
      if (pos.sold) return;
      out.push(pos);
    });
  });
  return out;
}
function getChartUniqueTickers() {
  var seen = {};
  var result = [];
  getChartContextPositions().forEach(function(p) {
    if (!seen[p.ticker]) { seen[p.ticker] = true; result.push(p.ticker); }
  });
  return result;
}
function saveChartSelection(tickers) {
  try { localStorage.setItem(getChartSelKey(), JSON.stringify(tickers)); } catch(e) {}
}
function pointKey(ts, range) {
  if (range === '1d') return Math.round(ts / 300) * 300 + ''; // 5-min bucket key
  return dateKey(ts);
}
function dateKey(ts) {
  var d = new Date(ts * 1000);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth()+1) + '-' + pad2(d.getUTCDate());
}
function getChartCurrentPrice(p) {
  return currentMode === 'reg' ? (getPositionRegularMarketPrice(p) || getPositionCurrent(p)) : getPositionCurrent(p);
}
function addTodayPoint(points, p) {
  if (!points || !points.length || !p) return points;
  var price = getChartCurrentPrice(p);
  if (!price) return points;
  var priceTs = p.priceTimestamp || Math.floor(Date.now() / 1000);
  var priceKey = dateKey(priceTs);
  var lastKey = dateKey(points[points.length - 1].t);
  if (lastKey === priceKey) return points;
  return points.concat([{ t: priceTs, c: price }]);
}

// ── Bonds / cash storage readers ──────────────────────────────
// Pure localStorage readers. The matching save* functions stay in index: they
// trigger cloudSave → UI status, so they are not part of the pure layer.
function getBondsDb() {
  try { return JSON.parse(localStorage.getItem('pt_bonds_db') || '[]'); } catch(e) { return []; }
}
function getBondPortfolios() {
  try { return JSON.parse(localStorage.getItem('pt_bond_portfolios') || '{}'); } catch(e) { return {}; }
}
function getCashPortfolios() {
  try { return JSON.parse(localStorage.getItem('pt_cash_portfolios') || '{}'); } catch(e) { return {}; }
}

// ── Misc utilities ──────────────────────────────────────────
// Pure helpers: currency validation, deposit math, stale checks, icon codepoint
// conversion, blink-class mapping, pnl class, fetch-with-timeout.
function validateCurrencyCode(code, callback) {
  if (code === 'USD') { callback(true); return; }
  var baseUrl = getApiKey() ? getApiKey().replace(/\/+$/, '') : '';
  var token = getToken();
  if (!baseUrl) { callback(true); return; } // no backend — skip validation
  var url = baseUrl + '/api/quote?ticker=' + encodeURIComponent(code + 'USD=X');
  var opts = token ? { headers: { 'X-API-Token': token } } : {};
  fetch(url, opts).then(function(r) { return r.json(); }).then(function(d) {
    callback(!!(d.price && d.price > 0));
  }).catch(function() { callback(false); });
}
// Coupons paid in (fromIso, toIso]: a coupon on the purchase day is the
// seller's, one on the sale day still ours. Coupon dates run back from
// maturity in steps of 12 / frequency months, each one computed from the
// maturity date itself and clamped to the month's length — a bond maturing
// on 31 Aug pays on 28/29 Feb and 31 Aug. (Stepping a Date back with setMonth
// drifts instead: 31 Feb rolls over to 3 Mar, and every earlier date stays 3
// days late.) Dates are compared as YYYY-MM-DD text, so time zones don't enter.
function bondCouponCount(bond, fromIso, toIso) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(bond.maturityDate || '');
  var from = String(fromIso || '').slice(0, 10), to = String(toIso || '').slice(0, 10);
  if (!m || !from || !to || !(bond.couponFrequency > 0)) return 0;
  var step = Math.round(12 / bond.couponFrequency);
  var base = +m[1] * 12 + (+m[2] - 1), day = +m[3];
  var count = 0;
  for (var k = 0; k < 2400; k++) {
    var t = base - k * step, y = Math.floor(t / 12), mo = t - y * 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    var date = y + '-' + pad2(mo + 1) + '-' + pad2(Math.min(day, last));
    if (date <= from) break;
    if (date <= to) count++;
  }
  return count;
}

// A bond lot's result, in the bond's currency, held to its end — the sale,
// or par at maturity: what was paid (dirty), the body P&L from that to the
// end, and the coupons paid in between. One place for every bond view, the
// realized summary and the holdings digest, so they all agree.
function bondLotResult(pos, bond) {
  var isSold = !!pos.sold;
  var dirtyPrice = pos.cleanPrice / 100 * bond.parValue + pos.accruedInterest;
  var endCleanPrice = isSold ? pos.sellCleanPrice : 100;
  var endAccruedInterest = isSold ? pos.sellAccruedInterest : 0;
  var endDate = isSold ? pos.sellDate : bond.maturityDate;
  var dirtyEnd = endCleanPrice / 100 * bond.parValue + endAccruedInterest;
  var count = bondCouponCount(bond, pos.purchaseDate, endDate);
  var couponPrice = bond.parValue * bond.nominalYield / bond.couponFrequency;
  return {
    value: pos.qty * dirtyPrice,
    body: (dirtyEnd - dirtyPrice) * pos.qty,
    coupon: couponPrice * count * pos.qty
  };
}

function calcDeposit(dep, currencyCode) {
  var termYears = dep.termMonths / 12;
  var rate = dep.rate / 100;
  var openDate = new Date(dep.openDate);
  var maturityDate = new Date(openDate);
  maturityDate.setMonth(maturityDate.getMonth() + dep.termMonths);
  var today = new Date(); today.setHours(0,0,0,0);
  var currSym = CURRENCY_SYMBOLS[currencyCode] || currencyCode;
  // Closed early: the term formula no longer applies — the profit is whatever
  // interest was actually received, and the yield runs to the close date.
  // isMatured covers both endings (by date or early), since every consumer
  // treats it as "closed".
  if (dep.closeDate) {
    var closeD = new Date(dep.closeDate);
    var cProfit = dep.closeInterest || 0;
    var cRet = dep.amount > 0 ? cProfit / dep.amount * 100 : null;
    var cDays = (closeD - openDate) / 86400000;
    var cYield = (cRet !== null && cDays > 0) ? cRet / cDays * 365 : null;
    return { profit: cProfit, ret: cRet, annYield: cYield, maturityDate: maturityDate, isMatured: true, isClosedEarly: true, closeDate: dep.closeDate, currSym: currSym };
  }
  var isMatured = maturityDate <= today;
  var profit, annYield;
  if (dep.depositType === 'compounded') {
    var freq = dep.freqPerYear || 12;
    profit = dep.amount * (Math.pow(1 + rate / freq, freq * termYears) - 1);
    annYield = (Math.pow(1 + rate / freq, freq) - 1) * 100;
  } else {
    profit = dep.amount * rate * termYears;
    annYield = dep.rate;
  }
  var ret = dep.amount > 0 ? profit / dep.amount * 100 : null;
  return { profit: profit, ret: ret, annYield: annYield, maturityDate: maturityDate, isMatured: isMatured, isClosedEarly: false, currSym: currSym };
}
function fetchWithTimeout(url, opts, ms) {
  ms = ms || 10000;
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timer = null;
  var fetchOpts = controller ? Object.assign({}, opts, { signal: controller.signal }) : opts;
  var p = fetch(url, fetchOpts).then(function(r) { clearTimeout(timer); return r.json(); });
  if (controller) {
    timer = setTimeout(function() { controller.abort(); }, ms);
  }
  return p;
}
// Parse "2600 FE0F" → "☀️". Returns null on invalid hex (caller treats as error).
// Empty string input returns ''.
function iconsCodeToSymbol(code) {
  if (code == null) return '';
  var trimmed = String(code).trim();
  if (!trimmed) return '';
  var parts = trimmed.split(/\s+/);
  var chars = [];
  for (var i = 0; i < parts.length; i++) {
    if (!/^[0-9A-Fa-f]{1,6}$/.test(parts[i])) return null;
    var n = parseInt(parts[i], 16);
    if (isNaN(n) || n < 0 || n > 0x10FFFF) return null;
    try { chars.push(String.fromCodePoint(n)); } catch (e) { return null; }
  }
  return chars.join('');
}
// "☀️" → "2600 FE0F"
function iconsSymbolToCode(symbol) {
  if (!symbol) return '';
  var codes = [];
  for (var i = 0; i < symbol.length; ) {
    var cp = symbol.codePointAt(i);
    codes.push(cp.toString(16).toUpperCase());
    i += cp > 0xFFFF ? 2 : 1;
  }
  return codes.join(' ');
}
function isPortfolioStale(pid) {
  var port = portfolios[pid];
  if (!port || port.archive) return false;
  var poss = port.positions || [];
  for (var i = 0; i < poss.length; i++) {
    if (poss[i].sold) continue;
    if (isPriceStale(poss[i].ticker)) return true;
  }
  return false;
}
function activeTickerCount(p) {
  var seen = {};
  (p.positions || []).forEach(function(pos) {
    // For watchlist/index: count all (they have qty=0 by design)
    // For archive: count all (they're all sold but that's the point)
    // For regular: only active (not sold, qty>0)
    var count = p.watchlist || p.archive ? true : (!pos.sold && pos.qty > 0);
    if (count) seen[pos.ticker] = true;
  });
  return Object.keys(seen).length;
}
function getMarketIcons() {
  try {
    var raw = localStorage.getItem(MARKET_ICONS_STORAGE_KEY);
    if (!raw) return Object.assign({}, MARKET_ICONS_DEFAULTS);
    var parsed = JSON.parse(raw);
    return Object.assign({}, MARKET_ICONS_DEFAULTS, parsed);
  } catch (e) { return Object.assign({}, MARKET_ICONS_DEFAULTS); }
}
function setMarketIcons(icons) {
  try { localStorage.setItem(MARKET_ICONS_STORAGE_KEY, JSON.stringify(icons)); } catch (e) {}
}
// Map (alert count, user's base) → CSS class. Returns null if n < 2 (no blink).
// Progression: starts at user's base level, advances one level per extra alert, clamps at 'fast'.
function blinkClassForCount(n) {
  if (n < 2) return null;
  var base = getBlinkPref();
  var startIdx = BLINK_LEVELS.indexOf(base);
  if (startIdx < 0) startIdx = 1;
  var idx = Math.min(BLINK_LEVELS.length - 1, startIdx + (n - 2));
  return 'alert-blink-' + BLINK_LEVELS[idx];
}
// Color for a triggered alert based on its condition direction.
// '>' (price crossed above) → warm yellow.
// '<' (price crossed below) → sky blue.
function alertColorForCond(cond) {
  return cond === '<' ? '#5bd1f6' : '#f6c15b';
}
function getCloseForMode(p) {
  if (HIST_MODES.indexOf(closeMode) !== -1) return getHistoricalClose(p.ticker, closeMode);
  return closeMode === 'prev' ? (getPositionPreviousClose(p) || getPositionRegularMarketPrice(p) || null) : (getPositionRegularMarketPrice(p) || null);
}
function escapeCustomizeIconsAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function cls(n) {
  if (n === null || n === undefined || isNaN(n)) return 'muted';
  return n >= 0 ? 'pos' : 'neg';
}
function isPriceStale(ticker)    { return !!staleTickers[ticker]; }
function getBlinkPref()      { try { return localStorage.getItem('pt_blink_period') || 'slow'; } catch(e) { return 'slow'; } }
