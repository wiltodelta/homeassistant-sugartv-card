import { LitElement, html, css } from 'lit';

import { cardStyles } from './sugartv-card-styles.js';
import { frontendLanguage, getLocalizer, resolveLocale } from './localize.js';
import {
    TREND_MAP as TREND_MAP_DATA,
    VALUE_SUFFIXES,
    normalizeTrend,
    resolveTrend,
    siblingEntityId,
} from './trend.js';

const VERSION = process.env.VERSION;

class SugarTvCard extends LitElement {
    static UNITS = {
        MGDL: 'mg/dL',
        MMOLL: 'mmol/L',
    };

    static UNIT_ALIASES = {
        'mg/dl': 'mg/dL',
        'mmol/l': 'mmol/L',
    };

    // HA integrations vary on casing; fall back to mg/dL for missing/unknown.
    static normalizeUnit(unit) {
        if (!unit) return SugarTvCard.UNITS.MGDL;
        return (
            SugarTvCard.UNIT_ALIASES[String(unit).toLowerCase()] ||
            SugarTvCard.UNITS.MGDL
        );
    }

    /*
     * Thresholds that are exactly another unit's defaults are not a choice
     * anyone made: they were filled in before the unit was known, either by an
     * older setConfig or by getStubConfig when the card was added through the
     * UI. Honouring them would compare a mmol reading against mg/dL numbers, so
     * a normal 8.1 shows as urgent low and a dangerous 14.0 shows as urgent low
     * too. Drop them and let this unit's defaults apply.
     */
    static thresholdsForUnit(thresholds, unit) {
        if (!thresholds) return {};
        const isDefaultsOf = (candidate) =>
            Object.entries(SugarTvCard.DEFAULT_THRESHOLDS[candidate]).every(
                ([key, value]) => Number(thresholds[key]) === value,
            );
        const foreign = Object.keys(SugarTvCard.DEFAULT_THRESHOLDS).some(
            (candidate) => candidate !== unit && isDefaultsOf(candidate),
        );
        return foreign ? {} : thresholds;
    }

    // Must match the stylesheet: .value is sized at 20u and .container is
    // padded by 5u a side. _measureValueWidth uses both to turn a measured
    // pixel width back into units.
    static VALUE_UNITS = 20;
    static PADDING_UNITS = 5;
    // .time is 6u in the stylesheet, and may shrink to this fraction of it
    // before the card would rather clip than go on shrinking.
    static TIME_UNITS = 6;
    // .prediction and .insulin, before their px floor.
    static NOTE_UNITS = 2.7;
    static MIN_TIME_SCALE = 0.6;

    // The longest reading each unit can render: "400" and "22.2". The width
    // budget is sized for these so the number keeps one size across readings.
    static WIDEST_MGDL_CHARS = 3;
    static WIDEST_MMOL_CHARS = 4;

    // Set by both core glucose integrations, and by nothing else in core.
    static GLUCOSE_DEVICE_CLASS = 'blood_glucose_concentration';

    // Attributes carrying the true measurement time: PTST libreview
    // (`measurement_timestamp`) and Gluroo (`measured_at`).
    static TIMESTAMP_ATTRIBUTES = ['measurement_timestamp', 'measured_at'];

    // Integrations that keep the reading time in a sibling entity instead of an
    // attribute. Entity ids are slugified from the integration's entity NAMES,
    // not its internal keys: Carelink's `last_sg_timestamp` key is published as
    // "Last glucose update".
    static TIMESTAMP_SIBLINGS = [
        // Dexcom (HA 2026.11+): "Glucose reading time"
        [VALUE_SUFFIXES.dexcom, 'glucose_reading_time'],
        // Carelink (Medtronic) and Tandem (ha-tandem-pump)
        [VALUE_SUFFIXES.carelinkMgdl, 'last_glucose_update'],
        [VALUE_SUFFIXES.carelinkMmol, 'last_glucose_update'],
        // LibreLink (dodog): "Last Measurement Timestamp", in UTC. Without it a
        // flat value freezes last_updated and a live sensor fades as stale.
        [VALUE_SUFFIXES.librelinkDodog, 'last_measurement_timestamp'],
        // LibreLinkUp (rumpelbaer), Sugar Sense, Nightscout Extended: "Last reading"
        [VALUE_SUFFIXES.glucose, 'last_reading'],
        // Glucifer (Juggluco bridge): "Measurement time"
        [VALUE_SUFFIXES.glucose, 'measurement_time'],
    ];

    // Siblings reporting an age in minutes rather than a timestamp.
    static AGE_SIBLINGS = [
        // LibreLink (gillesvs)
        [VALUE_SUFFIXES.librelink, 'minutes_since_update'],
        // Medtrum EasyView
        [VALUE_SUFFIXES.glucose, 'minutes_since_update'],
        // Nightscout v3 (savek-cc)
        [VALUE_SUFFIXES.nightscoutV3, 'bg_stale_minutes'],
    ];

    // LibreLink derives its age by subtracting a device-local reading time from
    // the HA server's local clock, so it is wrong by the offset between the two
    // timezones (gillesvs/librelink#27 reports -118 minutes from Poland). The
    // error cannot be told apart from a genuinely old reading, so only trust an
    // age below the staleness threshold, where a timezone gap of even 15 minutes
    // cannot hide. Above it, both this and last_updated say "stale" anyway.
    static MAX_SIBLING_AGE_MINUTES = 15;

    // Epoch values arrive in seconds from some integrations and milliseconds
    // from others. Anything below this bound is too small to be a modern
    // millisecond value, so treat it as seconds.
    static EPOCH_SECONDS_BOUND = 1e11;

    // A reading is stale once this many polling intervals have been missed.
    // Three is the ratio the hard-coded 15 minutes already encoded for a 5
    // minute sensor; deriving the interval is what makes it mean the same
    // thing on a 1 minute one (#94, point 3).
    static STALE_INTERVALS = 3;

    // The fallback, used when history cannot be read (recorder disabled) and as
    // the ceiling on a derived threshold. It is also the widest the card will
    // ever wait, so a derived cadence can only tighten staleness, never loosen
    // it: a wrong cadence must not let a dead sensor keep looking live.
    static STALE_FALLBACK_MS = 15 * 60 * 1000;

    // No CGM reports faster than once a minute, so a shorter gap is two writes
    // of one reading rather than a cadence. Without this floor a single
    // duplicate would collapse the threshold and flag every reading stale.
    static MIN_CADENCE_MS = 60 * 1000;

    static parseTimestamp(raw) {
        if (raw === null || raw === undefined) return null;

        // Numbers round-trip through String() losslessly, so they land on the
        // epoch branch below and need no case of their own.
        const trimmed = String(raw).trim();
        if (!SugarTvCard.isValidValue(trimmed)) return null;

        const asNumber = Number(trimmed);
        const date = Number.isFinite(asNumber)
            ? new Date(
                  Math.abs(asNumber) < SugarTvCard.EPOCH_SECONDS_BOUND
                      ? asNumber * 1000
                      : asNumber,
              )
            : new Date(trimmed);

        return isNaN(date.getTime()) ? null : date.toISOString();
    }

    static DEFAULT_THRESHOLDS = {
        'mg/dL': {
            urgent_low: 54,
            low: 70,
            high: 180,
            urgent_high: 250,
        },
        'mmol/L': {
            urgent_low: 3.0,
            low: 3.9,
            high: 10.0,
            urgent_high: 13.9,
        },
    };

    // Re-exported from trend.js for backward compatibility
    static TREND_MAP = TREND_MAP_DATA;

    static get properties() {
        return {
            hass: { type: Object },
            config: { type: Object },
        };
    }

    /*
     * The sensor a new card starts on, so the picker preview and the editor open
     * on the user's own reading instead of "N/A". The device class is decisive;
     * a unit alone is not, since delta sensors carry the glucose unit too, so
     * there the id has to end the way a known integration names its reading.
     */
    static findGlucoseSensor(states = {}) {
        const sensors = Object.keys(states).filter((id) =>
            id.startsWith('sensor.'),
        );
        const attribute = (id, name) => states[id]?.attributes?.[name];
        const tails = Object.values(VALUE_SUFFIXES);
        return (
            sensors.find(
                (id) =>
                    attribute(id, 'device_class') ===
                    SugarTvCard.GLUCOSE_DEVICE_CLASS,
            ) ||
            sensors.find(
                (id) =>
                    String(
                        attribute(id, 'unit_of_measurement'),
                    ).toLowerCase() in SugarTvCard.UNIT_ALIASES &&
                    tails.some((tail) => siblingEntityId(id, tail, tail)),
            )
        );
    }

