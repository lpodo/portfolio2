# Portfolio Terminal 2

A portfolio tracker for holdings spread across brokers, currencies and asset classes: equities, bonds, deposits and cash in one app, with live prices from exchanges worldwide and cross-device sync. Installs as a PWA on Android and iOS.

## Highlights

- **Four asset classes.** Equity portfolios and watchlists; bonds with a shared bond database, coupon maths and maturities; deposits in three payout modes; cash ledgers for everything else. Each with its own totals and cross-portfolio summary.
- **Realized results, not just projections.** The STOCKS and BONDS tabs show what a holding might return. The REALIZED tab reports what it actually did — closed positions frozen at their sale figures, with real profit rather than expected.
- **Multi-currency throughout.** Every position keeps its native currency; totals, weights and analytics convert through live FX rates into the portfolio's base currency.
- **Exchanges worldwide.** Quotes come from Yahoo Finance, so whatever it lists works — US, London, Xetra, Euronext, Hong Kong and beyond — and each instrument carries whatever currency it's quoted in. Pre- and post-market prices, a market-state icon on every row, and a trading-hours popover showing the exchange's sessions in both its timezone and yours.
- **Metadata on the ticker.** Classification, ISIN, notes and alerts belong to the security, so they're set once and apply everywhere it's held, across every portfolio and broker.
- **Cross-portfolio by design.** ALL POSITIONS unions every holding into a single table; global sets carve that union into named groups you can pin to the switcher and use like portfolios.
- **An analytics matrix.** Group by any of eight rubrics — category, region, sector, currency, instrument type, exchange, ISIN country, broker — and read each grouping as P&L, market, chart or weights.
- **Fundamentals side by side.** Compare analyst targets, ratings, quarterly growth and EPS across a set of tickers, with a six-tab overlay per ticker and an earnings calendar for the whole portfolio.
- **Alerts that arrive on their own.** Price thresholds are checked on a schedule by the server and delivered as push notifications while the app is closed.
- **Lot-level control.** Collapse duplicate tickers into one row, drill into per-broker subgroups, sell FIFO within a broker, or move and delete whole aggregations at once.
- **Yours end to end.** The backend is a worker you deploy yourself; cloud sync is optional, and with an encryption key set the stored data is an opaque blob.

## Overview

| | |
|---|---|
| **Frontend** | Static HTML/JS SPA (`index.html` + `core.js` + `fundamentals.js`), hostable on any static host that serves over HTTPS (GitHub Pages, Vercel, Cloudflare Pages, Netlify, etc.). Reference deployment: `lpodo.github.io/portfolio2` |
| **Backend** | A Cloudflare Worker, deployed per user — see [HOW-TO-DEPLOY-YOUR-OWN-WORKER.md](HOW-TO-DEPLOY-YOUR-OWN-WORKER.md) |
| **Repository** | `lpodo/portfolio2` |
| **App** | PWA — installable on Android/iOS as a home screen app |

The app is only the client half. It stores your portfolios and draws the interface, but every price, chart and lookup comes from a server — browsers can't reach Yahoo Finance directly, so a worker proxies those requests, and optionally holds your synced data and runs the scheduled alert checks and daily snapshots. There is no shared instance to sign up for: each user deploys their own copy from the `worker.js` file in this repository, which takes a few minutes.

## Table of Contents

