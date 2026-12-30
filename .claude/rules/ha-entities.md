---
paths:
    - 'src/**/*.js'
    - 'test/**/*.js'
    - 'README.md'
description: Home Assistant integration facts — entity-id resolution, setConfig/hass ordering, state freshness (last_updated vs last_reported), the age ladder, sections-view grid sizing, where insulin entities live.
---

# Home Assistant entity and lifecycle rules

## Config lifecycle

- **Lovelace calls `setConfig` before it assigns `hass`, so resolve unit-dependent defaults (thresholds) when the value is read, never when the config is normalized.** Treat thresholds that exactly equal another unit's defaults as a stale guess, and test config-time behaviour through `setConfig`, since a helper assigning `card.config` bypasses it.

## Entity-id resolution

- **Entity ids come from an integration's entity NAMES, not its internal keys.** Read `SensorEntityDescription(name=...)`, never `key=` (Carelink `last_sg_mgdl` is `sensor.*last_glucose_level_mg_dl`).
- **Dexcom's entity is `sensor.<username>_glucose_value`, with no `dexcom_` in the id.** Match the `*_glucose_value` tail, never a literal `dexcom_` head.
- **An entity id has no predictable head, so match its tail** with `siblingEntityId()`, never a prefix assumption or a bare `endsWith`.
- **Auto-detect a sibling only when the card renders the READING wrong without it, not merely less.** Active insulin is `insulin_value` in the config or nothing, with no sibling hunt.
- **If insulin sibling detection is ever asked for, do not tail-swap next to the glucose sensor:** glucose and insulin usually come from different integrations. Known insulin tails are `active_insulin`, `insulin_on_board` and `loop_iob`.
- **A trend word can mean different things per integration, so `TREND_MAP` holds its safe reading and a source that means more gets its own map on its detection path.** NONE is "no direction" (`unknown`) in `TREND_MAP`, as Nightscout means it; Carelink's NONE is "too slow for an arrow", so Carelink's patterns carry `CARELINK_TREND_MAP` (`steady`).
- **A generic value tail is safe only beside a specific, validated sibling.** `measurement` pairs with `last_measurement_timestamp` (dodog), and `glucose` pairs with `last_reading` (LibreLinkUp, Sugar Sense, Nightscout Extended) and `measurement_time` (Glucifer); every timestamp sibling must pass `parseTimestamp()`.
- **Distinguish rate-of-change sensors from LibreView's numeric trend codes (`2`..`8`) by unit (`* /min`) or by a dedicated rate sibling (`cgm_rate_of_change`, `rate_of_change`).** Never pass a `/min` rate into `TREND_MAP`, where `'2'` means `rising_quickly` rather than `2 mg/dL/min` (`rising`); convert `mmol/L/min` by `18.0182` before applying the 1/2/3 mg/dL/min thresholds.

## Freshness (`last_updated` / `last_reported`)

- **`last_updated` is not "when the sensor was last polled."** HA only advances
  it when the state or an attribute actually changes; an identical rewrite
  early-returns and bumps `last_reported`, which the websocket never sends to
  the frontend. A flat glucose value on an integration that publishes no
  reading time (Dexcom before HA 2026.11) therefore has no readable freshness.
- **Do not use `last_reported` for freshness:** it means "HA polled the API", not "the reading is recent".
- **A reading time and a history entry are different clocks:** HA stores a reading some lag after the sensor measured it, so find the current reading's own entry, subtract that lag from every entry, and only then compare times.
- **Check a published reading time against its entity's own `last_updated` (`readingTime()`), never against the wall clock,** which accepts a timezone error once it catches up.
- **The redraw timer runs on every connected card, with no option gating it:** a lost connection stops `hass` updates, and the stale fade must still land.
- **Measure cadence as the MEDIAN gap, never the average or the smallest, and resolve ties toward the tighter reading.** A cadence feeds every age tier at once.
- **The age fade runs ONE WAY, toward staleness.** `_ageTier()` returns `current` / `aging` / `stale`; assert the ordering over a sweep of ages, never rung by rung.
- **`_ageTier()` is the single source of the age tiers, and `_readingTier()` applies it to the card (no readable value is stale).** It asks staleness first, and the middle rung derives from the cadence, never from the capped stale window.
- **State the no-history fallback as a CADENCE, not as a window.** `DEFAULT_CADENCE_MS` divides by `STALE_INTERVALS` by name; pin the identity on the constants, not on either window.
- **Whole-card dimming on staleness has no option and stays always-on; `dim_by_age` gates the middle rung only.** Never add one switch for all dimming, and keep the `dim_by_age` name.

## Sections view (grid sizing)

- **Sections view: row height 56px, gap 8px, so `rows: N` is `N*64-8` px.** The
  height is only definite when `getGridOptions()` returns a numeric `rows`.
  Masonry never sets a card height, so `cqh`/`height: 100%` do not resolve
  there and layout must degrade gracefully.