    static getStubConfig(hass) {
        // No thresholds here on purpose. A stub is created before the user has
        // picked their sensor, so its unit is unknowable; writing mg/dL numbers
        // would save them into every new card, including mmol ones. setConfig
        // fills the right defaults in once the entity is readable.
        return {
            type: 'custom:sugartv-card',
            glucose_value:
                SugarTvCard.findGlucoseSensor(hass?.states) ||
                'sensor.jane_glucose_value',
            show_prediction: true,
            color_thresholds: true,
        };
    }

    static getConfigForm() {
        // Static, so there is no instance to read a hass from. The language has
        // to come off the frontend itself or every label here is English (#101).
        const language = frontendLanguage();
        const localize = getLocalizer({}, { language });
        const { 'mg/dL': mgdl, 'mmol/L': mmoll } =
            SugarTvCard.DEFAULT_THRESHOLDS;
        return {
            schema: [
                {
                    name: 'glucose_value',
                    required: true,
                    selector: { entity: { domain: 'sensor' } },
                },
                // Overrides, only for when auto-detection misses. The editor
                // offers sensors to pick, never a name to type.
                {
                    name: 'glucose_trend',
                    selector: { entity: { domain: 'sensor' } },
                },
                {
                    name: 'glucose_time',
                    selector: {
                        entity: { domain: 'sensor', device_class: 'timestamp' },
                    },
                },
                {
                    name: 'insulin_value',
                    selector: { entity: { domain: 'sensor' } },
                },
                {
                    name: 'view',
                    default: 'classic',
                    selector: {
                        select: {
                            mode: 'dropdown',
                            options: SugarTvCard.VIEWS.map((view) => ({
                                value: view,
                                label: localize(`editor.view_${view}`),
                            })),
                        },
                    },
                },
                {
                    name: 'show_prediction',
                    // The editor draws an unset switch as off unless told.
                    default: true,
                    selector: { boolean: {} },
                },
                {
                    name: 'relative_time',
                    selector: { boolean: {} },
                },
                {
                    name: 'dim_by_age',
                    selector: { boolean: {} },
                },
                {
                    name: 'color_thresholds',
                    default: true,
                    selector: { boolean: {} },
                },
                {
                    type: 'expandable',
                    name: 'thresholds',
                    title: localize('editor.thresholds_title'),
                    schema: [
                        {
                            type: 'grid',
                            name: '',
                            flatten: true,
                            schema: Object.keys(mgdl).map((name) => ({
                                name,
                                selector: {
                                    number: {
                                        min: 0,
                                        max: 500,
                                        mode: 'box',
                                        step: 'any',
                                    },
                                },
                            })),
                        },
                    ],
                },
            ],
            computeLabel: (schema) => {
                const labels = {
                    glucose_value: localize('editor.glucose_value'),
                    glucose_trend: localize('editor.glucose_trend'),
                    glucose_time: localize('editor.glucose_time'),
                    insulin_value: localize('editor.insulin_value'),
                    view: localize('editor.view'),
                    show_prediction: localize('editor.show_prediction'),
                    relative_time: localize('editor.relative_time'),
                    dim_by_age: localize('editor.dim_by_age'),
                    color_thresholds: localize('editor.color_thresholds'),
                    urgent_low: localize('editor.urgent_low'),
                    low: localize('editor.low'),
                    high: localize('editor.high'),
                    urgent_high: localize('editor.urgent_high'),
                };
                return labels[schema.name] || undefined;
            },
            // Both units: the form is static and cannot know which one the
            // sensor reports, and an mg/dL placeholder misleads a mmol user.
            computeHelper: ({ name }) =>
                name in mgdl
                    ? `${mgdl[name]} ${localize('units.mgdl')} / ${mmoll[
                          name
                      ].toLocaleString(language, {
                          minimumFractionDigits: 1,
                      })} ${localize('units.mmoll')}`
                    : undefined,
        };
    }

    constructor() {
        super();
        this._data = this._getInitialDataState();
        this._valueScale = 1;
        this._onFontsLoaded = () => this.requestUpdate();
    }

    connectedCallback() {
        super.connectedCallback();
        const fontId = 'sugartv-card-font';
        if (!document.getElementById(fontId)) {
            const link = document.createElement('link');
            link.id = fontId;
            link.rel = 'stylesheet';
            link.href =
                'https://fonts.googleapis.com/css2?family=Roboto:wght@400&display=swap';
            document.head.appendChild(link);
        }
        // Every fitted size is measured in the font on screen, which is the
        // fallback until Roboto arrives.
        this._fonts = document.fonts;
        this._fonts?.addEventListener('loadingdone', this._onFontsLoaded);
        // Resizing the slot renders nothing, but moves what fits in it.
        if (globalThis.ResizeObserver) {
            this._resizes = new ResizeObserver(() => this._fit());
            this._resizes.observe(this);
        }
        this._syncAgeTicker();
    }

    disconnectedCallback() {
        super.disconnectedCallback?.();
        this._resizes?.disconnect();
        this._fonts?.removeEventListener('loadingdone', this._onFontsLoaded);
        this._stopAgeTicker();
    }

    /**
     * An age has to be redrawn as it grows, since nothing about the card
     * changes when a minute passes. So does a time that brightens with age,
     * even though its text never changes: the tier it sits in does. A plain
     * clock needs neither, so the timer only runs for the two that do.
     *
     * Called from both connectedCallback and setConfig because their order is
     * not fixed: Lovelace configures a card before attaching it, the editor
     * reconfigures one already attached.
     */
    _syncAgeTicker() {
        const wanted = Boolean(
            (this.config?.relative_time || this.config?.dim_by_age) &&
            this.isConnected,
        );
        if (wanted === Boolean(this._ageTicker)) return;

        if (!wanted) {
            this._stopAgeTicker();
            return;
        }
        // Half the displayed granularity, so the number is never more than
        // thirty seconds behind the truth.
        this._ageTicker = setInterval(() => this.requestUpdate(), 30000);
    }

    _stopAgeTicker() {
        if (!this._ageTicker) return;
        clearInterval(this._ageTicker);
        this._ageTicker = null;
    }

    _getInitialDataState() {
        return {
            value: null,
            // Resolved reading time (attribute, sibling, or HA fallback), not
            // HA's own last_changed. previous_ingest_time is a different clock:
            // it comes from history, which carries HA's ingest time only.
            reading_time: null,
            trend: null,
            unit: SugarTvCard.UNITS.MGDL,
            previous_value: null,
            previous_ingest_time: null,
            previous_trend: null,
            // Active insulin, when an entity is configured: { value, unit } or
            // null. There is nothing to auto-detect from -- the glucose
            // integrations publish no insulin, so a missing config means the
            // line is simply not shown rather than hunted for.
            insulin: null,
        };
    }

    /**
     * The language the card's own words are in, and the fallback for anything
     * Home Assistant has no explicit preference about.
     *
     * Everything that renders a number or a time has to agree on this, and it
     * used to be resolved in four places under three different rules. Two of
     * them stopped at `config.locale` and fell through to the browser, so a
     * Home Assistant running in German with no explicit locale drew the clock
     * as 15:10 from its own language while the reading next to it read 8.1
     * rather than 8,1, taking the decimal separator from the browser. One card,
     * two conventions.
     */
    _locale() {
        return resolveLocale(this.config, this.hass);
    }

    /**
     * Whether to draw the clock as AM/PM.
     *
     * The language does not decide this. Home Assistant has a Time format
     * setting in each user's profile, and its default is "auto-detect from
     * language", which is only a default: someone in the UK running Home
     * Assistant in English is on `en`, and `en` alone means American English to
     * Intl, so the card drew 03:12 PM at a user who had set 24 hours.
     *
     * Mirrors the frontend's own useAmPm, including its sniff: format a 22:00
     * date and see whether a "10" comes out. That is a strange way to ask, but
     * matching it is the point. A card that disagrees with the clock in the
     * Home Assistant header is worse than one that is merely wrong.
     */
    _useAmPm() {
        const format = this.hass?.locale?.time_format;
        if (format === '12') return true;
        if (format === '24') return false;

        // 'system' asks the browser rather than the chosen language; anything
        // else, including a missing setting, follows the language.
        const probeLocale =
            format === 'system'
                ? undefined
                : this.config?.locale || this._locale();
        try {
            return new Date('January 1, 2023 22:00:00')
                .toLocaleString(probeLocale)
                .includes('10');
        } catch (e) {
            return false;
        }
    }