- [Features](#features)
  - [Portfolios](#portfolios)
  - [Positions](#positions)
  - [Prices & P&L](#prices--pl)
  - [View Modes](#view-modes)
  - [Summary](#summary)
  - [All Positions](#all-positions)
  - [Global sets](#global-sets)
  - [Price Alerts](#price-alerts)
  - [Charts](#charts)
  - [Position sets](#position-sets)
  - [Fundamentals](#fundamentals)
  - [Calendar](#calendar)
  - [Analytics](#analytics)
  - [Expanded Row](#expanded-row)
  - [Bonds & Deposits](#bonds--deposits)
  - [Cash](#cash)
  - [CSV Position Import / Export](#csv-position-import--export)
  - [Backup & Restore](#backup--restore)
  - [Ticker Rename](#ticker-rename)
  - [Worker Request](#worker-request)
  - [Cloud Sync](#cloud-sync)
  - [Exchange Support](#exchange-support)
- [Technical Implementation](#technical-implementation)
  - [Architecture & Stack](#architecture--stack)
  - [Cloudflare Worker](#cloudflare-worker)
  - [Data Model](#data-model)
  - [Local Storage](#local-storage)
  - [Cloud Storage](#cloud-storage)
  - [Service Worker](#service-worker)
  - [Chart Data Pipeline](#chart-data-pipeline)
  - [Fundamentals Caching](#fundamentals-caching)

---

# Features

## Portfolios

### Managing portfolios

- Multiple portfolios — tap the name in the header to switch, add, rename, or delete.
- **Base currency per portfolio** — the currency all of the portfolio's totals, weights, and P&L are reported in. Individual positions keep their own native currency and are converted into it via live FX rates (see [Multi-currency portfolios](#multi-currency-portfolios)). Set at creation, editable via rename.
- **Position counts** in the portfolio switcher show unique active tickers only (excluding sold and qty=0). The ALL POSITIONS count shows globally unique tickers across all non-watchlist portfolios — a ticker held in multiple portfolios is counted once.

### Portfolio switcher tabs

The portfolio switcher has three tabs:

- **STOCKS** — regular equity portfolios, watchlists, then a cross-portfolio block: [ALL POSITIONS](#all-positions) with any pinned [global sets](#global-sets) listed under it, and finally Σ SUMMARY (portfolio-level totals).
- **BONDS** — bond and deposit portfolios, plus their Σ SUMMARY (see [Bonds & Deposits](#bonds--deposits)).
- **REALIZED** — realized portfolios for stocks, bonds and deposits, listed together and separated by dividers. Cash portfolios appear next, then two cross-portfolio meta-items: ALL POSITIONS (realized) and Σ SUMMARY.

### Multi-currency portfolios

Each position carries its own currency (from Yahoo Finance). ENTRY/CURRENT show the position currency symbol. Totals and weights are converted to the portfolio base currency via live FX rates (`EURUSD=X` etc.). When a rate can't be loaded, the last one this device saw is used, and a yellow line gives its time. If there never was one, everything that needs it shows a dash — totals and weights included — and a red line names the rate. This holds in every view and in the weights of a CSV export.

### Watchlist portfolios

Selected via the **WATCHLIST** radio button at creation. Designed for tracking indices, commodities, currencies, and any instruments without a held position (e.g. `^KS11`, `BZ=F`, `EURUSD=X`). Essentially a regular portfolio with qty/entry forced to 0 and some UI restrictions suited to its purpose:

- Add form hides qty/entry fields.
- View shows CLOSE / PRICE / Δ% / market state icon / NAME — sortable by TICKER and Δ%.
- ⋮ menu shows MARKET, ALERTS, CHART, and FUNDAMENTALS only (P&L, WEIGHTS, ANALYTICS hidden).
- CHART mode: positions-only (no portfolio value line); ticker selection works the same as regular portfolios.
- Appears at the top of the active portfolio list, separated by a divider.
- Excluded from Summary, Summary Market, Summary Chart, and Analytics.

### Foreign portfolios

Selected via the **FOREIGN** radio button at creation. An ordinary portfolio in every respect except one: it never counts toward your own totals. Excluded from Σ SUMMARY, ALL POSITIONS, global sets and Refresh All, it's listed under its own divider in the switcher. Meant for holdings that aren't yours to report — someone else's account you follow, or a portfolio you're only modelling. The flag is independent of the others, so a foreign portfolio can also be realized.

### Realized portfolios

Portfolios in the **REALIZED** tab hold closed positions and show their actual realized totals — by contrast with the STOCKS and BONDS tabs, which show projected/unrealized values. Three kinds — **stock**, **bond** and **deposit** — appear in the tab, listed separately, then cash portfolios at the bottom.

**Common properties:**

- No Refresh button — all positions are static (closed).
- Excluded from the main Σ SUMMARY and from Refresh All.
- Have a dedicated Σ SUMMARY at the bottom of the REALIZED tab. Same calculation as the main Summary — values in native currency, totals in USD with live FX conversion. Its ⋮ menu has **P&L** and **HISTORY** (see [P&L History](#pl-history)).

**Stocks:**

- Dropdown menu has P&L and WEIGHTS only (no MARKET, CHART, ANALYTICS, FUNDAMENTALS, ALERTS).
- Positions are created in sold status; SELL PRICE and SELL DATE are required on add.
- Populated either by adding sold positions directly, or by moving sold positions in via the ⊟ button.

**Bonds:**

- Show closed bond positions: sold bonds (with sell date, sell clean price, sell accrued interest) and matured bonds.
- Populated by moving sold or matured bonds in via **⊟ TO REALIZED** — they don't accept direct position add.

**Deposits:**

- Listed beneath the realized bonds, as on the BONDS tab.
- Show closed deposits: matured ones and those [closed early](#deposit-portfolios).
- Populated by moving closed deposits in via the ⊟ button, only into a realized deposit portfolio in the same currency — a deposit's amount is in its portfolio's currency, so moving it across currencies would change what the figure means.
- In the realized Σ SUMMARY they sit with the bonds: no body P&L, the whole profit in the COUPON INC column. Like coupons, that interest stays out of the grand total — it's recorded in a cash portfolio when received.

**Creating a realized portfolio:** switch to the REALIZED tab and use the add form. A **STOCKS / BONDS / DEPOSITS / CASH** radio selects the type.

**Closing an entire active portfolio (stocks only):** click ⊟ next to the portfolio name in the STOCKS tab. Only available when **all** positions are sold; the portfolio itself moves to the REALIZED tab.

## Positions

### Adding, editing, deleting

- Add position: ticker + qty (0 allowed) + entry price + current price (optional) + purchase date (defaults to today) + broker (current default pre-selected, see [Brokers](#brokers)) + **ISIN** (optional, 12 alphanumeric chars, uppercase-only, `US0378331005` format).
- Adding a position validates the ticker against Yahoo Finance — unknown tickers are rejected.
- Editing the ticker in the Add form clears any typed ISIN — a different ticker implies a different ISIN.
- Edit (✎) and delete (✕). ✎ opens the lot's ×1 window with its edit form already open (see [Aggregation detail modal](#aggregation-detail-modal)); a watchlist entry is edited the same way. The form covers the lot only — qty, prices, purchase date, sell date (for a sold lot), broker. Everything describing the security itself is edited from the [expanded row](#expanded-row) instead.

**qty=0** is allowed — used for watchlist candidates. P&L $ shows `—`, P&L % is calculated if entry > 0. Entry=0 is allowed only when qty=0 (pure price tracking). Excluded from WEIGHTS and Analytics totals. The **WL** box at the end of the QTY / ENTRY / CURRENT row in the Add form of a regular portfolio sets qty to 0 and locks it; an empty entry is stored as 0.

### Position Clipboard (Cut & Paste)

Deleting a position (✕) saves it to an in-memory clipboard (ticker, qty, entry, current). The ⧉ button next to the TICKER field in the Add form pastes the clipboard into the fields for editing before adding. This works as a **cut & paste** — useful for:

- Undoing an accidental deletion (paste back immediately).
- Moving a position to another portfolio (delete here, switch portfolio, paste there).

### Selling positions

Any position in a regular portfolio can be marked as sold via the **SELL** button in its [expanded row](#expanded-row):

- A modal dialog asks for the quantity to sell (default: full position), sell price (pre-filled with current price) and sell date (default today; not in the future, not before the purchase date).
- **Partial sell**: if quantity < position qty, the position is split into two records — the sold portion (marked `sold` with sell price) and the remainder (active, original entry price).
- The position is marked `sold` with the sell price locked as `current`.
- Sold positions are displayed in *italic* with reduced opacity and a ⊘ icon instead of market state.
- A sold lot's own figures are frozen at the sell price, but its ticker is still quoted on Refresh, so MARKET keeps showing what the instrument is doing now.
- Sold positions stay in the table but are totalled separately and take no weight (see [Prices & P&L](#prices--pl) and [WEIGHTS](#weights)).
- The sell price can be corrected via the edit (✎) button.
- Sorting by ticker: sold positions appear first among same-ticker entries.

A portfolio can be closed (⊟ button) only when **all** its positions are sold; it then moves to REALIZED.

### Moving positions

The ⇨ button moves any position to another active portfolio, preserving all fields including sold status. Available in both active and realized portfolios. Sold positions have an additional **⊟ button** that moves them directly to a chosen realized portfolio — available for sold positions in both active and realized portfolios.

### Brokers

Each position can be tagged with a **broker** — useful when the same ticker is held at multiple brokerages and needs to be tracked separately. Set on a position via the dropdown in the Add or ✎ Edit form; the list of brokers is a [dictionary](#dictionaries) like any other.

**Default broker:** one entry in the dictionary is marked with ● as the default: the broker a new lot starts with, in the Add form and in CSV import when the file has no `broker` column. Changing it doesn't touch lots already there. If none is marked, or the marked one is deleted, the first entry serves.

**No broker:** a lot may have none; it shows a dash, forms its own subgroup in the aggregation window and falls into `Other` in Analytics. Deleting a broker leaves its lots without one.

Brokers feed three downstream features:

- The **Expanded Row** metadata row shows BROKER alongside BUY DATE.
- The **Aggregation** detail modal groups positions by broker into subgroups, each with its own SELL form.
- The **Analytics** view has a `BROKER` rubric showing the portfolio breakdown by broker.

## Prices & P&L

- Price update: the **Refresh** button in the top bar (circular-arrows icon) fetches fresh prices for all positions in parallel.
- Sort by any column — persists across sessions.
- **P&L $** for full position: `(current - entry) × qty`
- **P&L %** per share: `(current - entry) / entry × 100`
- **Totals**: VALUE, P&L, RETURN over the lots still held; sold lots get their own dimmed **CLOSED VALUE** bar beneath, sale proceeds against cost. In a realized portfolio, where every lot is sold, there's a single bar.

**Market state indicator** (shown after P&L %):

- No icon — regular session (REGULAR)
- 🌤️ — pre-market (PRE)
- 🌙 — post-market (POST)
- ✦ — market closed (CLOSED)

Market state icons can be changed via Settings. Tapping the icon opens a **trading-hours** popover for that ticker — pre / regular / post session times shown both in the exchange's timezone and your local one, with the active period highlighted (fetched live from the worker's `/api/hours` endpoint).

## View Modes

Selected via the dropdown menu (sometimes referred to as the ⋮ menu).

### P&L

Default view with full position details.

### MARKET

Columns TICKER / CLOSE / CURRENT / Δ%; sortable by TICKER or Δ%. The Δ% column header cycles through three sort modes: Δ%↓ → Δ%↑ → |Δ%|↓ (absolute, biggest movers first) → reset. Market state icon included. The CLOSE and CURRENT column headers are clickable menus (shown in green) to control what each column displays:

- **CLOSE column**: `Prev.Close` (previousClose, default), `Reg.Price` (regularMarketPrice), or a historical period — **5D**, **1M**, **3M**, **6M**, **1Y**, **5Y**. Historical data is fetched from `/api/history` (shared with the Chart view cache) and loaded asynchronously on first use; subsequent opens use the daily cache. When a period is selected, Δ% shows performance over that period.
- **CURRENT column**: `Current` (current price including extended hours, default) or `Reg.Price` (regularMarketPrice).
- Δ% is always computed from the selected CLOSE vs the selected CURRENT values.
- Settings apply globally to all portfolios (regular, watchlist, summary) and persist across sessions.
- Sold lots stay in the table, but the totals bar beneath covers held lots only. The same holds for ALERTS and for ALL POSITIONS → MARKET.

### WEIGHTS

Columns TICKER / VALUE / WEIGHT %; sortable by any column. Sold lots are listed dimmed with no weight, and the total covers held lots only; sorting by weight puts them last.

The last column's header is a toggle, green like MARKET's column menus: **NAME** (default) or **GROUP**. In GROUP mode, tickers sharing a [group](#ticker-classification-fields) merge into one row — the group's name, the summed value and weight, and ×N in the TICKER column for the number of tickers in it. Useful when one theme is held through several instruments, such as three physical-gold ETFs. Tapping ×N opens the group's members in the same format as NAME mode, weights still as shares of the whole portfolio, with the group's total beneath. Tickers without a group are shown as before. The mode is remembered and shared by every WEIGHTS view, including ALL POSITIONS.

### Aggregation mode

Settings → **AGGREGATION** collapses duplicate tickers into single rows, in every portfolio, live and realized. On by default; the state persists across sessions. The Weight view follows the same mode.

Aggregation rules:

- Active positions (qty>0, not sold): grouped by ticker, qty summed, entry price weighted-averaged.
- Sold positions: grouped by ticker separately, both entry and sell price weighted-averaged.
- qty=0 watchlist candidates: always shown individually, not aggregated.

Source positions are unchanged — aggregation is display-only.

**Row buttons.** Every P&L row carries ⇨ MOVE, ✎ EDIT and ✕ DELETE. On an aggregated row they act on the group: ⇨ moves *all* its positions to another portfolio, ✕ deletes them all (the confirmation shows the count), and ✎ opens the [aggregation detail modal](#aggregation-detail-modal), where each lot is edited on its own. Selling and the lot breakdown are in the [expanded row](#expanded-row).

#### Aggregation detail modal

**×N** in the [expanded row](#expanded-row) opens a modal listing the individual positions making up the aggregation, grouped by **broker** into subgroups — to look, edit and delete. A single row's ×1 opens the same modal with just that lot. **SELL** beside it opens the same modal titled `SELL {ticker}`, with a SELL button in each subgroup. Each subgroup is self-contained:

- Subgroup header: `BROKER {name}` on the left; in the SELL modal, a **SELL** button on the right.
- Column headers: QTY · ENTRY · CURRENT (or SOLD for sold aggregations) · P&L · % · BUY DATE, plus SELL DATE for sold aggregations.
- Position rows sorted by purchase date ascending (FIFO), then by id as tiebreaker. Each row carries ✎ and ✕ for editing or deleting that individual lot without leaving the modal. ✎ opens the lot's form under its subgroup — QTY, ENTRY, CURRENT (SOLD for a sold lot, its sale price), BROKER, BUY DATE and, for a sold lot, SELL DATE; while it's open the other lots' buttons and SELL are hidden. CURRENT is the ticker's price, shared by all its active lots.
- A subtotal row appears only if the subgroup has more than one position; with a single position the subtotal is suppressed as redundant.

Lots without a broker form the last subgroup, under a dash.

**Per-broker SELL form (SELL modal only):** clicking the subgroup's SELL button reveals an inline form asking QTY (max = subgroup quantity), SELL PRICE and SELL DATE — the date has to clear the purchase date of every lot the sale closes. The sell is applied FIFO within the subgroup — the oldest positions are sold first; partial sells split the boundary position as in single-position sells. Positions in other broker subgroups are untouched.

In [ALL POSITIONS](#all-positions), live or realized, the modal covers the ticker across every portfolio and is read-only.

**Missing-date warning:** if any position in the aggregation lacks `purchaseDate`, a small `⚠` notice is shown below the table noting how many — these are treated as the oldest in FIFO order.

### Filters

A global, persistent filter narrows the set of positions shown across every view at once. Toggle it via the **funnel icon** in the app's top bar (next to Refresh). The icon appears everywhere the filter applies — every view except watchlists and the active BONDS tab. It's highlighted when a filter is active, dim otherwise. Tapping it opens the filter modal.

Four conditions are available, combined with AND:

- **PURCHASE DATE FROM** — keeps only positions bought on or after the given date. (Positions with no entry price or no purchase date are excluded by this condition.)
- **SELL DATE FROM** — keeps only lots sold on or after the given date. It's about sales: unsold positions, and sold lots with no recorded date, are excluded.
- **BROKER** — keeps only positions at the selected broker; **— any —** switches the condition off, **— none —** keeps the lots without a broker. (qty=0 watchlist candidates are excluded by this condition, since broker is meaningless for them.)
- **SET** — keeps only positions whose ticker is in the chosen [global set](#global-sets). **— not applied —** switches the condition off.

**APPLY** saves the filter; **RESET** clears it. The filter persists in localStorage (`pt_filter`) across sessions.

Scope of the filter:

- **Stock portfolios**, realized included — the filter applies. Watchlists ignore it.
- **Realized bond and deposit portfolios, and cash portfolios** — SELL DATE FROM applies, by each item's end date (below); the other conditions describe stock lots and don't. Active bond and deposit portfolios aren't filtered.
- **Cross-portfolio views** (ALL POSITIONS, Σ SUMMARY) — both the active and the realized ones apply it. In the realized Σ SUMMARY every condition narrows the stock section; SELL DATE FROM also reaches the other sections by each item's end date — a bond's sale or maturity, a deposit's early close or term end, a cash entry's own date. So a SELL DATE FROM gives the period's realized result across the whole summary, grand total included.
- **What you see is what you act on:** the filter is the single choke point for both display *and* operations — aggregation, bulk move, bulk delete, and totals all operate on the filtered set, so you can't accidentally act on hidden positions.

## Summary

Selected from the portfolio switcher (**Σ SUMMARY** at the bottom of the STOCKS, BONDS, or REALIZED tab). Portfolio-level cross-portfolio view: each row is a portfolio, with totals computed across the portfolios in scope. Refresh on Summary updates all portfolios in scope.

The ⋮ dropdown menu shows four views:

- **P&L** (default) — NAME / VALUE (in native currency) / P&L / RETURN / SHARE%. Sold lots are split into a separate `(closed)` row for the portfolio, valued at their sale proceeds and carrying no weight; they're totalled in their own **TOTAL CLOSED** bar beneath the main one. Totals are in USD with live FX conversion. Clicking a portfolio name switches to it.
- **MARKET** — per-portfolio aggregates: PORTFOLIO / [close] / [current] / Δ / Δ%. Uses the same CLOSE/CURRENT mode menus as the regular MARKET view (including historical periods 5D/1M/3M/6M/1Y/5Y); the value in each row is the portfolio's total at the chosen price, over its held lots only, so the rows add up to the totals bar.
- **CHART** — see [Summary Chart](#summary-chart) — TOTAL or BY PORTFOLIO modes.
- **HISTORY** — the recorded P&L of all stocks, day by day — see [P&L History](#pl-history).

## All Positions

A cross-portfolio view at the **position** level — the union of positions from all stock (or all realized) portfolios, deduplicated by ticker, rendered as a single table. Selected from the portfolio switcher (**ALL POSITIONS** meta-item):

- In the **STOCKS** tab — collects positions from all regular equity portfolios and watchlists.
- In the **REALIZED** tab — collects sold positions from all stock realized portfolios.

The ⋮ dropdown offers, in the STOCKS context: **P&L**, **MARKET** (default), **ALERTS**, **WEIGHTS**, **CHART**, **FUNDAMENTALS**, **CALENDAR**, **ANALYTICS**. In REALIZED only **P&L**, **WEIGHTS**, and **ANALYTICS** apply.

- **P&L** — the standard P&L table over the whole union.
- **MARKET** — same columns and CLOSE/CURRENT menus as the regular [MARKET](#market) view. Default sort: Δ% absolute descending (biggest movers first).
- **ALERTS** — MARKET filtered to positions whose ticker has at least one alert. See [ALERTS view](#alerts-view).
- **WEIGHTS** (realized default) — TICKER / VALUE (native, dimmed) / VALUE (\$) / WEIGHT % / NAME, sortable; the NAME header toggles [GROUP mode](#weights) as in a portfolio.
- **CHART / FUNDAMENTALS** — same as the per-portfolio [Chart](#charts) and [Fundamentals](#fundamentals) views, over the union's tickers.
- **ANALYTICS** — same two-dropdown layout as the per-portfolio [Analytics](#analytics), aggregated across the union.

## Global sets

A **global set** is a named group of tickers spanning every portfolio — "the AI basket", "things I'm watching this quarter" — independent of how those holdings are split across accounts.

**A set is a subset of [ALL POSITIONS](#all-positions) and behaves exactly like it.** It takes the same union of positions and narrows it to the set's tickers; everything else is identical — the same views (P&L, MARKET, ALERTS, WEIGHTS, CHART, FUNDAMENTALS, CALENDAR, ANALYTICS), the same totals in USD, the same position count of unique held tickers. Nothing about a set is portfolio-like: it doesn't hold anything, it selects.

**In the switcher.** The **＋** button on the ALL POSITIONS row opens the sets window: tapping a name opens that set as a view, pinned or not, and the buttons pin it, show its tickers, edit or delete it. The edit form's ticker list has a filter box, and anything already ticked stays ticked while hidden, so a long set can be assembled in several passes. A **pinned** set is listed directly beneath ALL POSITIONS in the same block, with its own count and its own pin / ✎ / ✕ controls — so the block reads as "the whole union, then the slices of it you use often". Both live in the STOCKS tab; the realized ALL POSITIONS has no sets.

An open set is editable in place: each row's last column carries a grey ✕ that drops that ticker from the set (the position itself is untouched, so no confirmation), and a bar under the table shows the set's name with a ✎ opening its edit form directly and an export of what's on screen.

Sets are also used in two other places:

- The [Chart](#charts) and [Fundamentals](#fundamentals) set pickers, both per-portfolio and in ALL POSITIONS.
- The [filter](#filters)'s **SET** condition, which narrows any filtered view to a set's tickers. It opens the same sets window; there tapping a name picks the set for the filter.

Stored in localStorage (`pt_all_sets`) and cloud-synced, so pinned sets and their membership follow you across devices. Deleting a set that's currently open falls back to plain ALL POSITIONS.

## Price Alerts

Each **ticker** can have one or more price alerts. Alerts live in a registry keyed by ticker, so the same ticker held in multiple portfolios, brokers, or watchlists shares one alert set. Alerts are checked on every price refresh and shown across all market-style views.

An alert set persists while the ticker has any position outside a realized portfolio — including a sold lot, since you may buy back. Once only realized copies remain (or none at all), the ticker's alerts are dropped automatically, together with its flag and note. Realized portfolios don't keep them alive.

### Setting alerts

Alerts are managed entirely from the **expanded row** — tap a ticker to expand, then use the inline ALERTS row:

- Click the `>` / `<` toggle to select the condition (tap to switch in place).
- Enter a price value.
- Click `+`.

Existing alerts appear on the same row, each with a ✕ to delete it. Since alerts are keyed by ticker, the same set shows up on every position of that ticker — including aggregated rows, where the controls work identically.

### Triggering

On every price refresh, each alert is re-evaluated:

- `>` — triggers when `current price > alert value`
- `<` — triggers when `current price < alert value`

### Indicators

A colored dot `●` appears after the ticker name when any alert on that ticker is triggered. The color depends on the direction of the triggered alert:

- Yellow `●` — at least one `>` alert is triggered (price crossed above target).
- Sky-blue `●` — at least one `<` alert is triggered (price crossed below target).
- Both dots appear (sky-blue first, then yellow) when alerts of both directions are triggered.

When **multiple** alerts in the same direction are triggered for a ticker, the corresponding dot **blinks** — a single triggered alert renders as a solid dot. The blink speed progresses with the number of triggered alerts: 2 alerts blink at the user's base period, 3+ alerts step one level faster per extra alert, clamped at the fastest level. The base period (slow / med / fast) is configurable in Settings → **APPEARANCE**.

Each color is shown at most once per ticker, regardless of how many alerts in that direction have triggered. The dots are visible in all views that show tickers: P&L, MARKET, WEIGHTS, ALERTS, and the ALL POSITIONS views.

### ALERTS view

Available via ⋮ menu → **ALERTS** for individual portfolios, watchlists, and the ALL POSITIONS meta-view. Not available for realized portfolios or Summary.

Structurally a [MARKET](#market) view filtered to positions whose ticker has at least one alert set (sold positions excluded). Inherits everything from MARKET: column layout, the CLOSE/CURRENT mode menus, the Δ% sort cycle, the per-row expand. The difference is purely scope — the rows are the positions you're actively watching.

The default sort on entry depends on context:

- **Individual portfolio / watchlist**: portfolio order (matches MARKET's default).
- **ALL POSITIONS → ALERTS**: |Δ%| descending — biggest movers among alerted positions first.

Source of rows:

- **Individual portfolio**: positions from the current portfolio.
- **ALL POSITIONS → ALERTS**: positions with alerts collected from all stock portfolios and watchlists, deduplicated by ticker.

Empty state: `NO ALERTS SET`.

### Server-side checks & push notifications

Alerts are also evaluated on the server, so a crossing is caught while the app is closed. The worker runs on a cron schedule, reads each user's alerts from KV, fetches quotes, and sends a Web Push notification when something crosses. Configured in Settings → **PUSH NOTIFICATIONS**:

- **Enable** — asks for browser notification permission and registers this device's push subscription with the worker. Several devices can be subscribed at once; each gets every notification.
- **Every** — how often the watched tickers are checked.
- **From / To** — the daily window checks run in, in your timezone (so overnight windows work).
- **Movers** — optional periodic digest of the biggest moves among the watched tickers, ranked by absolute change regardless of direction. Its interval can't be shorter than the check interval.

Notifications fire on **transitions**, not on state: you're told when an alert starts holding and again when it stops, and an alert that keeps holding stays quiet in between. Multiple thresholds crossing on the same ticker in the same direction are grouped into a single notification. Tapping one opens the cross-portfolio ALERTS view — narrowed to the ticker it was about, transiently, the way a pinned set is — rather than wherever the app was last left.

Because the number of quotes a single worker invocation can fetch is capped, a large watchlist is covered a slice at a time, walking a rotating cursor across ticks until the whole list is done for that interval — so alerts stay accurate but a given ticker may be checked a little later within its window. Dead subscriptions (uninstalled apps, reset browsers) are pruned automatically when a send comes back gone.

Alerts are stored on the server in plaintext under a separate KV key, so the scheduled job can read them — unlike the main portfolio blob, which stays [encrypted](#encryption) if you've set an ENC KEY. Only alert thresholds and push subscriptions live there; positions, quantities and prices don't.

## Charts

Available via dropdown menu → CHART for individual portfolios and Summary.

**Controls:** 7 range buttons — **1D · 5D · 1M · 3M · 6M · 1Y · 5Y**. The button next to them shows what's plotted and opens the [position sets](#position-sets) window to change it: **PORTFOLIO** (default) or a set. Watchlists and ALL POSITIONS have sets only. For the Summary chart, the dropdown selects **TOTAL** or **BY PORTFOLIO**.

**Range notes:** 1D is blocked in PORTFOLIO mode and in the Summary chart (with an explanatory message) — it only works when a set is selected.

**Force reload:** A ↻ button at the end of the chart legend clears the history cache for the current tickers and range, refreshes all position prices, then redraws the chart — one tap for a fully up-to-date view.

### Portfolio Chart — PORTFOLIO mode

Single line showing total portfolio value over time in base currency. Active positions only (sold and qty=0 excluded).

### Portfolio Chart — position set mode

Normalized % lines for the tickers in the selected set (deduplicated — if the same ticker appears multiple times, one line is shown). Each line starts at 0% on the first available date. Color-coded with a legend showing the final % change. An empty set (no tickers in the current portfolio) shows "No positions in this set"; on a watchlist with no sets defined, the placeholder reads "Create a set to view the chart".

### Summary Chart

In Summary, the dropdown menu → CHART shows two modes selectable via a green dropdown button:

- **TOTAL** — single line showing the combined value of all active portfolios in USD with FX conversion.
- **BY PORTFOLIO** — one normalized line per portfolio starting at 0%, each calculated in its own base currency (no USD conversion, so FX effects don't distort relative stock performance). Color-coded with a legend showing the final % change.

### P&L History

Menu → **HISTORY** in both Σ SUMMARY (stocks) and the realized Σ SUMMARY — the same chart in both. It plots the [daily snapshots](#daily-snapshots) the worker records after each New York close, in USD. Three modes, chosen on the right:

- **STOCKS** — realized stock P&L as an area from zero; the line is total stock P&L, realized + unrealized. The gap between line and area is the unrealized part.
- **ALL** — the realized summary's GRAND TOTAL as a stack: realized stocks, then BONDS & CASH (bonds' BODY P&L plus CASH NET) as one area. The line adds unrealized stocks on top. Positive layers stack up from zero, negative ones down.
- **UNREALIZED** — unrealized stock P&L alone, as a line.

The line is green, and red where unrealized P&L is negative — below the stack in STOCKS and ALL, below zero in UNREALIZED — changing colour exactly at the crossing.

Ranges **1M · 3M · 6M · 1Y · MAX**; mode and range are remembered (STOCKS and MAX by default). The legend gives the latest day's figures for the mode, its date, and ↻ to reload. Snapshots cover all stocks, so the filter doesn't apply. The history is fetched from the worker and kept for ten minutes; if the worker can't be reached, the last copy loaded on this device is shown. Requires Cloudflare KV and `WORKER_ENC_KEY` on the worker.

## Position sets

A portfolio can have any number of **position sets** — named subsets of its own tickers, used by that portfolio's Chart and Fundamentals views. (Sets that span portfolios and can be pinned to the switcher are [global sets](#global-sets); these are the portfolio-local counterpart.) Each set has a name (uppercase, free text) and a list of tickers picked from the portfolio. Sets are stored as part of the portfolio JSON (`positionSets`) and synced to the cloud alongside everything else; tickers are tracked by symbol, so re-adding a deleted position keeps it in any set it belonged to.

The set button in Chart and Fundamentals opens one window for choosing and managing sets. Tapping a name selects it and closes the window; the current choice is green. The currently shown set is remembered per portfolio in localStorage (`pt_chart_set_{portfolioId}` for Chart, `pt_fund_set_{portfolioId}` for Fundamentals) and persists across reloads. If a previously-selected set is deleted, the next render falls back to the default (PORTFOLIO for Chart, none for Fundamentals).

**Managing sets:** each set in the window has an eye (shows its tickers), ✎ (edit name and tickers) and ✕ (delete, with confirmation); **+ NEW SET** is below the list. Creating or editing opens an inline form with a name input and a checkbox list of all tickers in the portfolio, with **ALL** / **NONE** shortcuts; while it's open, the rest of the window waits for SAVE or CANCEL. Saving stores the set in the portfolio JSON; a new set isn't selected automatically. The ✎ under the chart and under the fundamentals table opens the shown set's form directly.

A set with zero tickers can be saved — it simply renders as the corresponding empty placeholder in the views.

## Fundamentals

Available via dropdown menu → FUNDAMENTALS for individual portfolios and watchlists. Not available for realized portfolios.

A comparative table across selected tickers with four subviews switchable via tabs:

- **Targets** — current price, analyst price targets (mean and rolling average over a 30d/100d window) with upside %, and P/E. The current-price column and the target window are switchable via dropdowns in the column headers.
- **Ratings** — analyst recommendation breakdown (strong buy / buy / hold / sell / strong sell).
- **Earnings** — quarter-over-quarter growth of revenue and net income over the last 3 quarters, sign-colored.
- **EPS** — actual EPS per quarter.

On entering the view, state is always reset to defaults: **Targets** tab, **Current** price, **30d** window.

### Set selection

Use the picker dropdown in the upper right to choose which [position set](#position-sets) to compare. Default: nothing selected — the view shows the placeholder `NO SET SELECTED`. If the chosen set has no tickers in the current portfolio, the placeholder becomes `NO POSITIONS IN THIS SET`; if the set's tickers are all non-equity (see below), it shows `NO EQUITY POSITIONS IN THIS SET`.

The current selection is remembered per portfolio in localStorage (`pt_fund_set_{portfolioId}`) and persists across reloads.

### Non-equity filtering

Fundamentals data is meaningful only for individual stocks. Other instrument types (ETFs, indices, mutual funds, currencies, etc.) are filtered out of the comparative table — the worker tags every quote with an `instrumentType` field (sourced from Yahoo's `meta.instrumentType`), and only `EQUITY` rows are included. The number of skipped tickers is shown below the table, e.g. `2 non-equity tickers (ETF / index / etc.) skipped`.

### Row expansion

Tap a ticker in any of the four tabs to toggle a minimal sub-row beneath it, holding a single `›` button that opens the full **More** overlay (the same overlay reached from the main [Expanded Row](#expanded-row)). Nothing else is repeated here: the fundamentals data is already inline in the comparison table above.

### Rendering behavior

When valid cached data exists for the selected tickers, tables render instantly. For any ticker without cache, the corresponding row shows `…` and a single fetch to the worker is triggered asynchronously; the view repaints itself when data arrives. Requests are deduplicated — two parallel fetches for the same ticker cannot start. ETFs and other instruments without earnings/targets are cached as `null`, so they aren't refetched on every open.

## Calendar

Available via dropdown menu → CALENDAR for individual portfolios and the ALL POSITIONS view. Lists the upcoming (and recent) earnings dates for the equity positions in scope, grouped by date and sorted chronologically, with each date's tickers listed alongside; past dates are dimmed. Dates are read from the shared earnings cache (same source as the Fundamentals view), so tickers already loaded appear instantly while any missing ones fetch in the background and fill in. Non-equity instruments are skipped; tickers with no scheduled date are noted separately.

## Analytics

Available via dropdown menu → ANALYTICS for individual portfolios and the ALL POSITIONS meta-view (both stock and realized contexts).

Two dropdowns at the top of the view drive what's shown:

- **Rubric** (left): **CATEGORY** / **REGION** / **SECTOR** / **CURRENCY** / **TYPE** / **EXCHANGE** / **ISIN** / **BROKER**. Determines how positions are grouped. Positions with qty=0 are excluded from all rubrics. Positions without a value in the selected field fall into a fallback bucket described per-rubric below.
- **Subview** (right): determines what's shown per group. Four options — **P&L**, **MARKET**, **CHART**, **WEIGHTS**. Realized contexts only have **P&L** and **WEIGHTS** (MARKET and CHART make no sense for closed positions).

Rubric semantics:

- **CATEGORY / REGION / SECTOR / ISIN** — ticker-level attributes (see [Ticker classification fields](#ticker-classification-fields)). Same ticker, same value everywhere. Fallback bucket: `Other` (or `Unknown` for ISIN).
- **CURRENCY / TYPE / EXCHANGE / BROKER** — Currency uses the actual position currency from Yahoo Finance. Type uses the ticker's `instrumentType` (`EQUITY`, `ETF`, `INDEX`, etc.). Exchange uses the ticker's `exchangeName`. Broker is position-level (see [Brokers](#brokers)). Fallback bucket: `Other`.
- The ISIN rubric groups by **country code** — the first two characters of the ISIN (e.g. `US`, `NL`, `GB`). Positions whose ticker has no known ISIN — including all non-securities (indices, currencies, etc.) — fall into `Unknown`.

Subviews:

- **P&L** — VALUE / P&L / RETURN per group, plus grand totals. For the CURRENCY rubric, each row is shown in its native currency (no within-row conversion); grand totals always in the base currency.
- **MARKET** — per-group AT CLOSE / CURRENT / Δ / Δ%, mirroring the regular MARKET view. Uses the same CLOSE/CURRENT mode menus including historical periods.
- **CHART** — one normalized % line per group, each starting at 0% on the first available date. Color-coded with a legend showing the final % change.
- **WEIGHTS** — group name, value (with FX conversion to base currency), weight %, and a horizontal bar chart scaled to the largest group.

Row order is stable across subview switches — groups are sorted by base value descending, with the fallback bucket always last — so toggling between subviews doesn't shuffle the table. The rubric and subview selections persist in localStorage (`pt_analytics_subview`).

### Ticker classification fields

Four **classification** attributes describe the security itself rather than any specific holding: **category**, **region**, **sector**, and **ISIN**. They live on the ticker (in the [Ticker data registry](#ticker-data-registry)) — one value per ticker, shared by every position of that ticker across every portfolio.

- **CATEGORY / REGION / SECTOR** — must be chosen from [dictionaries](#dictionaries). Free text is not allowed; this guarantees exact consistency across portfolios so Analytics grouping works.
- **ISIN** — free text, 12-character ISO 6166 code. Uppercase-only, alphanumeric.
- **GROUP** — chosen from its own dictionary exactly like the three above, and stored on the ticker the same way. It isn't an Analytics rubric: it exists so [WEIGHTS](#weights) can merge tickers that represent one theme.

These attributes are shown and edited only for real securities (`EQUITY` / `ETF`) — for indices, currencies, futures and the like the fields are hidden entirely, since they have no meaningful company-level classification.

**Setting values:** tap a field in the [expanded row](#expanded-row) to open its [dictionary](#dictionaries), then tap a value. The change applies to the ticker, so every position of it sees the new value immediately.

For ISIN, overwriting or clearing an existing value triggers a confirmation dialog. Setting an ISIN on an empty slot happens silently.

#### Dictionaries

Every dictionary — categories, regions, sectors, groups, brokers, cash categories — opens in the same window from any field that uses it, for choosing and managing alike: tapping a value picks it and closes the window, the current one is green, and the first row, **— none —**, clears the field. No separate Settings panel: a dictionary is edited where its values are assigned. The [filter](#filters) only searches by broker, so there the window is a plain list to choose from.

The window lists each value with a count of how many tickers (or positions, or cash entries) currently use it, and a field to add a new one (it isn't picked automatically). Deleting a value that's in use asks for confirmation naming the count, then clears it from everything holding it. In the brokers dictionary ● marks the default broker; tap another broker's ● to change it.

Dictionaries are included in cloud sync and backup/restore. Grouping in Analytics normalizes whitespace (trims and collapses multiple spaces) but preserves original casing.

### Flags

A ticker can carry one **attention flag** — a small icon shown before its symbol in every view it appears in. FLAG in the expanded row opens the flags window: tap a flag to set it, **— none —** to remove it; flags are created, renamed and deleted there too. Flags are user-defined (name plus icon), so what they mean is up to you: something to review, a candidate to buy, a position to trim. Like notes and alerts the flag belongs to the ticker, so it shows wherever that ticker is held. Deleting a flag definition clears it from every ticker carrying it.

### Note field

A free-text **note** per ticker — like the classification fields, it describes the security rather than one lot ("sell above 300" is about the ticker, not about a specific purchase). One note per ticker, shared by every position of that ticker across every portfolio.

Notes are edited from the [Expanded Row](#expanded-row): the ✎ button next to NOTE opens a small modal with a multi-line text area (**SAVE** / **CANCEL**, Escape closes). Editing works the same on aggregated rows — there's no per-lot note to disambiguate. Clearing the text removes the note entirely.

Notes don't affect any calculations or groupings and appear only in the expanded row.

### CSV import / export

Located in Settings → **ANALYTICS CSV** as three buttons — **↑ IMPORT CSV**, **↓ EXPORT CSV**, **↓ INCOMPLETE**.

- **EXPORT CSV** downloads `tickers_analytics.csv` — all tickers with at least one of category/region/sector set, plus their current values.
- **INCOMPLETE** downloads `incomplete_analytics.csv` — all unique tickers across all regular and realized portfolios (watchlist excluded) where at least one of category/region/sector is empty. Useful for identifying what still needs to be classified.
- **IMPORT CSV** reads a CSV and updates ticker attributes. Supports comma (`,`) or semicolon (`;`) delimiter, auto-detected from the header row. Empty fields in the CSV do not overwrite existing values. All imported category/region/sector values are automatically added to their respective dictionaries.

CSV format:

```
ticker,category,region,sector
NVDA,AI & Semi,US,Technology
ASML.AS,AI & Semi,Europe,Technology
CVX,Energy,US,Energy
GLD,Commodities,Global,Commodities
SPY,Broad Market,US,Diversified
```

Tickers may appear multiple times across portfolios — all matching positions are updated.

## Expanded Row

Tapping/clicking the **ticker name** in any market-style view toggles an expandable sub-row. Available in: **P&L**, **MARKET**, **ALERTS**, **watchlist** views, and the **ALL POSITIONS → MARKET / ALERTS / WEIGHTS** views. Tap the ticker again to collapse. The expanded state resets when switching portfolios.

### Position metadata

The expanded row opens with the company name and, for a stock or ETF, a history icon ⟲, then a set of rows that varies with context — a security shows more than an index, a live portfolio more than an archive. It is also where everything ticker-level is edited, the position's own ✎ form being reserved for the lot.

A held security in a live portfolio shows the lot's purchase details, the instrument's identity, its classification, and the annotations:

```
NVIDIA Corporation ⟲
BROKER  ETrade   ×2   BUY   SELL   🖩 calc
ISIN  US67066G1040  ✎   EXCHANGE  NMS   TYPE  EQUITY
CAT  AI & Semi ▾    REG  US ▾    SEC  Technology ▾    GRP  — ▾
FLAG  review ▾
NOTE  Bought on dip after earnings  ✎
ALERTS  > 920  ✕    [>] [price] [+]
```

What drops out where:

- **Non-securities** (`INDEX`, `CURRENCY`, `FUTURE`, …) keep only EXCHANGE and TYPE — an index has no ISIN, broker or sector.
- **Watchlists** reduce the purchase row to BUY alone, for stocks and ETFs: nothing was bought there.
- In **realized portfolios** the purchase row has ×N, BUY and ⊟ TO REALIZED.
- **Realized portfolios** stop after the classification row. Flag, note and alerts are for positions still being decided about.
- A **sold lot in a live portfolio** keeps everything — it's still a ticker you're working with.

Fields:

- **⟲ history** — every lot of the ticker across your stock portfolios, live and realized, in one window (see [Ticker history](#ticker-history)). Shown for stocks and ETFs in every context, watchlists and realized included.
- **BROKER** — the broker tagged on this lot (see [Brokers](#brokers)). For an aggregation, the shared broker or a dim count like `2 brokers`, in which having none counts as one more.
- **×N** — the number of lots: opens the [aggregation detail modal](#aggregation-detail-modal) with their dates, prices and per-lot ✎ / ✕. ×1 on a single lot shows just that lot. In cross-portfolio views it's the only action, read-only. Not shown for watchlist entries (qty 0) in regular portfolios.
- **BUY** — opens the Add form pre-filled for a top-up: same ticker, broker and ISIN, today's date, and the current price as the entry, leaving only the quantity to type. The ticker field also offers every symbol already held as suggestions, which saves retyping things like `PHYS-U.TO`. The price is the ticker's market price, never a sold lot's sale price. In a watchlist or realized portfolio, which take no purchases, BUY (stocks and ETFs only) first asks for a regular portfolio — the same menu as ⇨, skipped when there's only one — then opens it with the form filled in.
- **SELL** — opens the lots with a SELL per broker subgroup, where the one to sell from is chosen. A sold lot shows **⊟ TO REALIZED** instead, moving it — or every sold lot of an aggregation — to a realized portfolio.

The buttons are filled in their colour, as tall as the calculator icon beside them; BUY and SELL share one width.
- **Calculator** — a "what if it reaches X" pad for the ticker. Three linked fields — target price, change from entry, change from current — where typing in any one fills the other two, with the absolute gain or loss in the position's currency shown beneath. On an aggregated row it works from the group's weighted-average entry.
- **ISIN** — identifier for the ticker, `—` if unknown; ✎ opens an editor. No free provider supplies ISINs (see [Cloudflare Worker](#cloudflare-worker)), so they're entered by hand. Overwriting or clearing an existing one asks for confirmation.
- **CAT / REG / SEC / GRP** — [classification](#ticker-classification-fields) and group dropdowns, applying to the ticker everywhere it's held.
- **EXCHANGE / TYPE** — from Yahoo (`exchangeName`, `instrumentType`), read-only.
- **FLAG** — the ticker's [attention flag](#flags).
- **NOTE** — the ticker's [note](#note-field); ✎ opens the editor.
- **ALERTS** — existing [alerts](#price-alerts) with ✕ to delete, plus inline quick-add. Hidden for sold positions.

Rows scroll horizontally rather than wrapping when they get long.

### Ticker history

The **⟲** icon after the company name collects the ticker's lots from all portfolios — active and realized — in P&L format, one line per lot, ascending by date:

```
       QTY   ENTRY    PRICE      P&L       %    DATE        PORTFOLIO
SELL     2   90.00   120.00   +60.00  +33.33%  2024-06-01  Old 2024
BUY      5  100.00   110.00   +50.00  +10.00%  2025-03-01  Main
```

- **BUY** — a lot still held: PRICE is the current price, DATE the buy date.
- **SELL** — a sold lot: PRICE is the sell price, DATE the sell date. Shown dimmed.
- A missing date sorts first. Watchlists, foreign portfolios and `qty = 0` lots are left out; the [filter](#filters) is not applied.

Two totals close the list: **VALUE** for the held lots and **CLOSED VALUE** (dim) for the sold ones — proceeds against cost, as in a portfolio's P&L.

### Yahoo fundamentals & "More" overlay

If the ticker has Yahoo Finance fundamental data, three more lines appear:

```
  strongBuy 4  buy 11  hold 5  sell 0  strongSell 0
Avg tgt  1,417.25 (+10.67%)   30d tgt  1,395.00 (+8.97%)
P/E  18.37   fw P/E  29.26                                  ›
```

- **Analyst vote breakdown** (line 1) sourced from `recommendationTrend`.
- **Avg tgt** is the current mean analyst price target with upside %; **30d tgt** / **100d tgt** is the rolling average over the corresponding window. The app prefers 30d, falls back to 100d if there are no entries in the last 30 days, or omits the line if there are no entries in the last 100 days.
- **Trailing P/E** is computed client-side as `currentPrice / trailingEps`; **forward P/E** is read directly from Yahoo.
- The blue `›` button opens the **More** overlay (see below).

### More overlay

A full-screen overlay with additional Yahoo Finance information, organized into six tabs. Opens on the **CHART** tab by default; other tabs fetch their data on first switch and are kept for the session. Escape or ✕ closes the overlay.

- **CHART** — price chart for the single ticker across seven ranges (1D · 5D · 1M · 3M · 6M · 1Y · 5Y). Uses the existing history cache, so reopening within the same day is instant.
- **MARKET** — current market data: regular and pre/post prices, bid/ask, day and 52-week ranges, 50d/200d/all-time averages, volume, beta.
- **KEY STATS** — fundamentals: market cap, cash and debt, cash flows, revenue and earnings growth, valuation multiples (P/E, P/B, P/S, PEG), trailing/forward EPS, dividend info, next earnings date.
- **EARNINGS** — quarterly and yearly toggle: a table of revenue, net income, EPS (quarterly only), and net margin, plus a stacked bar chart with a net-margin line overlay.
- **ANALYSTS** — analyst price targets (high / low / mean / median with upside %), recommendation summary, vote breakdown, and a history table of recent upgrades/downgrades with a rolling-window average target tied to a configurable day count.
- **SENTIMENT** — insider/institutional ownership and short interest (`sharesShort`, `shortPercentOfFloat`).

### Behavior in aggregation mode

Expanded rows are enabled for aggregated entries, with the following behavior on the four metadata lines:

- **BROKER:** the single shared broker if all positions in the group agree, or a dim count (`2 brokers`) if they differ. Dates and the per-lot breakdown are behind ×N, in the [aggregation detail modal](#aggregation-detail-modal).
- **Attributes (CAT / REG / SEC):** the app enforces identical attributes across all instances of the same ticker, so the values are read from any one position in the aggregated group (the first one).
- **Notes:** all positions in the group share the same note — notes are keyed by ticker, not by position. The ✎ button opens the same editor as on an individual row, so notes are fully editable in aggregation mode.
- **Alerts:** all positions in the group share the same alert set — alerts are keyed by ticker, not by position. The list shown in the aggregated row's expansion is the same set you'd see on any individual row of the same ticker. Delete and add controls work as in normal mode.

The dot indicators (yellow / sky-blue) appear if any position in the aggregated group has a triggered alert of the corresponding direction, following the same rules as for individual positions. The Yahoo fundamentals lines and the **More** button appear in aggregated rows just as in regular ones.

## Bonds & Deposits

Bond and deposit portfolios are managed via the **BONDS** tab in the portfolio switcher. They are completely separate from equity portfolios and have their own data structures, storage keys, and cloud sync.

### Bond Database

Before adding positions, bonds must be registered in the **Bond Database** (☰ BOND DATABASE button). Each bond has:

- **Name** — arbitrary label (uppercase)
- **Currency** — ISO 4217 code
- **Par Value** — face value of one bond
- **Nominal Yield** — annual coupon rate (%)
- **Coupon Frequency** — number of coupon payments per year
- **Maturity Date** — date of final repayment

Bonds can be edited (✎) or deleted (✕) from the database. The database is shared across all bond portfolios.

### Bond Portfolio

Each bond portfolio has a name and base currency. Positions are sorted by maturity date ascending.

**Position fields (entered manually):**

- Bond name (selected from database)
- Purchase date
- Qty (number of bonds)
- Clean Price (% of par value)
- Accrued Interest

**Calculated fields:**

- **Position Value** = qty × (cleanPrice/100 × parValue + accruedInterest)
- **Profit** = qty × (totalCouponIncome + parValue − dirtyPrice), where totalCouponIncome = remaining coupons × couponPrice
- **Return %** = profit / positionValue × 100
- **Annual Yield** = Return % / days held × 365

Remaining coupons are calculated by stepping back from the maturity date in coupon intervals and counting payments strictly after the purchase date (accrued interest already accounts for the current period). Each coupon date is computed from the maturity date and clamped to the month's length: a bond maturing on 31 Aug pays on 28/29 Feb and 31 Aug.

**Matured bonds** (maturity date ≤ today) are shown in italic with reduced opacity, with a separate MATURED VALUE totals bar. Active bonds have their own ACTIVE VALUE totals bar. If only one group exists, only that total is shown.

### Selling bonds

Bonds can be sold before maturity via the **SELL** button in the position's expanded row, after ›.

**Sell dialog:** asks for sell quantity (default: full position), sell date (defaults to today, or to the maturity date if it has already passed), clean price as % of par (default 100), and accrued interest (default 0). A **PREVIEW** button computes and shows BODY P&L, COUPON INCOME, total PROFIT, RETURN, and ANN.YIELD before committing; the button then changes to **CONFIRM SELL** to apply the sale.

**Partial sell:** if quantity < position qty, the position is split into two records — the sold portion (with sell-side params) and the remainder (active, unchanged buy-side params).

**Sold bonds:** marked with `sold: true` and the sell-side fields. They are excluded from active totals and contribute to a separate **SOLD** totals bar in the bond portfolio view. The sell-side params can be corrected via ✎. **⊟ TO REALIZED**, in the expanded row in place of SELL, moves a sold or matured bond to a Bonds portfolio in REALIZED.

For sold bonds, **Profit** uses the sell-side dirty price instead of par + total coupons, and **coupons received** counts only coupons in `(purchaseDate, sellDate]`.

### Deposit Portfolios

Deposit portfolios live in the same **BONDS** tab as bond portfolios. When creating a portfolio, a **Bond / Deposit** radio button selects the type. Deposit portfolios appear below bond portfolios in the switcher, separated by a divider. They share the same storage keys (`pt_bond_portfolios`) and cloud sync as bond portfolios. No Bond Database entry is required — all data is entered directly per position.

**Position fields:**

- **Name** — arbitrary label (e.g. `BANK 12M`)
- **Open Date** — date the deposit was opened
- **Term** — duration in months
- **Rate %** — nominal annual interest rate
- **Amount** — principal deposited (inherits portfolio currency)
- **Type** — one of three payout modes (see below)
- **Freq/yr** — coupon/payout frequency per year (shown only for Regular Payouts and Compounded)

**Deposit types and calculations:**

*At Maturity* — interest is paid in full at the end of the term:

```
profit = amount × (rate / 100) × (termMonths / 12)
annYield = rate
```

*Regular Payouts* — interest is paid periodically; principal returned at maturity. Same profit formula as At Maturity; `freqPerYear` records how often payouts occur (for reference only — does not change the total):

```
profit = amount × (rate / 100) × (termMonths / 12)
annYield = rate
```

*Compounded* — interest is reinvested at each period; effective annual yield exceeds nominal rate:

```
profit = amount × ((1 + rate/100 / freq) ^ (freq × termYears) − 1)
annYield = ((1 + rate/100 / freq) ^ freq − 1) × 100
```

**Maturity date** = `openDate + termMonths`. A deposit is considered matured when `maturityDate ≤ today`.

**Closing early.** An open deposit carries a **CLOSE** button. It asks for the close date and the interest actually received — banks rarely pay the full rate on early withdrawal, so the term formula no longer applies — and shows the resulting profit, return and annual yield before committing. Profit then equals the interest received, and annual yield runs from open to close date. Once closed, a deposit's ✎ form also edits its close date and interest received.

**Table view** — columns: **NAME · OPEN DATE · TERM · RATE · AMOUNT · PROFIT · RETURN · ANN.YIELD**. Click any row to open a detail modal showing all fields plus the calculated maturity date, profit, return, and status (Active / Matured / Closed early). Each row has edit (✎) and delete (✕), plus **CLOSE** while the deposit is open or ⊟ once it's closed, which moves it to a [realized deposit portfolio](#realized-portfolios). **Editing** opens an inline form beneath the row (same style as bond position editing) with all fields including the Type radio buttons and conditional Freq/yr field. **Closed deposits** — matured or closed early — are shown in italic with reduced opacity, grouped in a separate dimmed **CLOSED AMOUNT** totals bar; open deposits have their own **AMOUNT** totals bar.

### Bond & Deposit Σ SUMMARY

Deposit portfolios appear in the bond **Σ SUMMARY** view alongside bond portfolios. Each deposit portfolio contributes one row (or two rows if it contains both active and matured deposits). Reported columns are identical to bonds: **VALUE · PROFIT · RETURN · WEIGHT**. Non-USD portfolios are converted using the same FX rate lookup as bonds.

## Cash

Cash portfolios track free funds and cashflow events outside of any specific instrument — fees, dividends, coupons, and so on. Each portfolio is a flat list of dated **entries**, not positions.

Cash portfolios live at the bottom of the **REALIZED** tab in the portfolio switcher, below the stock and bond portfolios there.

### Entries

Each entry has:

- **Date** — required; future dates are not allowed.
- **Amount** — required; sign chosen via a `+` / `−` toggle next to the input.
- **Currency** — defaults to the portfolio base currency; validated against Yahoo Finance.
- **Category** — required; free text with autocompletion from a shared dictionary (`pt_cash_cat_dict`).

Entries can be edited (✎) or deleted (✕) inline. The ⊟ button moves an entry to another cash portfolio.

### Table view

Columns: **DATE · CATEGORY · AMOUNT**, sorted newest first (secondary sort by id for stable ordering on the same date). Amounts are sign-colored (green for positive, red for negative).

A **TOTAL** row at the bottom shows the net balance, converted to the portfolio base currency via live FX rates. Entries in other currencies are converted on the fly.

## CSV Position Import / Export

### Import

The **↑ Import CSV** button in the Add form bulk-imports positions from a CSV file. Each ticker is validated against Yahoo Finance and receives the correct currency and shortName. Supports comma and semicolon delimiters; `current`, `sold`, `sellDate` (`YYYY-MM-DD`) and `broker` columns are optional. With a `broker` column each lot gets the broker in its row, an empty cell meaning none; a name not in the [brokers](#brokers) dictionary is added to it. Without the column, lots get the default broker. Analytics fields (category/region/sector) are inherited automatically if the ticker already exists elsewhere.

Minimal format:

```
ticker,qty,entry
NVDA,10,500.00
MU,5,80.00
```

Full format:

```
ticker,qty,entry,current,sold,sellDate,broker
NVDA,10,500.00,,,,ETrade
MU,5,80.00,95.00,true,2026-03-14,IB
```

### Export

The **↓ Export CSV** button in the Add form exports all non-sold positions of the current portfolio to a CSV file (`{name}_pl.csv`). Includes columns: `ticker`, `qty`, `entry`, `current`, `pnl`, `pnl_pct`, `weight`, `broker`, `category`, `region`, `sector`, `currency`. A ticker's lots are one line per broker. Useful for pasting into Excel or any spreadsheet tool.

[ALL POSITIONS](#all-positions) and pinned [global sets](#global-sets) export the same way, from the bar under the table — the union rather than one portfolio, aggregated so a ticker held in several portfolios is one line per broker, its weight being the share of the whole.

## Backup & Restore

From the Settings panel:

- **↓ BACKUP** — downloads `portfolio-backup-YYYY-MM-DD.json` with all portfolios to the Downloads folder.
- **↑ RESTORE** — loads a backup JSON file, asks for confirmation before overwriting current data. After RESTORE, data is immediately pushed to cloud to mark it as the authoritative version.

Backup format:

```json
{
  "version": 1,
  "date": "2026-03-30T...",
  "portfolios": { ... },
  "bondsDb": [ ... ],
  "bondPortfolios": { ... },
  "cashPortfolios": { ... },
  "tickerData": { ... },
  "catDict": ["AI & Semi", "Energy", ...],
  "regDict": ["Europe", "US", ...],
  "secDict": ["Energy", "Technology", ...],
  "grpDict": ["Gold", "Semis", ...],
  "cashCatDict": ["Salary", "Dividend", ...],
  "brokerDict": ["ETrade", "IB", ...],
  "defaultBroker": "ETrade",
  "brokersAssigned": true,
  "allPositionSets": [ ... ],
  "flagDefs": [ ... ]
}
```

The [daily snapshot history](#daily-snapshots) lives on the worker, sealed with `WORKER_ENC_KEY`, and isn't part of this backup. If that secret is lost or changed, the history can no longer be read — so it has its own pair of buttons (Cloudflare KV only):

- **↓ BACKUP HISTORY** — downloads `portfolio-history-YYYY-MM-DD.json` with every recorded day, in plain form.
- **↑ RESTORE HISTORY** — sends the file's days back to the worker. Days in the file replace the same days on the server; other days are kept. If the server's history can't be read with the current key, a second confirmation offers to replace it entirely.

```json
{
  "kind": "pt-snapshot-history",
  "version": 1,
  "date": "2026-11-16T...",
  "days": { "2026-11-13": { "active": { "value": 254310.22, "cost": 201000.00 }, "realized": { "value": 60890.10, "cost": 49800.00 } } }
}
```

## Ticker Rename

When a company changes its symbol (HURA.TO → URA.TO), Settings → **RENAME TICKER** moves everything from the old ticker to the new one. Enter both and press **CHECK**: the new ticker is looked up, and a confirmation shows what's known about it — name, type, exchange, currency, price, previous close, market state, and lots already held under it — next to what will move: lots, portfolios, sets and attributes (alerts and a real ISIN among them). A different currency or type is flagged, since it may mean a different instrument.

**RENAME** then:

- renames every lot in every portfolio — realized, watchlists and foreign included, sold lots too; quantities, prices and dates stay;
- moves category, region, sector, group, ISIN, note, flag and alerts to the new ticker — where the new ticker already has a value, it stays;
- replaces the old ticker in position sets;
- loads the new ticker's market data and drops the old ticker's cached fundamentals, earnings and chart history.

The old symbol is kept in the new ticker's data (`formerly`). Regular and realized portfolios accept only EQUITY/ETF, so a new ticker of another type is refused when the old one is held there.

## Worker Request

**Settings → DEBUG → WORKER REQUEST** opens a full-screen panel that sends a raw GET to your worker with the token and KV key the app already uses, and shows the status, the time and the response, JSON indented. **COPY** copies the status line and the response.

Pick an endpoint; a ticker field appears for those that take one, RANGE for `/api/history`, MODULES for `/api/quotesummary`. Only read-only endpoints are listed — quote, the debug ones, history, quotesummary, hours, profile, snapshots and their preview, alerts, kv/meta, push/key; nothing that writes, and not `/api/kv` itself. The list is `WORKER_ENDPOINTS` in `index.html`.

## Cloud Sync

Two cloud storage backends are supported. Select in Settings under **CLOUD STORAGE**.

### Backends

**JSONBin**

- Requires a **Master Key** (from jsonbin.io → API Keys) and a **Bin ID** (auto-created on first save, or pasted from another device).
- Direct browser-to-JSONBin requests.

**Cloudflare KV**

- Requires only a **KV Key** — any unique string you choose (e.g. `lpodo`). Data is stored under this key in the KV namespace bound to your Worker.
- Requests are routed through your Cloudflare Worker (no external API keys needed).
- More reliable — no dependency on third-party availability.

**Switching backends:** select the new backend in Settings, enter its credentials, then tap **↑ OVERWRITE CLOUD** to push your local data. Both backends are independent and can coexist.

### Operations

Common to both backends:

- **↓ SYNC FROM CLOUD** — pull the latest data from cloud to the current device.
- **↑ OVERWRITE CLOUD** — push local data to cloud (destructive).
- Auto-save to cloud on every structural change (add/edit/delete position).
- Auto-load from cloud on app open with a status overlay (disappears automatically on success, stays on error).

### Encryption

Optional AES-GCM 256-bit client-side encryption via the **ENC KEY** field in Settings. Applied before sending to either backend — the cloud stores only an encrypted blob. To enable, set an ENC KEY (encryption password) in Settings.

**Multi-device:** enter the same ENC KEY on each device. The password never leaves the device — it is stored only in localStorage and never sent to the cloud.

**Important:** if you lose the password, cloud data cannot be recovered. Local data and backups are not affected. If no ENC KEY is set, data is stored in plaintext.

## Exchange Support

| Exchange | Ticker format | Example |
|---|---|---|
| NYSE / NASDAQ | no suffix | `NVDA` |
| LSE (London) | `.L` | `CJPU.L` |
| Xetra (Germany) | `.DE` | `CEBZ.DE` |
| Euronext Paris | `.PA` | `AIR.PA` |
| Euronext Amsterdam | `.AS` | `ASML.AS` |
| Tokyo | `.T` | `7203.T` |
| Hong Kong | `.HK` | `0700.HK` |
| Toronto | `.TO` | `PHYS-U.TO` |
| Oslo | `.OL` | `EQNR.OL` |

---

# Technical Implementation

## Architecture & Stack

- Pure HTML/JS/CSS — no frameworks or build tools.
- **Frontend** is three files loaded in order into one shared global scope (ES5, no modules):
  - `core.js` — the stable, separable layer with no rendering/DOM dependency: data migrations, ticker/position accessors, ISIN helpers, formatters, portfolio/broker accessors, localStorage primitives, network primitives (FX rate, ISIN fetch), position filtering, and aggregation/market-total math.
  - `fundamentals.js` — the Fundamentals view and the More overlay (tables, charts, quarterly/analyst rendering, fundamentals caches).
  - `index.html` — the main script: rendering, DOM, event handlers, and everything that touches the UI.
  - The split is by separability, not strict layering: `core.js` and `fundamentals.js` load first so their definitions are available to `index.html`, and they may in turn read globals and call functions defined in `index.html` — safe because all of it runs after both files have loaded, never at parse time.
- **Cloudflare Worker** (`worker.js`) — serverless proxy to Yahoo Finance, bypasses CORS.
- PWA files: `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `icon-32.png`, `icon-16.png`.
- No npm, webpack, or React — maximum portability.

## Cloudflare Worker

Price source: Yahoo Finance via Cloudflare Worker — free, all major exchanges, extended hours.

### Price algorithm

1. Yahoo's v7 quote (with cookie and crumb) gives the regular, pre-market and post-market prices with their times.
2. The price is the latest of the three by time — the last trade; `priceType` is `regular` or `extended`.
3. `previousClose` is Yahoo's `regularMarketPreviousClose` — the close before the regular price's session, so in the pre-market the day before yesterday's. REG PRICE measures the day's change from the regular price (yesterday's close) instead.
4. If the quote doesn't answer, the chart is used instead: the regular price during the session, otherwise the last 1-minute candle with extended hours.

The 1D chart is drawn from Yahoo's candles, which at times (seen 2026-12-24) carry nothing of the current day until the regular open; the chart then shows the previous session until the open. `/api/debug3` shows whether they do.

### Market state detection

Market state (`REGULAR` / `PRE` / `POST` / `CLOSED`) comes from Yahoo's `marketState`; its states before 4:00 and after 20:00 count as `CLOSED`.

### Endpoints

- `/api/quote?ticker=AAPL` — price quote. Returns `price`, `priceType`, `marketState`, `regularMarketPrice`, `previousClose`, `priceTimestamp`, `currency`, `exchangeName`, `shortName`, `instrumentType`. `instrumentType` comes from Yahoo's `quoteType` (`EQUITY`, `ETF`, `INDEX`, `MUTUALFUND`, `CURRENCY`, etc.) and is used by the Fundamentals view to filter out non-equity rows.
- `/api/history?ticker=AAPL&range=1mo` — historical OHLCV for charts. Supported ranges: `1d`, `5d`, `1mo`, `3mo`, `6mo`, `1y`, `5y`. Returns `{ points: [{t, o, h, l, c, v}] }`.
- `/api/kv` — cloud storage proxy (GET to load, PUT to save). Requires the `X-KV-Key` header with the user's storage key. Only available when the Cloudflare KV backend is configured.
- `/api/profile?ticker=AAPL` — sector/industry/country from Yahoo `assetProfile`. Returns nulls for ETFs and when Yahoo blocks the request.
- `/api/quotesummary?ticker=AAPL&modules=financialData,defaultKeyStatistics,recommendationTrend,upgradeDowngradeHistory` — Yahoo Finance fundamentals via the `quoteSummary` API. Returns raw module data under `quoteSummary.result[0]`. Requires a Yahoo crumb token for auth; the worker fetches and caches the crumb in-memory automatically. If Yahoo returns 404 for a multi-module request (some ETFs lack certain modules), the worker falls back to per-module fetches and merges what succeeds. Used by the **Expanded Row** fundamentals lines and the **More** overlay.
- `/api/isin?ticker=AAPL` — ISIN lookup. Currently a **stub**: always returns `{ isin: null }`. No free provider supplies ISIN data reliably (Yahoo doesn't return it, Business Insider scrapes are noisy, Twelve Data gates the field behind a paid add-on). The endpoint stays so the frontend contract is unchanged — users enter ISINs manually from the expanded row, and a real provider can be wired in later by editing only this handler. The frontend caches a negative result with the `UNRESOLVED` marker so it won't re-query (see [Ticker data registry](#ticker-data-registry)).
- `/api/hours?ticker=AAPL` — trading periods for the ticker's exchange (pre / regular / post start & end as Unix timestamps, plus `timezone` and `exchangeName`). Powers the trading-hours popover on the market-state icon. Fetched fresh per click, not cached.
- `/api/alerts` — GET/PUT the user's server-side alert record: thresholds, check settings, and the last run's diagnostics. Stored in KV under `alerts:<key>` in plaintext (the scheduled job has to read it), separately from the main portfolio blob.
- `/api/snapshots` — GET: the daily snapshot history (`days`, keyed by New York date), the stored holdings digest's age and size, and where the snapshot job stands (last run, last result, a pending retry). PUT `{ days }`: restore from a backup — days in the body replace the same days, the rest are kept; a history the current key can't read answers `409` unless `?replace=1`. Requires `X-KV-Key`.
- `/api/snapshots/preview` — today's totals valued at the latest closes right now, written nowhere: a way to check the digest without waiting for the close. `requests` tells how many Yahoo requests it took, `notAsked` lists what didn't fit the budget, and `batchError` why the batch pass failed, if it did.
- `/api/push/key` — returns the worker's VAPID public key, so it isn't embedded in the client.
- `/api/push/subscribe` — stores (or clears) this device's push subscription in the same `alerts:<key>` record.
- `/api/push/test` — sends a test notification to every stored subscription.
- `/api/debug?ticker=AAPL` — processed result (same logic as `/api/quote`).
- `/api/debug1?ticker=AAPL` — raw meta from the Yahoo 1d request.
- `/api/debug2?ticker=AAPL` — last candles + pre/post windows from the 5d request.
- `/api/debug3?ticker=AAPL` — which Yahoo source has the current day: chart variants (query1/query2, with and without cookie+crumb, 1d/5d) with today's candle count and last candle, and the v7 quote's session prices.

All endpoints require the `X-API-Token: TOKEN` header. To call from curl:

```
curl -H "X-API-Token: YOUR_TOKEN" https://YOUR-WORKER.workers.dev/api/quote?ticker=AAPL
```

### Scheduled alert checks

Besides the `fetch` handler, the worker has a `scheduled` handler driven by a Cloudflare cron trigger. On each tick it lists the `alerts:` keys in KV and processes each user independently (one user's failure doesn't stop the rest). Per-user settings decide whether that tick does anything: checks run only inside the configured local-time window, and on a fixed slot grid counted from the window's start, so a late tick can't shift the schedule.

Quote fetching is bounded by Cloudflare's per-invocation subrequest limit, so the ticker list is walked with a rotating cursor and a spend budget, carrying leftovers into the next tick until the slot is fully covered. Alerts outside a given run's slice keep their previous state, so partial coverage never reads as "stopped holding" and never causes a re-notification.

Notification state is diffed against the previous run: only alerts that newly started (or newly stopped) holding produce a push. Each alert is judged once per trade: while a market is closed, a differing price for the same last trade doesn't fire or release it. Top-movers digests are computed from quotes accumulated across the slot and sent once the walk is complete, on their own coarser interval.

### Daily snapshots

Once a day, after the New York close, the worker records the total **value** and **cost** of active and realized stocks, and the realized bonds' BODY P&L and CASH NET, in USD. Stock P&L and return are derived (`value − cost`) rather than stored.

**Holdings digest.** The worker can't read the encrypted portfolio, and shouldn't need the app's rules, so with every KV save the app sends a short digest alongside the blob (built by `holdingsCloudPayload`, under the same rules as Σ SUMMARY):

```json
{
  "v": 1,
  "builtAt": "2026-11-15T18:20:31.000Z",
  "active":   [{ "ticker": "NVDA", "currency": "USD", "qty": 120, "cost": 15234.50 }],
  "realized": [{ "currency": "EUR", "proceeds": 8000.00, "cost": 7600.00 }],
  "bonds":    [{ "currency": "EUR", "body": -420.00 }],
  "cash":     [{ "currency": "USD", "net": 3150.00 }]
}
```

- **active** — one line per ticker and currency: unsold lots with `qty > 0` from regular portfolios, merged across portfolios; `cost` = Σ `qty × entry`.
- **realized** — one line per sale currency: every lot in realized portfolios plus sold lots still in regular ones; `proceeds` = Σ `qty × sell price`.
- **bonds** — one line per bond currency: BODY P&L of realized bond lots, as GRAND TOTAL counts it. Coupons and deposit interest stay out; they arrive as cash entries.
- **cash** — one line per entry currency: the sum of all cash entries (CASH NET).
- Watchlists and foreign portfolios are left out; the filter is ignored. Amounts stay in their own currencies, converted at each day's rate, as Σ SUMMARY converts at today's.

**The snapshot.** From 16:10 New York time, once per New York date:

1. Fetch the regular-session close of every ticker and the USD rate of every other currency — the close, not an after-hours price. Closes come 50 to a request through Yahoo's quote endpoint (with the cookie and crumb the fundamentals use), so a 70-ticker portfolio costs a few requests; anything the batch leaves out is asked one by one. What doesn't fit one tick's budget carries over to the next.
2. If any close failed, retry every 30 minutes. From 20:00 a missing close takes the last known one and the ticker is listed as `stale`; one never priced is left out of value and cost and listed as `missing`.
3. Check that a market traded: at least one close must be later than the latest close the previous snapshot saw. Weekends and holidays, in any time zone, are skipped with no calendar. The first snapshot is taken unconditionally.
4. Value: active `Σ qty × close × fx` and `Σ cost × fx`; realized `Σ proceeds × fx` and `Σ cost × fx`; bonds `Σ body × fx`; cash `Σ net × fx`. Write the day.

```json
{ "v": 1, "days": { "2026-11-13": {
  "active":   { "value": 254310.22, "cost": 201000.00 },
  "realized": { "value": 60890.10,  "cost": 49800.00 },
  "bonds":    { "pnl": -462.00 },
  "cash":     { "pnl": 3150.00 }
} } }
```

Days recorded before bonds and cash entered the snapshot were filled once with the first values seen.

The snapshot shares the cron with the alert checks. A tick that fetches closes skips the alerts, which resume five minutes later.

**Storage.** `holdings:<key>`, `history:<key>` and `snapstate:<key>` (the job's bookkeeping and last known closes), all sealed with `WORKER_ENC_KEY`. Without that secret the feature is off and the digest isn't stored. The digest is sent only with Cloudflare KV, never to JSONBin.

### Authentication & security

The worker is protected by a secret token passed in the `X-API-Token` request header. The token is stored as a Cloudflare Secret under `API_TOKEN`, so it can't be read back from the dashboard. To rotate: update `API_TOKEN` in Cloudflare → Settings → Variables and Secrets → Secret, then update it in the app settings.

Web Push requires a VAPID key pair, both Secrets: `VAPID_PUBLIC_KEY` (served to clients via `/api/push/key`) and `VAPID_PRIVATE_KEY` (signs pushes; if unset, checks still run but nothing is sent). An optional `VAPID_SUBJECT` Secret supplies the contact address push services expect.

`WORKER_ENC_KEY` (Secret, any long random string) seals what the worker stores for itself — currently the [daily snapshot](#daily-snapshots) data. Each use gets its own key, derived with HKDF from this one secret with the use as its label. Your ENC KEY is not involved and never leaves your devices. Changing `WORKER_ENC_KEY` makes everything sealed with the old value unreadable; the history is then left untouched rather than overwritten, and can be brought back from a **BACKUP HISTORY** file (see [Backup & Restore](#backup--restore)).

## Data Model

### Position structure

A position is now a purely **transactional** record — it describes one lot you bought (and possibly sold). Everything about the *security* (its price, currency, name, market metadata, classification, ISIN, note, alerts) has moved to the ticker-keyed [Ticker data registry](#ticker-data-registry) and is read through helper functions (`getPositionCurrent`, `getPositionCurrencyCode`, `getTickerMeta`, etc.).

```json
{
  "id": 1234567890,
  "ticker": "EOG",
  "qty": 8,
  "entry": 134.00,
  "purchaseDate": "2024-08-19",
  "broker": "ETrade",
  "sold": false
}
```

A sold lot additionally freezes its sale values, which are historical and must never be seeded back into the live ticker:

```json
{
  "id": 1234567891, "ticker": "EOG", "qty": 8, "entry": 134.00,
  "purchaseDate": "2023-02-10", "broker": "ETrade",
  "sold": true, "sellPrice": 151.20, "sellCurrency": "USD", "sellDate": "2025-06-30"
}
```

Fields:

- `id` — unique numeric id (`Date.now()`-based) identifying the lot.
- `ticker` — uppercase symbol; the key into the ticker data registry.
- `qty` — number of shares. `qty=0` is allowed for watchlist candidates. P&L $ shows `—`, P&L % is calculated if entry > 0. Entry=0 is allowed only when qty=0 (pure price tracking). Excluded from WEIGHTS and Analytics totals.
- `entry` — buy price per share.
- `purchaseDate` — ISO `YYYY-MM-DD` (local timezone). Optional; defaults to today on add. Used for FIFO ordering inside the aggregation detail modal, the purchase-date filter, and display in the [Expanded Row](#expanded-row).
- `broker` — the lot's broker. Optional; absent means none. See [Brokers](#brokers).
- `sold` — marks the lot as closed. A sold lot carries `sellPrice` and `sellCurrency` (frozen at sale), and `sellDate` (ISO `YYYY-MM-DD`; absent on lots sold before it was recorded); its price is not refreshed.

Everything else a position used to carry — `current`, `currency`, `shortName`, `instrumentType`, `exchangeName`, `marketState`, `priceType`, `regularMarketPrice`, `previousClose`, plus `category` / `region` / `sector` / `isin` / `note` / `alerts` — is ticker-level and lives in the [Ticker data registry](#ticker-data-registry).

### Portfolio structure

```json
{
  "name": "OIL & GAS",
  "currencyCode": "USD",
  "watchlist": false,
  "archive": false,
  "foreign": false,
  "positions": [],
  "positionSets": []
}
```

- `currencyCode` — ISO 4217 base currency. All position values are converted to this currency for VALUE and WEIGHTS. Validated against Yahoo Finance on creation/rename.
- `watchlist: true` — watchlist portfolio (no qty/entry fields, simple price display, excluded from Summary).
- `archive: true` — realized portfolio (all positions sold, no Refresh, excluded from the main Summary).
- `foreign: true` — [foreign portfolio](#foreign-portfolios); excluded from every cross-portfolio aggregate. Independent of the other two.
- `positionSets` — array of named ticker subsets for use by Chart and Fundamentals views: `[{ id: "set_<timestamp>", name: "AI BASKET", tickers: ["NVDA", "ASML.AS"] }]`. Tickers are stored as symbols, not IDs, so re-adding a removed position keeps it in any set it belonged to. See [Position sets](#position-sets).

### Ticker data registry

The central consequence of the data refactor: a ticker-keyed registry holds **everything that describes the security rather than a specific holding**. One entry per ticker, shared by every position of that ticker across every portfolio. Persisted in localStorage under `pt_ticker_data` and cloud-synced as a top-level field `tickerData`.

It stores three groups of fields:

1. **Live market metadata** from Yahoo — refreshed on every price update: `current`, `currency`, `shortName`, `instrumentType`, `exchangeName`, `marketState`, `priceType`, `regularMarketPrice`, `previousClose`.
2. **User annotation** — `category`, `region`, `sector`, `group` (dictionary-backed), `isin`, and `note` (free text).
3. **Alerts** — `alerts` array.

```json
{
  "AAPL": {
    "current": 248.10,
    "currency": "USD",
    "shortName": "Apple Inc.",
    "instrumentType": "EQUITY",
    "exchangeName": "NMS",
    "marketState": "REGULAR",
    "priceType": "regular",
    "regularMarketPrice": 248.10,
    "previousClose": 246.55,
    "category": "Consumer Electronics",
    "region": "US",
    "sector": "Technology",
    "isin": "US0378331005",
    "flag": "flag_1735420800000",
    "note": "trim above 300",
    "alerts": [
      { "id": "1735420800123_a7k9x2", "condition": ">", "value": 250.00, "triggered": false }
    ]
  },
  "^GSPC": {
    "current": 5820.4,
    "shortName": "S&P 500",
    "instrumentType": "INDEX",
    "isin": "UNRESOLVED"
  }
}
```

Field semantics:

- Market metadata is stored verbatim from Yahoo (numeric fields stay numeric). A `null`/`undefined` clears the field. Read via `getTickerMeta(ticker, field)` and the per-field wrappers (`getPositionCurrent`, `getPositionCurrencyCode`, `getPositionShortName`, etc.).
- `category` / `region` / `sector` / `group` — free-string values chosen from dictionaries (see [Ticker classification fields](#ticker-classification-fields)); hand-typed values are trimmed. Absent means unclassified.
- `isin` — one of three states: a real ISIN string; the marker `UNRESOLVED` (a provider was asked and returned nothing — don't re-ask); or absent (never looked up). A lookup fires only when the field is falsy, so both a known ISIN and the `UNRESOLVED` marker suppress re-querying. The helper `isKnownIsin(v)` treats any value starting with `UNRESOLVED` as a marker — so a future provider can use a suffixed variant (e.g. `UNRESOLVED_V2`) to auto-requery tickers still carrying the bare marker, without changing the check.
- `flag` — id of the [attention flag](#flags) set on this ticker, referencing an entry in `flagDefs`. Storing the id rather than the icon means renaming a flag leaves marked tickers untouched; deleting one clears the field everywhere it's referenced.
- `note` — free-text annotation for the ticker (see [Note field](#note-field)). Absent when empty; saving an empty value removes the key.
- `alerts` — array of alert objects `{ id, condition: ">" | "<", value, triggered }`. Absent means no alerts. `triggered` is recomputed on every price refresh and saved (the dot stays lit between sessions until the next refresh re-evaluates). Alert IDs are `Date.now() + '_' + shortRandom`.

Storage rules: missing fields aren't stored (no `null` clutter); if an entry ends up with no fields, it's removed entirely.

**Cleanup** — `pruneTickerData(ticker)` runs after operations that may orphan a ticker (sell, delete, move-to-archive, ticker rename, portfolio delete). Retention differs by field group:

- **Alerts, flag and note** say what you intend to do next, so they're dropped once the ticker exists only in realized portfolios (or nowhere). A sold lot still sitting in a live portfolio keeps them.
- **Classification, group and ISIN** describe the instrument, and realized positions are still analysed by them — so they're dropped only when no position of the ticker exists **anywhere**. Market metadata stays with the entry.

The same rule is also swept across every ticker after each load, so annotations left behind out of sight — a realized position has no alerts row to remove them from — don't linger.

The hook is idempotent.

## Local Storage

Primary on-device storage:

- `pt_portfolios` — all equity portfolios and positions
- `pt_bonds_db` — bond database (bond definitions)
- `pt_bond_portfolios` — bond portfolios and positions (also used by deposit portfolios)
- `pt_cash_portfolios` — cash portfolios and entries
- `pt_cash_cat_dict` — shared dictionary of cash entry categories
- `pt_ticker_data` — ticker-keyed registry with live market metadata, classification, ISIN, note, and alerts (see [Ticker data registry](#ticker-data-registry))
- `pt_current` — active portfolio ID
- `pt_finnhub` — Cloudflare Worker URL
- `pt_token` — API token for Cloudflare Worker
- `pt_sort` — P&L sort state for active portfolios
- `pt_sort_arc` — P&L sort state for realized portfolios
- `pt_wl_sort` — sort state for watchlist market view
- `pt_cat_dict` — CATEGORY dictionary (sorted array of values)
- `pt_reg_dict` — REGION dictionary
- `pt_sec_dict` — SECTOR dictionary
- `pt_grp_dict` — GROUP dictionary
- `pt_broker_dict` — BROKER dictionary
- `pt_default_broker` — default broker name, preselected for new lots; falls back to the first dict entry if the stored value is missing
- `pt_brokers_assigned` — set once lots without a broker have been given the default one; travels with the cloud record and backups as `brokersAssigned`, and data without it goes through that step when loaded
- `pt_agg` — aggregation mode
- `pt_cloud_backend` — cloud storage backend: `jsonbin` (default) or `kv`
- `pt_jbkey` — JSONBin master key
- `pt_jbbin` — JSONBin bin ID
- `pt_kv_key` — Cloudflare KV user key
- `pt_cloud_ts` — cloud sync timestamp (conflict prevention)
- `pt_enc_key` — AES-GCM encryption password
- `pt_contrast` — APPEARANCE contrast preset (`low` / `med` / `high`); default `low`
- `pt_blink_period` — APPEARANCE base blink period for triggered alerts (`slow` / `med` / `fast`); default `med`
- `pt_close_mode` — close column mode: `prev` (Prev.Close), `reg` (Reg.Price), or a historical period (`5d`, `1mo`, `3mo`, `6mo`, `1y`, `5y`); default `prev`
- `pt_current_mode` — current column mode: `cur` (Current) or `reg` (Reg.Price); default `cur`
- `pt_weight_name_mode` — WEIGHTS last column: `name` or `group`; default `name`
- `pt_analytics_subview` — Analytics subview: `pnl` / `market` / `chart` / `weights`; default `weights`
- `pt_filter` — global position filter: `{ purchaseDateFrom?, sellDateFrom?, broker?, setId? }` (`broker` is `__none__` for lots without one); absent when no filter is set (see [Filters](#filters))
- `pt_all_sets` — [global sets](#global-sets), including their pinned flag; also cloud-synced
- `pt_flags` — [attention flag](#flags) definitions (`{ id, name, icon }`); also cloud-synced
- `pt_chart_set_{portfolioId}` — currently selected set in the Chart view (a set ID or the string `portfolio` for PORTFOLIO mode)
- `pt_fund_set_{portfolioId}` — currently selected set in the Fundamentals view (a set ID, or absent for "no selection")
- `chart_hist_{ticker}_{range}` — historical price cache (daily TTL)
- `fx_hist_{pair}_{range}` — exchange-rate history for charts; kept past its day as a fallback, until a newer one replaces it
- `pt_fx_rates` — last loaded exchange rates with their time
- `yfund_{ticker}` — fundamentals cache for Targets and Ratings (4-hour TTL)
- `yearn_{ticker}` — earnings cache for Earnings and EPS (12-hour TTL)

## Cloud Storage

Cross-device sync via two supported backends (selected in Settings):

- **JSONBin.io** — direct browser-to-API requests; requires a Master Key and Bin ID.
- **Cloudflare KV** — routed through the Worker; requires only a user-defined KV Key. More reliable and no extra API keys needed.

Bond, deposit, cash, and ticker-data (`bondsDb`, `bondPortfolios`, `cashPortfolios`, `tickerData`, stored in `pt_bonds_db`, `pt_bond_portfolios`, `pt_cash_portfolios`, and `pt_ticker_data`) is included in cloud sync alongside equity portfolios, in the same cloud storage record, regardless of backend.

### Structural data vs live prices

- **Cloud storage** (JSONBin or Cloudflare KV) stores structural data — portfolios, positions, entry prices. Current prices are not actively synced to cloud — `cloudSave` is only triggered by structural changes (add/edit/delete position, portfolio changes), not by price updates.
- **Prices** are always fetched live from Yahoo Finance via the Cloudflare Worker. After every `cloudLoad`, `refreshAll` is triggered automatically for the current portfolio.
- On portfolio switch, `refreshAll` runs automatically so prices are always fresh when you view a portfolio.

### Sync & conflict prevention

- `cloudSave` is called only on structural changes (add/edit/delete position, portfolio changes) — never on price updates.
- With Cloudflare KV, each save also carries the alerts and the [holdings digest](#daily-snapshots) as sibling fields; the worker splits them off before storing the blob.
- After every `cloudLoad` or `cloudSave`, the cloud timestamp is stored in `pt_cloud_ts`.
- Before `cloudSave`, the cloud metadata is checked — if the cloud is newer than `pt_cloud_ts`, save is blocked with an error message prompting the user to sync first.
- After **RESTORE**, data is immediately pushed to cloud to mark it as the authoritative version.

### Encryption internals

Cloud data can be encrypted client-side using AES-GCM 256-bit encryption via the browser's built-in Web Crypto API.

- The password is derived into a cryptographic key using PBKDF2 (100,000 iterations, SHA-256).
- A random salt (16 bytes) and IV (12 bytes) are generated on every save.
- JSONBin stores `{ "encrypted": "base64..." }` instead of plaintext.
- Without the correct password, the data cannot be decrypted.
- The password is stored only in localStorage and never sent to the cloud. If lost, cloud data cannot be recovered (local data and backups are unaffected). If no ENC KEY is set, data is stored in plaintext.

## Service Worker

Caches the app shell for offline use. API requests are **never cached**:

- `workers.dev` — Cloudflare Worker (prices and KV proxy)
- `jsonbin.io` — cloud storage (JSONBin backend only)
- `finnhub.io` — legacy

**IMPORTANT: increment the cache version string in `sw.js` on every deploy** (e.g. `portfolio-v35` → `portfolio-v36`).

The service worker also handles Web Push: it receives `push` events from the worker and displays the notification. On `notificationclick` it carries a target view (and optionally a ticker) into the app — messaging an already-open window to switch to it, or opening a new one at `#view=…&ticker=…` when none is running.

## Chart Data Pipeline

- **Data:** historical daily closes fetched via the `/api/history` endpoint. For multi-currency portfolios, FX history is fetched for each non-base currency and applied per day; a day without a rate is left out. If the rates can't be loaded, the chart uses the last saved history, with days after it at its last rate, and a yellow line under the chart gives that date.
- **Range intervals:** 1D uses `interval=5m` (~78 intraday points); all other ranges use `interval=1d`. 1D is blocked in PORTFOLIO mode and in the Summary chart — it only works in POSITIONS mode for individual portfolios and watchlists.
- **Spike prevention:** missing trading days (holidays, exchange closures) are forward-filled per ticker. Only dates where all tickers have data are plotted.
- **Short price history:** a total line starts where the shortest price history does. When that is later than the period asked for, a red notice names the ticker; tapping it lists every ticker whose history doesn't cover the period, with the date its prices begin. An exchange rate counts as one more history. The same notice explains "Not enough data", and lines missing from a chart by portfolio or group, when prices or rates didn't load at all.
- **Caching:** historical data is cached in localStorage per ticker+range with a daily TTL. 1D data is never cached (always fetched fresh). Stale entries are purged automatically on each new cache write. Repeated chart opens within the same day make zero network requests. The positions chart shares the same cache as the portfolio chart.
- **Today's point:** after loading history, a current-price point is appended if the last history entry doesn't match the latest price timestamp. This keeps the chart up to date even when Yahoo delays adding the current session to the history feed (common for European instruments). The timestamp comes from `regularMarketTime` returned by the worker.
- **Force reload:** the ↻ button at the end of the chart legend clears the history cache for the current tickers and range, refreshes all position prices, then redraws the chart.

## Fundamentals Caching

Two persistent caches in `localStorage` back the Expanded Row fundamentals lines, the **More** overlay, and the **Fundamentals** view:

- **`yfund_{ticker}`** — analyst data: `targetMeanPrice`, current P/E, target history, analyst votes. Fetched via `/api/quotesummary` with the modules `financialData,defaultKeyStatistics,recommendationTrend,upgradeDowngradeHistory`. Stores only extracted parameters (not raw Yahoo modules — they can be hundreds of KB for large stocks). TTL **4 hours**. Used by the Expanded Row lines, the **More** overlay's Analyst tab, and the Fundamentals view's **Targets** and **Ratings** tabs.
- **`yearn_{ticker}`** — raw Yahoo `earnings` module for revenue, net income, and EPS. TTL **12 hours**. Used by the **More** overlay's Earnings tab and the Fundamentals view's **Earnings** and **EPS** tabs.

Both caches are schema-versioned: if the format changes, old entries are silently invalidated and refetched on next access. The `yearn_` cache is integrated with the **More** overlay in both directions — opening the Earnings tab in **More** warms the cache for the Fundamentals view, and vice versa. The same applies to `yfund_` between the row/overlay and the Targets/Ratings tabs. Data is fetched exactly once per TTL regardless of which UI surfaces it.

In-flight fetches are tracked per ticker so two parallel requests for the same ticker cannot start. ETFs and other instruments without applicable data are cached as `null` rather than refetched.

Derived display values:

- The analyst vote breakdown is sourced from `recommendationTrend`.
- **Avg tgt** is the current mean analyst price target; **30d tgt** / **100d tgt** is the rolling average over the corresponding window (prefers 30d, falls back to 100d, omits the line if no entries in the last 100 days).
- **Trailing P/E** is computed client-side as `currentPrice / trailingEps`; **forward P/E** is read directly from Yahoo.