    /**
     * The locale to format numbers against.
     *
     * Also a separate Home Assistant profile setting, and it does not name a
     * language: it names a style, "1.234.567,89". Mirrors the frontend's
     * numberFormatToLocale, which reaches for a language that happens to write
     * numbers that way.
     *
     * A chosen style is read before `config.locale`, matching _useAmPm. One
     * rule covers both: a format Home Assistant was explicitly told to use wins
     * over a language tag, and `locale` decides everything left on auto. The
     * alternative, letting `locale` win here but not for the clock, would draw
     * a 24-hour clock beside an English decimal point on the same card.
     */
    _numberLocale() {
        switch (this.hass?.locale?.number_format) {
            case 'comma_decimal':
                return ['en-US', 'en'];
            case 'decimal_comma':
                return ['de', 'es', 'it'];
            case 'space_comma':
                return ['fr', 'sv', 'cs'];
            case 'quote_decimal':
                return ['de-CH'];
            // 'none' means plain digits with no grouping at all.
            case 'none':
                return 'en-US';
            case 'system':
                return undefined;
            default:
                return this._locale();
        }
    }

    // Home Assistant's "none" number format means no thousands separator at
    // all. Glucose readings never reach four digits, so this only shows up on
    // a misconfigured sensor, but the setting is cheap to honour.
    _groupingOption() {
        return this.hass?.locale?.number_format === 'none'
            ? { useGrouping: false }
            : {};
    }

    _getTrendDescriptions(unit) {
        const isMgdl = unit === SugarTvCard.UNITS.MGDL;
        const localize = getLocalizer(this.config, this.hass);
        const u = isMgdl ? localize('units.mgdl') : localize('units.mmoll');

        // The number locale, not the language one. These are the same numbers
        // the reading is written in, one line apart, so a profile asking for
        // 1.234,56 has to reach the forecast too or the card shows 8.1 above
        // "rise 1,7-2,5" and contradicts itself within one card.
        const nf = (val) =>
            val.toLocaleString(this._numberLocale(), {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
                ...this._groupingOption(),
            });

        const amounts = isMgdl
            ? { slight: '15-30', plain: '30-45', quick: '45' }
            : {
                  slight: `${nf(0.8)}-${nf(1.7)}`,
                  plain: `${nf(1.7)}-${nf(2.5)}`,
                  quick: nf(2.5),
              };
        // A word, so in the language's locale rather than the number one.
        const minutes = SugarTvCard.formatCount(this._locale(), 15, 'minute');
        // `short` is the same forecast for a slot too narrow for the sentence.
        const forecast = (icon, direction, pace) => {
            const quick = pace === 'quick';
            const [mark, sign] =
                direction === 'rise' ? ['> ', '+'] : ['< ', '\u2212'];
            return {
                icon,
                prediction: localize(
                    `predictions.${direction}_${quick ? 'over' : 'in'}`,
                    amounts[pace],
                    u,
                ),
                short: `${quick ? mark : ''}${sign}${amounts[pace]} ${u} / ${minutes}`,
            };
        };

        return {
            rising_quickly: forecast('mdi:chevron-double-up', 'rise', 'quick'),
            rising: forecast('mdi:arrow-up', 'rise', 'plain'),
            rising_slightly: forecast('mdi:arrow-top-right', 'rise', 'slight'),
            steady: { icon: 'mdi:arrow-right' },
            falling_slightly: forecast(
                'mdi:arrow-bottom-right',
                'fall',
                'slight',
            ),
            falling: forecast('mdi:arrow-down', 'fall', 'plain'),
            falling_quickly: forecast(
                'mdi:chevron-double-down',
                'fall',
                'quick',
            ),
            unknown: { icon: 'mdi:help-circle-outline' },
        };
    }

    setConfig(config) {
        if (!SugarTvCard._versionLogged) {
            console.info(
                '%c SUGARTV-CARD %c ' + VERSION,
                'color: white; background: red; font-weight: 700;',
                'color: red; background: white; font-weight: 700;',
            );
            SugarTvCard._versionLogged = true;
        }

        if (!config.glucose_value) {
            throw new Error(
                'You need to define glucose_value in your configuration.',
            );
        }

        // Normalize defaults so the form editor shows correct values
        if (config.color_thresholds === undefined) {
            config = { ...config, color_thresholds: true };
        }

        // Only fill the defaults in once the entity can actually be read.
        // Lovelace calls setConfig before it assigns hass, and guessing mg/dL
        // there bakes those numbers into a mmol card permanently, which makes
        // every in-range reading compare as urgent low.
        const glucoseState = this.hass?.states?.[config.glucose_value];
        if (!config.thresholds && glucoseState) {
            const unit = SugarTvCard.normalizeUnit(
                glucoseState.attributes?.unit_of_measurement,
            );
            config = {
                ...config,
                thresholds: { ...SugarTvCard.DEFAULT_THRESHOLDS[unit] },
            };
        }

        this.config = config;
        this._data = this._data || this._getInitialDataState();
        this._lastHistoryFetch = this._lastHistoryFetch || 0;
        // Null until history has been read; _staleThresholdMs falls back.
        this._cadenceMs = this._cadenceMs || null;
        this._syncAgeTicker();
    }

    willUpdate(changedProperties) {
        if (changedProperties.has('hass') || changedProperties.has('config')) {
            this._updateData();
        }
        // After _updateData, which is where the values these classes read from
        // arrive, and before render, so the host is styled in the same frame as
        // the markup it wraps.
        this._syncHostClasses();
    }

    /*
     * The classes this card puts on its own host, and the only ones it may
     * remove. Anything else up there belongs to somebody else -- Lovelace's
     * edit-mode markers, card_mod, a theme, a parent layout card -- and a card
     * that clears them is a card that breaks tools it has never heard of.
     */
    static HOST_CLASSES = [
        'stale',
        'aging',
        'zone-urgent-low',
        'zone-low',
        'zone-high',
        'zone-urgent-high',
        'view-compact',
    ];

    /*
     * The arrangements the card can draw a reading in. Orientation stays
     * automatic in both, from the shape of the slot; the view only decides
     * where the time goes and how the trend sits beside the number in the row.
     *
     *   classic  time, value, trend and delta on one line.
     *   compact  the time on a line of its own above the value, and the trend
     *            over the delta in a two-line block beside it.
     */
    static VIEWS = ['classic', 'compact'];

    // An unknown or missing view is the classic one, so a typo never blanks
    // the card and every config written before the option existed keeps its look.
    _view() {
        const view = this.config?.view;
        return SugarTvCard.VIEWS.includes(view) ? view : 'classic';
    }

    /**
     * Put the card's own state on the host.
     *
     * In willUpdate rather than in render, which is where this used to sit.
     * Lit contracts render to be free of side effects, and assigning host state
     * from inside it lands the class in the same style recalculation as the
     * element's first computed style -- the shape that left a freshly created
     * card stuck at a CSS transition's start value in v0.13.0 through v0.14.0,
     * carrying .stale while computing to no greyscale at all. Cards that aged
     * in place were fine, which is what made it look like a CSS bug.
     *
     * classList over className, and only over the classes above: the whole
     * attribute used to be overwritten on every render, so any class anyone
     * else had put on the host lived until the next glucose reading.
     */
    _syncHostClasses() {
        /*
         * One read of the ladder, so the two rungs cannot disagree about a
         * clock that moves between them.
         */
        const ageTier = this._readingTier();
        // The lighter fade is opt-in; the stale one is not, and never was.
        const isAging = this.config?.dim_by_age === true && ageTier === 'aging';
        const zoneClass = this._activeZone();

        this.classList.toggle('stale', ageTier === 'stale');
        this.classList.toggle('aging', isAging);
        this.classList.toggle('view-compact', this._view() === 'compact');
        for (const candidate of SugarTvCard.HOST_CLASSES) {
            if (candidate.startsWith('zone-')) {
                this.classList.toggle(candidate, candidate === zoneClass);
            }
        }
    }

    // No readable value means a dead sensor, however recently it died.
    _readingTier() {
        const { value, reading_time } = this._data;
        return this._isReadable(value) ? this._ageTier(reading_time) : 'stale';
    }

    _activeZone() {
        return this.config?.color_thresholds !== false
            ? this._getGlucoseZone(this._data.value)
            : '';
    }

    updated() {
        this._fit();
    }

    _fit() {
        this._measureValueFit();
        this._measureValueWidth();
        this._measureValueDescent();
        this._measureTimeFit();
        this._measureNotes();
    }

    static availableWidth(container, unit) {
        return container.clientWidth - 2 * SugarTvCard.PADDING_UNITS * unit;
    }

    static MIN_NOTE_PX = 9;

    /**
     * Fit the forecast and the insulin line.
     *
     * The stylesheet keeps both at a readable size in short slots, where 2.7u
     * is 4px, but only as far as they still fit on one line, which it works out
     * from their width in ems. Where even that leaves the forecast sentence
     * under MIN_NOTE_PX, its short form is drawn instead.
     */
    _measureNotes() {
        const find = (sel) => this.renderRoot?.querySelector?.(sel);
        const value = find('.value');
        const container = find('.container');

        for (const name of ['insulin', 'prediction']) {
            const note = find(`.${name}`);
            const context = note && SugarTvCard.measuringContextFor(note);
            const fontSize =
                note && parseFloat(getComputedStyle(note).fontSize);
            if (!context || !fontSize) continue;

            // Rounded up, so the line never wraps on a subpixel.
            const ems = (text) =>
                Math.ceil(
                    (context.measureText(text.trim()).width / fontSize) * 10 +
                        1,
                ) / 10;
            let width = ems(note.textContent);

            if (name === 'prediction') {
                const unit = this._valueUnitPx(value);
                const [full, short] = note.children;
                const available = SugarTvCard.availableWidth(container, unit);
                width = ems(full.textContent);
                // Capped at the time's size as in the stylesheet: a card that
                // is small all over has nothing to gain from the short form.
                const wanted = Math.min(
                    SugarTvCard.MIN_NOTE_PX,
                    SugarTvCard.TIME_UNITS * unit,
                );
                const useShort =
                    SugarTvCard.NOTE_UNITS * unit < wanted &&
                    available / width < wanted;
                note.classList.toggle('is-short', useShort);
                if (useShort) width = ems(short.textContent);
            }
            if (note.style.getPropertyValue('--note-em') !== String(width)) {
                note.style.setProperty('--note-em', String(width));
            }
        }
    }

    /**
     * Shrink the reading time when its phrasing will not fit beside the number.
     *
     * "14 min. ago" fits anywhere. "14 perccel ezelőtt" and "for 14 min siden"
     * do not: at 420px they overran the card by 68 and 51 pixels, and since the
     * line may not wrap, the overflow was clipped on both edges, taking the
     * first digit of the reading with it.
     *
     * The time gives way rather than the reading. Sizing the whole card down
     * would let a wordy timestamp shrink the number the card exists to show,
     * and the number is the point; the time is context.
     *
     * Computed from the string's natural width rather than its rendered one, so
     * the result does not depend on the scale currently applied and cannot
     * oscillate: measure what the phrase would take unscaled, subtract what
     * everything else on the line needs, and scale to what is left.
     */
    _measureTimeFit() {
        const wrapper = this.renderRoot?.querySelector?.('.wrapper');
        const container = this.renderRoot?.querySelector?.('.container');
        const line = this.renderRoot?.querySelector?.('.line');
        const time = this.renderRoot?.querySelector?.('.time');
        const value = this.renderRoot?.querySelector?.('.value');
        const text = time?.textContent?.trim();
        if (!wrapper || !container || !line || !value || !text) return;

        const unit = this._valueUnitPx(value);
        const available = SugarTvCard.availableWidth(container, unit);
        // Read off the markup rather than the config, so the fit follows
        // wherever render() put the time: on a line of its own it shares the
        // width with nothing and may take all of it.
        const others = line.contains(time)
            ? line.getBoundingClientRect().width -
              time.getBoundingClientRect().width
            : 0;
        if (!unit || !(available > 0)) return;

        const context = SugarTvCard.measuringContext();
        if (!context) return;
        const style = getComputedStyle(time);
        const unscaled = SugarTvCard.TIME_UNITS * unit;
        context.font = `${style.fontWeight} ${unscaled}px ${style.fontFamily}`;
        const natural = context.measureText(text).width;
        if (!natural) return;

        const scale = Math.min(
            1,
            Math.max(
                SugarTvCard.MIN_TIME_SCALE,
                (available - others) / natural,
            ),
        );
        const rounded = Math.round(scale * 100) / 100;
        if (rounded === this._timeScale) return;

        this._timeScale = rounded;
        wrapper.style.setProperty('--time-scale', String(rounded));
    }

    /*
     * The column sizes --u from a width budget, and a budget wide enough for the
     * widest reading anyone might see wastes about a fifth of the width on an
     * ordinary mg/dL number. Measuring is the only way to know the real figure:
     * it depends on the font and the theme, neither of which CSS can be asked
     * about, and hard-coding a per-character constant is exactly the kind of
     * magic number that keeps going stale.
     *
     * Text width scales linearly with font-size, so width-per-unit is a property
     * of the string alone. One measurement gives it and the budget follows: a
     * new --u changes the measured width and the font-size by the same factor,
     * so the ratio comes out identical and nothing oscillates.
     *
     * The budget is sized for the widest reading the CURRENT UNIT can produce,
     * not for the reading on screen. Sizing it per reading would fill the card
     * slightly better, but the number would jump a quarter of its size the
     * moment a reading crossed 99 to 100, which is the same restlessness
     * tabular figures were added to remove.
     */
    _measureValueWidth() {
        const wrapper = this.renderRoot?.querySelector?.('.wrapper');
        const value = this.renderRoot?.querySelector?.('.value');
        if (!wrapper || !value) return;
        // A word's per-character width says nothing about a number's. The word
        // is fitted to the budget instead (_measureValueFit), which stays put.
        if (!this._isReadable(this._data?.value)) return;

        const text = value.textContent?.trim();
        if (!text) return;

        const unit = this._valueUnitPx(value);
        const width = value.getBoundingClientRect().width;
        if (!unit || !width) return;

        // Tabular figures give every glyph the same advance, so a per-character
        // width taken from whatever is on screen holds for any other reading.
        const perChar = width / text.length / unit;
        const widthInUnits = perChar * this._widestChars();
        if (!Number.isFinite(widthInUnits) || widthInUnits <= 0) return;

        // Container padding is 5u a side, plus a unit of slack so a subpixel
        // measurement can never push the glyphs into the padding.
        const budget =
            Math.ceil((widthInUnits + 2 * SugarTvCard.PADDING_UNITS + 1) * 10) /
            10;
        if (budget === this._valueWidthBudget) return;

        this._valueWidthBudget = budget;
        wrapper.style.setProperty('--tall-w', String(budget));
    }

    /**
     * How far the reading's ink drops below its own box, in units.
     *
     * The stylesheet trims .value to the alphabetic baseline so that the space
     * above the number matches the space below it. Digits sit on that baseline,
     * so for a mg/dL reading the trim is exact. A decimal comma does not: it
     * hangs below the baseline, outside the trimmed box, and in a locale that
     * writes 11,4 it dropped far enough to land on the forecast line under it.
     * Measured on a wide card, the ink ran 26px past the box against a 13px
     * gap, so the comma sat on the text.
     *
     * Measure the ink, not the box, and measure it with canvas. A Range looks
     * like the tool for this and is not: its rect is the font's line box, which
     * reports the same 4.86u under "205" as under "11,4" because it describes
     * the font rather than the glyphs. measureText's actualBoundingBoxDescent
     * is the ink, and it separates them properly: 0.2u for digits, 2.84u once a
     * comma is there.
     *
     * Reading it off the glyphs rather than testing for a comma means it holds
     * for whatever separator a locale writes, and costs nothing on the cards
     * that have no descender, which is every mg/dL one.
     *
     * Like the width budget this is scale-invariant, because the ink and the
     * font size grow together, so expressing it in units cannot oscillate.
     */
    _measureValueDescent() {
        const wrapper = this.renderRoot?.querySelector?.('.wrapper');
        const value = this.renderRoot?.querySelector?.('.value');
        const text = value?.textContent?.trim();
        if (!wrapper || !text) return;

        const unit = this._valueUnitPx(value);
        const context = unit && SugarTvCard.measuringContextFor(value);
        if (!context) return;

        const ink = context.measureText(text).actualBoundingBoxDescent;
        if (!Number.isFinite(ink)) return;

        const descent = Math.round(Math.max(0, ink / unit) * 100) / 100;
        if (descent === this._valueDescent) return;

        this._valueDescent = descent;
        wrapper.style.setProperty('--value-descent', String(descent));
    }

    /**
     * Shrink the not-available word to the width of the widest reading.
     *
     * --u is sized so a number fits beside the time and the trend, and the line
     * may not wrap. A word in the number's place ("nedostupné", "Ikke
     * tilgæng.", "غير متاح") overran the card and was clipped at both edges.
     * Giving the word exactly the width the widest reading would take leaves
     * every other measurement where a number would put it.
     *
     * Both widths are measured in the same font, so their ratio does not depend
     * on the scale already applied and cannot oscillate.
     */
    _measureValueFit() {
        const wrapper = this.renderRoot?.querySelector?.('.wrapper');
        const value = this.renderRoot?.querySelector?.('.value');
        const text = value?.textContent?.trim();
        if (!wrapper || !text) return;

        let scale = 1;
        if (!this._isReadable(this._data?.value)) {
            const context = SugarTvCard.measuringContextFor(value);
            if (!context) return;
            const natural = context.measureText(text).width;
            const widest = context.measureText(
                '0'.repeat(this._widestChars()),
            ).width;
            if (!natural || !widest) return;
            // Floored, so rounding can never hand back the overflow.
            scale = Math.min(1, Math.floor((widest / natural) * 100) / 100);
        }
        if (scale === this._valueScale) return;

        this._valueScale = scale;
        wrapper.style.setProperty('--value-scale', String(scale));
    }

    /*
     * One --u in pixels. .value is defined as 20u times --value-scale, which is
     * how --u is recovered: the custom property itself reads back as the
     * unresolved min() expression.
     */
    _valueUnitPx(value) {
        const fontSize = parseFloat(getComputedStyle(value).fontSize);
        return fontSize / (SugarTvCard.VALUE_UNITS * this._valueScale) || 0;
    }

    _widestChars() {
        return this._data?.unit === SugarTvCard.UNITS.MMOLL
            ? SugarTvCard.WIDEST_MMOL_CHARS
            : SugarTvCard.WIDEST_MGDL_CHARS;
    }

    // One canvas for the life of the page. Measuring is cheap; allocating a
    // canvas per render is not, and this runs on every update.
    static measuringContext() {
        if (SugarTvCard._measuringContext !== undefined) {
            return SugarTvCard._measuringContext;
        }
        try {
            SugarTvCard._measuringContext = document
                .createElement('canvas')
                .getContext('2d');
        } catch (e) {
            SugarTvCard._measuringContext = null;
        }
        return SugarTvCard._measuringContext;
    }

    // The shared canvas, set to the font an element renders in.
    static measuringContextFor(element) {
        const context = SugarTvCard.measuringContext();
        if (!context) return null;
        const style = getComputedStyle(element);
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return context;
    }

    _updateData() {
        if (!this.hass || !this.config) {
            return;
        }

        const { glucose_value } = this.config;

        if (!this._validateEntities(glucose_value)) {
            return;
        }

        const currentState = this._getCurrentState(glucose_value);

        this._updateCurrentData(currentState);
        this._data.insulin = this._readInsulin();
        this._fetchPreviousFromHistory();
    }

    /*
     * Active insulin (#109), read from the entity the user pointed at.
     *
     * Deliberately not auto-detected. Every sibling the card finds on its own
     * -- trend, reading time -- is context the card needs to render the
     * glucose correctly, so finding it is a fix. This is an extra line of
     * layout instead, and one that appears without being asked for reads as
     * the card growing a row overnight. Most glucose integrations publish no
     * insulin anyway, and on pump integrations (Carelink's
     * `sensor.*active_insulin`, Tandem's `sensor.*active_insulin_iob`) the
     * entity is found by the user in the editor rather than guessed at by the
     * card.
     *
     * The unit comes off the entity when it carries one, falling back to "U",
     * because Carelink publishes the sensor without a unit at all. The state
     * is parsed, not displayed raw, so a locale decimal comma in a template
     * sensor does not end up inside a number the card formats itself.
     */
    _readInsulin() {
        const entityId = this.config?.insulin_value;
        if (!entityId) return null;

        const state = this.hass?.states?.[entityId];
        if (!state || !this._isValidValue(state.state)) return null;

        const value = SugarTvCard.parseNumber(state.state);
        if (!Number.isFinite(value)) return null;

        const unit = state.attributes?.unit_of_measurement;
        return {
            value,
            unit: typeof unit === 'string' && unit.trim() ? unit.trim() : 'U',
        };
    }

    /*
     * The line above the reading: "Active insulin 1.25 U", phrased by the
     * same translation table as the forecast. Two decimals fixed, so the line
     * holds a steady width across readings the way the reading does; insulin
     * doses move in halves and quarters and a whole unit would hide exactly
     * the detail the line exists to show.
     */
    static RTL_LANGUAGES = ['ar', 'fa', 'he', 'ur'];

    static baseLanguage(locale) {
        return String(locale || 'en')
            .split('-')[0]
            .toLowerCase();
    }

    static isRtl(locale) {
        if (locale && typeof Intl?.Locale === 'function') {
            try {
                const loc = new Intl.Locale(locale);
                const info = loc.getTextInfo?.() || loc.textInfo;
                if (info?.direction) return info.direction === 'rtl';
            } catch (e) {
                // fall back to static RTL list
            }
        }
        return SugarTvCard.RTL_LANGUAGES.includes(
            SugarTvCard.baseLanguage(locale),
        );
    }

    _insulinText() {
        const { insulin } = this._data;
        if (!insulin) return '';

        const sign = insulin.value < 0 ? '\u2212' : '';
        const abs = Math.abs(insulin.value).toLocaleString(
            this._numberLocale(),
            {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
                ...this._groupingOption(),
            },
        );
        const number = `${sign}${abs}`;
        const isRtl = SugarTvCard.isRtl(this._locale());
        return getLocalizer(this.config, this.hass)(
            'insulin.active',
            isRtl ? `\u200e${number}` : number,
            insulin.unit,
        );
    }

    _validateEntities(glucose_value) {
        if (!this.hass.states[glucose_value]) {
            this._data = {
                ...this._getInitialDataState(),
                value: null,
                reading_time: null,
                trend: 'unknown',
                unit: SugarTvCard.UNITS.MGDL,
            };
            return false;
        }
        return true;
    }

    _getCurrentState(glucose_value) {
        const glucoseState = this.hass.states[glucose_value];
        const trend = this._resolveTrend(glucose_value, glucoseState);

        return {
            value: glucoseState.state,
            unit: SugarTvCard.normalizeUnit(
                glucoseState.attributes?.unit_of_measurement,
            ),
            reading_time: this._resolveTimestamp(glucose_value, glucoseState),
            trend,
        };
    }

    // When the reading was last confirmed — not when the value last moved.
    // A steady glucose level keeps last_changed frozen, which made a live
    // sensor read as stale and suppressed the delta.
    //
    // last_updated is only a partial fallback: HA advances it when the state
    // OR any attribute changes, so it helps for integrations that publish a
    // varying attribute (Nightscout ships delta/direction), but stays frozen
    // alongside last_changed when a poll rewrites a byte-identical state. HA
    // tracks those in last_reported, which the websocket never sends to the
    // frontend, so an integration-supplied time is the only reliable source.
    //
    // Each candidate is validated differently on purpose. A rejected one falls
    // through to last_updated, which can read fresher than reality, so only
    // reject a value that is more likely wrong than merely stale.
    _resolveTimestamp(glucose_value, glucoseState) {
        const fallback =
            glucoseState.last_updated || glucoseState.last_changed || null;

        const picked = SugarTvCard.parseTimestamp(
            this.hass?.states?.[this.config?.glucose_time]?.state,
        );
        if (picked) return picked;

        const attributes = glucoseState.attributes || {};
        const configured = this.config?.timestamp_attribute;
        if (configured) {
            return (
                SugarTvCard.parseTimestamp(attributes[configured]) || fallback
            );
        }

        for (const name of SugarTvCard.TIMESTAMP_ATTRIBUTES) {
            const parsed = SugarTvCard.parseTimestamp(attributes[name]);
            if (parsed) return parsed;
        }

        return (
            this._nightscoutDate(attributes) ||
            this._timestampFromSibling(glucose_value) ||
            fallback
        );
    }

    // Nightscout publishes the reading time as `date`. That name is a generic
    // HA constant shared by unrelated domains, so only trust it on an entity
    // that also carries Nightscout's own companion attributes.
    //
    // Test key presence, not value: the integration writes all four keys on
    // every update whatever the server returned, so `delta` is null on a real
    // install (Nightscout computes it client-side and never sends it) and
    // `direction` is null when no trend is known. A truthiness check would
    // reject exactly the readings this exists to date.
    _nightscoutDate(attributes) {
        const looksLikeNightscout =
            attributes.device_class === SugarTvCard.GLUCOSE_DEVICE_CLASS &&
            'date' in attributes &&
            'direction' in attributes &&
            'delta' in attributes;
        return looksLikeNightscout
            ? SugarTvCard.parseTimestamp(attributes.date)
            : null;
    }

    _timestampFromSibling(glucose_value) {
        const states = this.hass?.states;
        if (!states) return null;

        for (const [valueTail, timeTail] of SugarTvCard.TIMESTAMP_SIBLINGS) {
            const id = siblingEntityId(glucose_value, valueTail, timeTail);
            if (!id) continue;
            const parsed = SugarTvCard.parseTimestamp(states[id]?.state);
            if (parsed) return parsed;
        }

        for (const [valueTail, ageTail] of SugarTvCard.AGE_SIBLINGS) {
            const id = siblingEntityId(glucose_value, valueTail, ageTail);
            if (!id) continue;
            const sibling = states[id];
            const minutes = Number(sibling?.state);
            if (!Number.isFinite(minutes)) continue;
            if (minutes < 0 || minutes > SugarTvCard.MAX_SIBLING_AGE_MINUTES) {
                continue;
            }

            // Count back from when the sibling reported that age, not from the
            // wall clock: an integration that stops polling freezes the age,
            // and counting from now would hold the reading permanently fresh.
            const reportedAt = SugarTvCard.parseTimestamp(
                sibling.last_updated || sibling.last_changed,
            );
            if (!reportedAt) continue;

            return new Date(
                new Date(reportedAt).getTime() - minutes * 60000,
            ).toISOString();
        }

        return null;
    }

    _resolveTrend(glucose_value, glucoseState) {
        return resolveTrend(
            glucose_value,
            glucoseState,
            this.config,
            this.hass,
        );
    }

    _normalizeTrend(rawTrend) {
        return normalizeTrend(rawTrend);
    }

    _updateCurrentData(currentState) {
        Object.assign(this._data, currentState);
    }

    async _fetchPreviousFromHistory() {
        const now = Date.now();
        // Throttle: fetch at most once per 30 seconds
        if (now - this._lastHistoryFetch < 30000) {
            return;
        }
        this._lastHistoryFetch = now;

        try {
            const entityId = this.config.glucose_value;
            // Fetch up to 25 mins of history to ensure we catch previous readings even from 15m sensors
            const startTime = new Date(now - 25 * 60 * 1000).toISOString();
            const endTime = new Date(now).toISOString();

            const history = await this.hass.callWS({
                type: 'history/history_during_period',
                start_time: startTime,
                end_time: endTime,
                entity_ids: [entityId],
                minimal_response: true,
                no_attributes: true,
            });

            const states = history[entityId];
            if (!states || states.length < 2) {
                return;
            }

            // Find the state closest to ~5 minutes before the current reading.
            // reading_time may be a sensor-supplied measurement time while the
            // history entries below are HA ingest times; the two can differ by
            // the ingest lag, which is why the previous field is named for its
            // source rather than matched to this one.
            const currentTime =
                new Date(this._data.reading_time).getTime() / 1000; // epoch seconds
            const targetTime = currentTime - 5 * 60; // 5 min before current reading
            let previousState = null;
            let bestDiff = Infinity;
            const seenTimes = [];

            for (const state of states) {
                if (!this._isValidValue(state.s)) continue;

                const stateTime = state.lu || state.lc || state.t; // Support HA versions
                if (!stateTime) continue;
                seenTimes.push(stateTime * 1000);

                // Skip the current state — we need a different reading
                if (Math.abs(stateTime - currentTime) < 1) continue;

                const diff = Math.abs(stateTime - targetTime);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    previousState = state;
                }
            }

            // Keep the last known cadence when this window was too sparse to
            // measure one: a flat stretch is exactly when the reading is most
            // likely to look stuck, and reverting to the 15 minute fallback
            // there would widen the window at the worst moment.
            const cadence = SugarTvCard.cadenceFromHistory(seenTimes);
            if (cadence) {
                this._cadenceMs = cadence;
                this.requestUpdate();
            }

            if (previousState) {
                this._data.previous_value = previousState.s;
                // History carries HA's ingest time, not the measurement time:
                // the query asks for no_attributes, so a sensor-supplied
                // timestamp is not available for previous readings.
                this._data.previous_ingest_time = SugarTvCard.parseTimestamp(
                    previousState.lu || previousState.lc || previousState.t,
                );
                this.requestUpdate();
            }
        } catch (e) {
            // History API may not be available (e.g. recorder disabled)
            // Delta will simply not show — graceful degradation
        }
    }

    _formatTime(timestamp) {
        const localize = getLocalizer(this.config, this.hass);
        if (
            !timestamp ||
            timestamp === 'unknown' ||
            timestamp === 'unavailable'
        ) {
            return localize('common.default_time');
        }

        const locale = this._locale();

        // A null age means this engine cannot phrase one in this language. Fall
        // through to the clock rather than to English: the rest of the card is
        // translated, and one English phrase among it reads as a bug.
        if (this.config?.relative_time) {
            const age = this._formatAge(timestamp, locale);
            if (age) return age;
        }

        // hour12 has to be stated: left to Intl it follows the locale, which
        // is exactly the assumption Home Assistant's own setting overrides.
        const amPm = this._useAmPm();
        const options = {
            hour: amPm ? 'numeric' : '2-digit',
            minute: '2-digit',
            hour12: amPm,
            // The profile can ask for the server's time zone instead of the
            // browser's.
            timeZone:
                this.hass?.locale?.time_zone === 'server'
                    ? this.hass.config?.time_zone
                    : undefined,
        };

        return new Date(timestamp).toLocaleTimeString(locale, options);
    }

    /**
     * How old the reading is, in place of a clock reading, for a card read at a
     * glance across a room where the absolute time is one subtraction away from
     * the answer the user actually wants (#94, point 1).
     *
     * The wording is each language's own abbreviated phrasing, "3 min. ago",
     * "3 мин. назад", "vor 3 Min.". Anything under a minute reads "now" in the
     * local language.
     *
     * Returns null when this engine cannot phrase an age in this language, so
     * the caller can show the clock instead.
     */
    _formatAge(timestamp, locale) {
        const ms = Date.now() - new Date(timestamp).getTime();
        if (!Number.isFinite(ms)) return null;
        if (!SugarTvCard.hasRelativeTimeData(locale)) return null;

        // Everything below a minute lands here, including the negative age a
        // sensor clock running ahead of the browser produces. Both want the
        // same answer: "in 2 minutes" on a glucose card reads as a malfunction.
        const minutes = Math.round(ms / 60000);
        if (minutes < 1) {
            return new Intl.RelativeTimeFormat(locale || undefined, {
                numeric: 'auto',
            }).format(0, 'second');
        }

        // Past the hour mark the minute count stops being readable at a glance,
        // and an age that long only happens on a sensor that has stopped.
        return minutes < 60
            ? SugarTvCard.formatAgo(locale, minutes, 'minute')
            : SugarTvCard.formatAgo(locale, Math.round(minutes / 60), 'hour');
    }

    /**
     * Whether this engine actually has age wording for this language.
     *
     * Intl never fails: asked for a language its build has no data for, it
     * quietly answers in English. That is worse than it sounds here, because
     * the card ships its own translations for all of Home Assistant's
     * languages, so the result is a Georgian card with one English phrase in
     * it. What gives the miss away is resolvedOptions, which reports the locale
     * Intl actually fell back to.
     *
     * Both formatters have to be asked, because the card uses both: the unit
     * abbreviation for a count of minutes, and RelativeTimeFormat for the "now"
     * under a minute. Their data sets are separate, so one can be present
     * without the other.
     *
     * This is a property of the running engine, not of the language: a browser
     * built with the full ICU data set has all of these, a trimmed one does
     * not. So ask at runtime rather than carrying a list.
     */
    static hasRelativeTimeData(locale) {
        if (!locale) return true;
        const speaks = (resolved) =>
            SugarTvCard.baseLanguage(resolved) ===
            SugarTvCard.baseLanguage(locale);
        try {
            return (
                speaks(
                    new Intl.RelativeTimeFormat(locale).resolvedOptions()
                        .locale,
                ) &&
                speaks(
                    new Intl.NumberFormat(locale, {
                        style: 'unit',
                        unit: 'minute',
                    }).resolvedOptions().locale,
                )
            );
        } catch (e) {
            return false;
        }
    }

    /**
     * "3 min ago" in the language's own words.
     *
     * The tensed phrasing, not a bare "3 min", because this replaces a
     * timestamp on a card full of numbers and a count with no tense reads as a
     * duration rather than an age. Home Assistant's own relativeTime helper
     * offers both and this is its default; the bare form is what it produces
     * only when a caller passes includeTense: false.
     *
     * Short rather than long: "3 minutes ago" runs to nearly three times the
     * width of the clock it replaces, and this sits beside the reading. Short
     * also turns out to be the style CLDR keeps unsigned. It is `narrow` that
     * renders as "-3 мин" in several languages, where a minus beside a glucose
     * value reads as a negative number, and that trap is what this chain
     * guards: widen to long if short comes back signed, and fall back to the
     * untensed count if even long is (Swiss German, alone among the 64).
     *
     * numeric: 'auto' matches Home Assistant, so the card and the rest of the
     * interface phrase an age the same way.
     */
    static formatAgo(locale, amount, unit) {
        try {
            for (const style of SugarTvCard.stylesFor(locale)) {
                const text = new Intl.RelativeTimeFormat(locale || undefined, {
                    numeric: 'auto',
                    style,
                }).format(-amount, unit);
                // ASCII hyphen, U+2212 minus, U+2013 en dash.
                if (!/^[-−–+]/.test(text.trim())) {
                    return SugarTvCard.trimAbbreviationDots(text);
                }
            }
            return SugarTvCard.formatCount(locale, amount, unit);
        } catch (e) {
            return null;
        }
    }

    // "15 min", with no tense.
    static formatCount(locale, amount, unit) {
        return SugarTvCard.trimAbbreviationDots(
            new Intl.NumberFormat(locale || undefined, {
                style: 'unit',
                unit,
                unitDisplay: 'short',
            }).format(amount),
        );
    }

    /**
     * Which phrasings to try, shortest first.
     *
     * Short everywhere except where the abbreviation is marked by something
     * that cannot be dropped. Hebrew abbreviates with a geresh, "דק׳", and the
     * geresh is what says it is an abbreviation at all: strip it and "דק" is a
     * different Hebrew word. So Hebrew asks for the full "דקות" instead, which
     * needs no mark. Longer, but the card scales the phrase to fit anyway, and
     * the alternative is a word that means something else.
     */
    static SPELLED_OUT = ['he'];

    static stylesFor(locale) {
        return SugarTvCard.SPELLED_OUT.includes(
            SugarTvCard.baseLanguage(locale),
        )
            ? ['long']
            : ['short', 'long'];
    }

    /**
     * Drop the stop CLDR puts after an abbreviated unit, so the card reads
     * "14 min ago" rather than "14 min. ago".
     *
     * 26 of the 64 languages carry one, and they do not all spell it with a
     * full stop: Hindi uses U+0970, the Devanagari abbreviation sign, which
     * reads as a dot and would otherwise survive a naive strip.
     *
     * Applied to every language, including the few where the abbreviation is a
     * clipped word and the stop is part of its spelling, so German renders
     * "vor 14 Min". That is a deliberate call for an even look across the card,
     * not an oversight.
     */
    static ABBREVIATION_STOPS = /[.\u0970\u2024\u06d4](?=\s|$)/g;

    /*
     * Hebrew's singular comes back as "לפני דקה (1)", the word followed by the
     * numeral in brackets, in every style and both numeric modes. It is the
     * only language that does it, and since the card shows a one-minute age
     * constantly it would be on screen most of the time. "לפני דקה" already
     * says "a minute ago"; the bracketed 1 adds nothing.
     */
    static TRAILING_NUMERAL = /\s*\(\d+\)\s*$/;

    static trimAbbreviationDots(text) {
        return (
            text
                // Only a mark that ends a word, never one inside a number.
                .replace(SugarTvCard.ABBREVIATION_STOPS, '')
                .replace(SugarTvCard.TRAILING_NUMERAL, '')
        );
    }

    _calculateDelta() {
        const { value, previous_value, reading_time, previous_ingest_time } =
            this._data;

        if (
            !this._isValidValue(value) ||
            !this._isValidValue(previous_value) ||
            reading_time === previous_ingest_time
        ) {
            return null;
        }

        // reading_time and previous_ingest_time are different clocks (see
        // _fetchPreviousFromHistory); the gap is the ingest lag, small enough
        // that the 9-minute gate below still holds.
        const timeDiff = Math.abs(
            new Date(reading_time) - new Date(previous_ingest_time),
        );
        if (timeDiff >= 540000) {
            // Strictly 9 minutes: delta makes sense only for standard ~5min CGM intervals
            return null;
        }

        const currentValue = SugarTvCard.parseNumber(value);
        const previousValue = SugarTvCard.parseNumber(previous_value);

        if (isNaN(currentValue) || isNaN(previousValue)) {
            return null;
        }

        const delta = currentValue - previousValue;
        const locale = this._locale();
        const isMmol = this._data.unit === SugarTvCard.UNITS.MMOLL;

        const roundedAbs = isMmol
            ? Math.round(Math.abs(delta) * 10) / 10
            : Math.round(Math.abs(delta));
        const formatOpts = isMmol
            ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
            : {};
        const absFormatted = roundedAbs.toLocaleString(this._numberLocale(), {
            ...formatOpts,
            ...this._groupingOption(),
        });

        // Exact equality: drop the sign so "no change" is visually distinct
        // from sub-unit drift (+0 / -0 still preserve direction).
        if (delta === 0) {
            return absFormatted;
        }

        /*
         * An ASCII plus and a real minus, not the fullwidth ＋ and － this used
         * to draw. Those are CJK-width glyphs: measured against the card's own
         * font they advance 29.9px where a digit advances 16.6, so "＋0,3" ran
         * wide enough to wrap between the sign and its number in a narrow slot,
         * leaving the sign stranded on a line of its own. U+2212 is the minus
         * proper rather than a hyphen, and it matches the digit advance, which
         * is what keeps the sign optically attached under tabular figures.
         */
        const sign = delta > 0 ? '+' : '\u2212';
        return `${sign}${absFormatted}`;
    }

    // HA reports a missing reading with one of two sentinel states.
    static isValidValue(value) {
        return value && value !== 'unknown' && value !== 'unavailable';
    }

    /*
     * A sensor state as a number, tolerating the locale decimal comma a
     * template sensor can publish. NaN when the state is not a number at
     * all; the sentinel states are the caller's job to reject first.
     */
    static parseNumber(raw) {
        return parseFloat(String(raw).replace(',', '.'));
    }

    _isValidValue(value) {
        return SugarTvCard.isValidValue(value);
    }

    // Whether the value renders as a number rather than the not-available word.
    _isReadable(value) {
        return (
            this._isValidValue(value) && !isNaN(SugarTvCard.parseNumber(value))
        );
    }

    /**
     * Recover the sensor's polling interval from the gaps between its history
     * entries.
     *
     * Take the MEDIAN gap, not the average and not the smallest.
     *
     * The average is wrong because Home Assistant writes no history entry when
     * a reading repeats, so a flat stretch leaves a double-width hole and drags
     * the mean upward on exactly the stretches where a stuck sensor most needs
     * catching. The median ignores that hole outright: it is one gap among
     * many, and a middle value does not move when an outlier grows.
     *
     * The smallest was wrong for the mirror reason, which is what shipped and
     * what #94's dimming exposed. The MIN_CADENCE_MS floor only rejects gaps
     * under a minute, so one poll landing 90 seconds after the last — a retry,
     * a restart, an availability blip — cleared the floor and became the
     * cadence for the whole card. A single anomaly in 25 minutes of history
     * redefined a 5 minute sensor as a 90 second one, which is a 4.5 minute
     * stale window and a 90 second fade window: only "now" ever read as current.
     * The typical gap is what the sensor does; the smallest is whatever went
     * wrong most recently.
     *
     * The lower of the two middles on an even count, so a mixed window resolves
     * toward the tighter reading: a cadence may only tighten staleness.
     */
    static cadenceFromHistory(timestampsMs) {
        const sorted = [...new Set(timestampsMs)].sort((a, b) => a - b);
        if (sorted.length < 2) return null;

        const gaps = [];
        for (let i = 1; i < sorted.length; i++) {
            const gap = sorted[i] - sorted[i - 1];
            if (gap >= SugarTvCard.MIN_CADENCE_MS) gaps.push(gap);
        }
        if (!gaps.length) return null;

        gaps.sort((a, b) => a - b);
        return gaps[Math.floor((gaps.length - 1) / 2)];
    }

    // The cadence to reason with before history has been read, or when the
    // recorder is off. Stated as an interval rather than as a window, so the
    // threshold below is derived the same way whether the cadence was measured
    // or defaulted, rather than being a window in one case and a product in the
    // other.
    //
    // Divided by STALE_INTERVALS by name, not by the 3 it happens to equal, so
    // that "with no history the card still goes stale at exactly
    // STALE_FALLBACK_MS" holds by construction rather than by coincidence.
    static DEFAULT_CADENCE_MS =
        SugarTvCard.STALE_FALLBACK_MS / SugarTvCard.STALE_INTERVALS;

    _cadenceOrDefault() {
        return this._cadenceMs || SugarTvCard.DEFAULT_CADENCE_MS;
    }

    // The window after which a reading stops being trustworthy. Derived from
    // the sensor's own cadence where history allows, so that "stale" means the
    // same number of missed polls on a 1 minute sensor as on a 5 minute one.
    _staleThresholdMs() {
        return Math.min(
            this._cadenceOrDefault() * SugarTvCard.STALE_INTERVALS,
            SugarTvCard.STALE_FALLBACK_MS,
        );
    }

    // Intervals a reading may be old before the card starts fading it. One
    // missed poll is worth showing but not worth alarming about, so this is
    // where the fade begins, deepening into the full stale fade at
    // STALE_INTERVALS.
    static AGING_INTERVALS = 1;

    // The window after which the card begins to fade. Bounded ABOVE by the
    // stale window, which the cap can bring below one interval on a very slow
    // sensor: the fade must never start after the card is already stale.
    _agingThresholdMs() {
        return Math.min(
            this._cadenceOrDefault() * SugarTvCard.AGING_INTERVALS,
            this._staleThresholdMs(),
        );
    }

    /**
     * Where a reading sits on the age ladder: 'current', 'aging' or 'stale'.
     *
     * The fade runs ONE WAY, toward staleness. A current reading is the healthy
     * state and is drawn at full strength; the card loses contrast as the
     * reading ages and loses the most once it is stale. The first cut of this
     * ran backwards — it faded the timestamp WHILE the reading was current
     * (#94, point 2) — which spent the card's only "something is off" signal on
     * "nothing is off", and made a working sensor look like the exception.
     * Anything added here has to keep the ordering monotonic: older is never
     * brighter.
     *
     * 'current' is the rung the card draws NOTHING for. Full strength is its
     * ordinary appearance, and the other two rungs are departures from it. It
     * is named anyway so the ladder is total: a caller can switch on three
     * rungs and be sure it has covered the reading.
     *
     * Staleness is asked FIRST, so the rungs cannot overlap even if the two
     * windows are ever mis-ordered, which makes a stale card wearing the
     * lighter fade unreachable by construction rather than by arithmetic.
     *
     * An unreadable timestamp is stale. It is the one answer that cannot
     * mislead: a card that says nothing is known reads as broken, which it is.
     */
    _ageTier(timestamp) {
        if (!this._isValidValue(timestamp)) return 'stale';

        const age = Date.now() - new Date(timestamp).getTime();
        if (age > this._staleThresholdMs()) return 'stale';
        if (age > this._agingThresholdMs()) return 'aging';
        return 'current';
    }

    /**
     * The trend in words, for the screen reader.
     *
     * This used to print the card's internal key with the underscores taken
     * out, so a Russian or Japanese user heard "rising quickly" in English. The
     * key was never a translation, it was an identifier that happened to read
     * as English.
     *
     * Home Assistant already has these seven, translated by its own
     * translators, under the Dexcom integration's glucose trend sensor. Asking
     * for them costs nothing and keeps the card saying what the rest of Home
     * Assistant says about the same sensor. The humanised key remains the
     * fallback, for an install without that integration's strings loaded.
     */
    static TREND_STATE_KEY =
        'component.dexcom.entity.sensor.glucose_trend.state.';

    _trendLabel(trend, localize = getLocalizer(this.config, this.hass)) {
        const key = trend && String(trend).toLowerCase();
        if (!key || key === 'unknown') return '';
        if (!this.config?.locale) {
            const translated = this.hass?.localize?.(
                SugarTvCard.TREND_STATE_KEY + key,
            );
            if (translated) return translated;
        }
        const fallbackKey = `trends.${key}`;
        const own = localize(fallbackKey);
        return own !== fallbackKey ? own : key.replace(/_/g, ' ');
    }

    _handleKeydown(event) {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this._handleTap();
        }
    }

    _handleTap() {
        const entityId = this.config.glucose_value;
        if (!entityId) return;

        const event = new CustomEvent('hass-more-info', {
            bubbles: true,
            composed: true,
            detail: { entityId },
        });
        this.dispatchEvent(event);
    }
    _formatValue(value) {
        if (!this._isReadable(value)) {
            return getLocalizer(this.config, this.hass)('common.not_available');
        }

        const numValue = SugarTvCard.parseNumber(value);
        const isMmol = this._data.unit === SugarTvCard.UNITS.MMOLL;

        return numValue.toLocaleString(this._numberLocale(), {
            minimumFractionDigits: isMmol ? 1 : 0,
            maximumFractionDigits: isMmol ? 1 : 0,
            ...this._groupingOption(),
        });
    }

    _getGlucoseZone(value) {
        if (!this._isReadable(value)) {
            return '';
        }

        const numValue = SugarTvCard.parseNumber(value);
        const unit = this._data.unit || SugarTvCard.UNITS.MGDL;
        const defaults =
            SugarTvCard.DEFAULT_THRESHOLDS[unit] ||
            SugarTvCard.DEFAULT_THRESHOLDS[SugarTvCard.UNITS.MGDL];
        const t = {
            ...defaults,
            ...SugarTvCard.thresholdsForUnit(this.config.thresholds, unit),
        };

        if (numValue < t.urgent_low) return 'zone-urgent-low';
        if (numValue < t.low) return 'zone-low';
        if (numValue > t.urgent_high) return 'zone-urgent-high';
        if (numValue > t.high) return 'zone-high';
        return '';
    }

    render() {
        const { value, reading_time, unit } = this._data;
        // A trend, a forecast and a time all describe a reading. Without one
        // the arrow is left over, and the time is when the sensor dropped out.
        const readable = this._isReadable(value);
        const trend = (readable && this._data.trend?.toLowerCase()) || '';
        const trendSymbols = this._getTrendDescriptions(unit);
        const {
            icon: trendIcon,
            prediction: forecast,
            short,
        } = trendSymbols[trend] || trendSymbols.unknown;
        const prediction =
            (this.config.show_prediction !== false && forecast) || '';
        const localize = getLocalizer(this.config, this.hass);
        const insulin = this._insulinText();
        const formattedValue = this._formatValue(value);
        const formattedTime = this._formatTime(readable ? reading_time : null);
        const delta = this._calculateDelta();
        // One element, placed by the view: inside the reading's line in the
        // classic view, on a line of its own above it in the compact one.
        const compact = this._view() === 'compact';
        const time = html`<div class="time">${formattedTime}</div>`;

        const zone = this._activeZone();
        const join = (parts) => parts.filter(Boolean).join(', ');
        const reading = [
            formattedValue,
            readable &&
                localize(
                    unit === SugarTvCard.UNITS.MMOLL
                        ? 'units.mmoll'
                        : 'units.mgdl',
                ),
            // The colour, in words.
            zone &&
                localize(
                    `editor.${zone.replace('zone-', '').replace('-', '_')}`,
                ),
            this._trendLabel(trend, localize),
        ];
        const stale =
            this._readingTier() === 'stale' && localize('common.stale');
        // Drawn outside the button, whose children assistive technology ignores,
        // and without the time, which would announce a new age every minute.
        const announcement = join([...reading, stale]);
        const ariaLabel = join([
            ...reading,
            delta,
            formattedTime !== localize('common.default_time') && formattedTime,
            stale,
            insulin,
            prediction,
        ]);

        return html`
            <div
                class="wrapper"
                role="button"
                tabindex="0"
                @click="${this._handleTap}"
                @keydown="${this._handleKeydown}"
                aria-label="${ariaLabel}"
            >
                <div class="container">
                    ${
                        insulin
                            ? html`<div class="insulin">${insulin}</div>`
                            : ''
                    }
                    ${compact ? time : ''}
                    <div class="line">
                        ${compact ? '' : time}
                        <div class="value">${formattedValue}</div>
                        <div class="tail">
                            <div class="trend" data-icon="${trendIcon}">
                                <ha-icon
                                    aria-hidden="true"
                                    icon="${trendIcon}"
                                ></ha-icon>
                            </div>
                            <div class="delta">
                                ${
                                    delta ||
                                    html`<ha-icon
                                        aria-hidden="true"
                                        icon="mdi:progress-clock"
                                    ></ha-icon>`
                                }
                            </div>
                        </div>
                    </div>
                    ${
                        prediction
                            ? html`
                                  <div class="prediction">
                                      <span class="full"
                                          >${SugarTvCard.keepRangesWhole(prediction)}</span
                                      ><span class="short" dir="ltr"
                                          >${short}</span
                                      >
                                  </div>
                              `
                            : ''
                    }
                </div>
            </div>
            <span class="sr-only" role="status">${announcement}</span>
        `;
    }

    // A word joiner after the hyphen, so a forecast that wraps never breaks
    // inside "30-45".
    static keepRangesWhole(text) {
        return text.replace(/(\d)-(?=\d)/g, '$1-\u2060');
    }

    // Masonry counts in 50px units; a 400 to 500px column makes the card about
    // 140 to 175px tall.
    getCardSize() {
        return 3;
    }

    getGridOptions() {
        return {
            rows: 1,
            min_rows: 1,
            columns: 6,
            min_columns: 3,
        };
    }

    static get styles() {
        return cardStyles;
    }
}

customElements.define('sugartv-card', SugarTvCard);

console.info(
    `%c SugarTV Card %c v${VERSION} `,
    'color: white; background: #4fc3f7; font-weight: bold; padding: 2px 4px; border-radius: 4px 0 0 4px;',
    'color: white; background: #333; font-weight: bold; padding: 2px 4px; border-radius: 0 4px 4px 0;',
);

window.customCards = window.customCards || [];
/*
 * Getters, not strings. This runs at module load, when Home Assistant has not
 * finished starting and no language is knowable yet; the picker reads both
 * properties while rendering its list, which is late enough (#101).
 */
const cardText = (key) =>
    getLocalizer({}, { language: frontendLanguage() })(key);

window.customCards.push({
    type: 'sugartv-card',
    get name() {
        return cardText('card.name');
    },
    get description() {
        return cardText('card.description');
    },
    preview: true,
    documentationURL:
        'https://github.com/wiltodelta/homeassistant-sugartv-card',
});
