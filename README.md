# SugarTV Card

[![hacs_badge](https://img.shields.io/badge/HACS-Default-orange.svg?style=for-the-badge)](https://github.com/hacs/integration)
[![Open your Home Assistant instance and open SugarTV Card inside HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=wiltodelta&repository=homeassistant-sugartv-card)

Show glucose readings from your existing Home Assistant sensor on a Lovelace dashboard. Your [CGM integration](#supported-integrations) needs to be reporting readings before you [install SugarTV Card via HACS](#installing-via-hacs).

![One synthetic reading in three dashboard slots. The two wide cards show the reading and trend in a row. The tall card stacks them.](sugartv-card-layouts.png)

All three cards use the same YAML. The synthetic glucose sensor reported 145 mg/dL three minutes ago, up 5 mg/dL from the previous reading. The arrow shows the rising trend.

```yaml
type: custom:sugartv-card
glucose_value: sensor.jane_glucose_value
glucose_trend: sensor.jane_glucose_trend
relative_time: true
show_prediction: false
```

Replace the example entity IDs with yours. You can omit `glucose_trend` if the card [detects it automatically](#supported-integrations).

In the [live demo](https://wiltodelta.github.io/homeassistant-sugartv-card/demo/), switch **Slot shape** from **Wide** to **Tall** to see how the layout changes.

[Project page](https://wiltodelta.com/projects/sugartv/) · by [Victor Kuznetsov](https://wiltodelta.com/).

## Features

- **Multi-sensor support** — Dexcom, Nightscout, Nocturne, Sugar Sense, LibreView, LibreLink, LibreLinkUp, Carelink, Tandem, Medtrum EasyView, Glucifer, Gluroo (auto-detected)
- Displays: current glucose, delta from previous reading, trend direction, last update time, glucose prediction, active insulin (optional)
- Color-coded glucose zones (AGP/TIR standard thresholds)
- Fades as a reading ages, on three rungs measured against the sensor's own
  update interval — a current reading is drawn at full strength, and the card
  loses contrast as the reading gets older
- Tap to open HA more-info dialog with history graph
- Automatic local time format and unit support (mmol/L and mg/dL)
- Adapts to the space it is given: a wide slot lays the reading out in a row, a
  tall or square one stacks it into a column, and the type scales to fill either.
  No orientation option and no font sizes to set; a `view` option picks
  between the classic row and a compact one with the time on top.
- Visual configuration editor

## Supported integrations

| Integration                                                                                        | Value Entity                       | Trend Detection                                     |
| -------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------- |
| **Dexcom**                                                                                         | `sensor.*_glucose_value`           | Auto-detected from `*_glucose_trend` entity         |
| **Nightscout**                                                                                     | `sensor.blood_sugar`               | Auto-detected from `direction` attribute            |
| **Nightscout Extended** ([aperetti](https://github.com/aperetti/ha-nightscout-extended))           | `sensor.*_glucose`                 | Auto-detected from `*_glucose_trend` entity         |
| **Nightscout Extended** ([kleinig](https://github.com/kleinig/nightscout-extended-home-assistant)) | `sensor.*_blood_glucose`           | Auto-detected from `*_bg_direction` entity          |
| **Nightscout v3** ([savek-cc](https://github.com/savek-cc/ha-nightscout-v3))                       | `sensor.*_bg_current`              | Auto-detected from `*_bg_direction` entity          |
| **LibreView** (PTST)                                                                               | `sensor.*_glucose_level`           | Auto-detected from `trend` attribute                |
| **LibreLink** (gillesvs)                                                                           | `sensor.*_glucose_measurement`     | Auto-detected from sibling `*_trend` entity         |
| **LibreLink** (dodog)                                                                              | `sensor.*_measurement`             | Auto-detected from sibling `*_trend` entity         |
| **LibreLinkUp** ([rumpelbaer](https://github.com/rumpelbaer/ha-librelinkup))                       | `sensor.*_glucose`                 | Auto-detected from sibling `*_trend` entity         |
| **Sugar Sense** ([sugarsense](https://github.com/sugarsense/ha-sugarsense))                        | `sensor.*_glucose`                 | Auto-detected from sibling `*_trend` entity         |
| **Nocturne**                                                                                       | `sensor.*_current_glucose`         | Auto-detected from `*_glucose_trend` entity         |
| **Carelink** (Medtronic)                                                                           | `sensor.*last_glucose_level_mg_dl` | Auto-detected from `*last_glucose_trend` entity     |
| **Tandem** ([jnctech](https://github.com/jnctech/ha-tandem-pump))                                  | `sensor.*last_glucose_level_mg_dl` | Auto-detected from `*cgm_rate_of_change` entity     |
| **Medtrum EasyView** ([outsiderz](https://github.com/outsiderz/easyview-easyfollow))               | `sensor.*_glucose`                 | Auto-detected from `*_glucose_trend` entity         |
| **Glucifer** ([pannal](https://github.com/pannal/glucifer-ha))                                     | `sensor.*_glucose`                 | Auto-detected from `*_trend` or `*_rate_of_change`  |
| **Gluroo** ([rgnv](https://github.com/rgnv/HAOS-Gluroo-Google-Health-Sync))                        | `sensor.*_blood_glucose`           | Auto-detected from `*_glucose_trend` or `direction` |

Just select your glucose sensor — the card figures out the rest automatically.

Community integrations beyond the table work as glucose sources too: pick their
trend sensor as `glucose_trend` (word directions and `mg/dL/min` or `mmol/L/min`
rate-of-change sensors both work) and their timestamp sensor as `glucose_time`;
otherwise the clock falls back to `last_updated`.

## Installation

### Prerequisites

1. Home Assistant 2026.11 or newer, where HACS is built in as the Marketplace, or
   an older version with HACS (Home Assistant Community Store) installed
2. One of the CGM integrations in the table above, already set up and reporting

### Installing via HACS

[![Open your Home Assistant instance and open SugarTV Card inside HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=wiltodelta&repository=homeassistant-sugartv-card)

The button opens the card's page in either one. To find it yourself:

1. Open **Settings** > **Marketplace**, or **HACS** in the sidebar before Home
   Assistant 2026.11
2. Search for "SugarTV Card" and open it
3. Select **Install** (**Download** in HACS)
4. Reload your browser

## Configuration

### Using the UI

1. Add a new card to your dashboard
2. Choose "Custom: SugarTV Card"
3. Use the visual editor to configure:
    - Select glucose value sensor (a new card starts on the first one it
      recognizes)
    - Pick a trend or a reading time sensor, only if the card does not find
      them by itself
    - Point at an active insulin sensor, optionally
    - Toggle prediction display
    - Toggle color-coded glucose zones
    - Customize glucose thresholds

### Using YAML

```yaml
# Minimal — just one entity, trend auto-detected
type: custom:sugartv-card
glucose_value: sensor.jane_glucose_value
```

```yaml
# Full config with all options
type: custom:sugartv-card
glucose_value: sensor.jane_glucose_value
glucose_trend: sensor.jane_glucose_trend # only if not auto-detected
glucose_time: sensor.jane_last_glucose_update # only if not auto-detected
insulin_value: sensor.jane_active_insulin # optional
show_prediction: true
color_thresholds: true
thresholds:
    urgent_low: 54 # mg/dL (or 3.0 mmol/L)
    low: 70 # mg/dL (or 3.9 mmol/L)
    high: 180 # mg/dL (or 10.0 mmol/L)
    urgent_high: 250 # mg/dL (or 13.9 mmol/L)
```

`sensor.jane_*` is a placeholder. Your entity ids depend on the integration, so
check Developer Tools, States and match the patterns in the table above. Dexcom,
for example, builds the id from your account username, so it is
`sensor.<username>_glucose_value`, with no `dexcom_` prefix.

### Options

| Option                | Type      | Default              | What it does                                                                      |
| --------------------- | --------- | -------------------- | --------------------------------------------------------------------------------- |
| `glucose_value`       | entity id | required             | The sensor holding the reading. Everything else is derived from it.               |
| `glucose_trend`       | entity id | auto-detected        | Point at the trend entity when the card cannot find it.                           |
| `glucose_time`        | entity id | auto-detected        | A timestamp sensor holding the measurement time, when the card cannot find it.    |
| `timestamp_attribute` | string    | auto-detected        | An attribute of the glucose sensor holding the measurement time. YAML only.       |
| `insulin_value`       | entity id | none                 | An active insulin (IOB) sensor, drawn as a line above the reading.                |
| `view`                | string    | `classic`            | `classic` or `compact`: where the time and the trend sit in a wide slot.          |
| `show_prediction`     | boolean   | `true`               | The line of text under the reading.                                               |
| `relative_time`       | boolean   | `false`              | Show the reading's age ("14 min ago") in place of the clock.                      |
| `dim_by_age`          | boolean   | `false`              | Fade the card once a poll has been missed, ahead of the stale fade.               |
| `color_thresholds`    | boolean   | `true`               | Colour the reading by zone.                                                       |
| `thresholds`          | object    | AGP/TIR for the unit | `urgent_low`, `low`, `high`, `urgent_high`, in whatever unit your sensor reports. |
| `locale`              | string    | your HA language     | Formats the clock and the number, for example `en-GB` or `ru-RU`. YAML only.      |

`timestamp_attribute` and `locale` are the two you have to write by hand; the
rest are in the visual editor.

#### Where the clock format and the decimal separator come from

The card takes both from Home Assistant, in this order.

1. **Your Home Assistant profile**, if you have set Time format or Number format
   there. Those are explicit choices about clocks and digits, so they win. Both
   ship set to "auto-detect from language", in which case they defer. The clock
   follows the profile's Time zone setting too.
2. **The card's `locale`**, if you set one. A malformed tag, such as `en_GB` with
   an underscore, is ignored.
3. **Your Home Assistant language**.

The order matters for one common case. Home Assistant's language list has `en`
and `en-GB`, and `en` on its own means American English to a browser, so a
24-hour country running Home Assistant in plain English gets an AM/PM clock
unless something says otherwise. Setting Time format to 24 hours in your profile
is that something; `locale: en-GB` on the card is another.

They are deliberately not separate card options. A card showing 15:12 beside 8.1
is half German and half English, so the clock, the decimal separator and the
digits are decided together or the card contradicts itself.

![One reading's age in four languages](sugartv-card-languages.png)

The card is translated into all 64 languages Home Assistant ships, and a test
fails when Home Assistant adds one the card has not caught up with. Only English
and Russian are maintainer-written; the rest are machine-assisted and have not
been checked by a native speaker, so corrections are genuinely welcome.
`src/localize.js` holds all of it, one block per language, and
`test/localize.test.js` will tell you if a key or a `{0}` slot goes missing.

That covers the card face, the editor's own labels, and the card's name in the
picker you add it from. The last two arrive without a Home Assistant object
attached, so they read the language off the frontend directly; up to v0.12.0
they were English whatever your language was.

### The forecast line

`show_prediction` puts a line like "Expected to rise 30-45 mg/dL in 15 minutes"
under the reading. It is worth knowing exactly what that is: a plain-language
restatement of the trend arrow your integration already sent, with the range
each arrow conventionally stands for. It is not a computed forecast, it does not
look at your history, and it cannot know about insulin or food. Treat it as the
arrow spelled out, and turn it off if you would rather it were not there.

The seven arrows are the same set whatever your integration calls them: the card
normalizes Dexcom's names, Nightscout's directions, LibreView's numbers and
Carelink's spellings onto these.

![The seven trend arrows](sugartv-card-trends.png)

### Active insulin

Point the card at an insulin sensor and it draws a line above the reading:
"Active insulin 1.25 U", phrased in the card's language like everything else
on it. Above, not under the forecast, because it is status rather than
projection: what is on board now, ahead of the number the way the time is,
while everything derived from the trend (the delta, the forecast) stays
below.

![The insulin line with the forecast on, and on its own](sugartv-card-insulin.png)

```yaml
type: custom:sugartv-card
glucose_value: sensor.jane_glucose_value
insulin_value: sensor.jane_active_insulin
```

The entity is the toggle: point at one and the line appears, clear it and the
line goes away. Nothing shows while the entity is missing, `unknown` or
`unavailable`.

There is nothing to auto-detect, deliberately. Where an integration publishes an
active insulin sensor, checked against each integration's source:

| Source                            | Insulin entity                                       | Unit           |
| --------------------------------- | ---------------------------------------------------- | -------------- |
| Carelink (Medtronic)              | `sensor.*active_insulin`                             | none published |
| Tandem (`ha-tandem-pump`)         | `sensor.*active_insulin_iob`                         | `U`            |
| Nightscout community integrations | `sensor.*insulin_on_board`                           | `U`            |
| Nightscout v3 (`savek-cc`)        | `sensor.*loop_iob`                                   | `U`            |
| Nocturne                          | `sensor.*insulin_on_board`                           | `U`            |
| Glucifer (Juggluco bridge)        | `sensor.*insulin_on_board`, `sensor.*active_insulin` | `U`            |
| Gluroo                            | `sensor.*insulin_on_board`                           | `U`            |
| Medtrum EasyView                  | `sensor.*active_insulin`                             | `U`            |

The core Nightscout integration publishes glucose only, so if your glucose
comes from it and you run AAPS, Loop or OpenAPS, the number has to come from
one of the community Nightscout integrations above or from a template sensor
of your own; spellings vary a little between them (`nightscout_v3` calls it
Loop IOB).

The amount is formatted in your number format, to two decimals, and the unit
comes off the sensor itself. Carelink publishes no unit at all, so the line
falls back to `U`. A negative value is passed through rather than clamped: a
temporary basal below zero produces negative insulin on board on some systems,
and hiding that would be worse than showing it.

### Layout

There is no orientation option, on purpose. The card reads the shape of the
slot it is given and picks the arrangement that fills it, so it stays right when
you rearrange a dashboard instead of needing to be told again. The screenshot at the top shows both
arrangements at three sizes.

| Slot              | Layout                                     |
| ----------------- | ------------------------------------------ |
| Wider than 5:3    | Row: time, reading and trend on one line   |
| Narrower than 5:3 | Column: the reading stacked over its trend |

The type scales to fill either one, which is why there are no font sizes to
set. The forecast and the insulin line stop shrinking at 11 px, or at the size
of the time in a one-row card, as long as they fit on one line. In a slot too
narrow for the forecast sentence the card writes it short, as
"+30-45 mg/dL / 15 min". 5:3 is not a taste call: it is the point where the
column starts giving a larger reading than the row.

**To get the vertical layout**, give the card a slot taller than it is wide:

- **Sections view** is where this works, because it gives the card a definite
  size. The card starts at 6 columns by 1 row, which is wide and short; open its
  layout options and raise the rows or drop the columns until the slot is
  narrower than 5:3, and it turns vertical. It goes down to 3 columns.
- **Masonry view** never sets a card height, so the card keeps its own
  proportions there and always lays out as a row.
- **Panel and full-screen views** follow the same rule as any other slot: a tall
  narrow panel gets the column, a wide one gets the row.

#### Views

`view` changes how the row reads; the column looks the same in both.

![The classic and the compact view side by side](sugartv-card-views.png)

| View      | Row                                                                    |
| --------- | ---------------------------------------------------------------------- |
| `classic` | Time, reading, trend and delta on one line. The default.               |
| `compact` | The time on a line of its own above the reading, the trend over delta. |

The compact view gives the number the whole line, so a long time phrasing
("14 perccel ezelőtt") no longer has to shrink beside it. The extra line costs
a little height: in a one-row card the number comes out about 5% smaller, and
in masonry the card is about 5% taller.

### Reading time

The time on the card is when the reading was last confirmed, and it drives the
dimming of stale data.

The card resolves it in this order:

1. The sensor picked as `glucose_time`, if you set one.
2. The attribute named by `timestamp_attribute`, if you set one.
3. A `measurement_timestamp` (LibreView) or `measured_at` (Gluroo) attribute.
4. A `date` attribute, but only on a sensor that also carries Nightscout's
   `direction`/`delta` attributes, since `date` is a generic name.
5. A sibling entity holding the time or age: `*_glucose_reading_time` (Dexcom),
   `*last_glucose_update` (Carelink, Tandem),
   `*_last_measurement_timestamp` (LibreLink, dodog),
   `*_last_reading` (LibreLinkUp, Sugar Sense, aperetti's Nightscout Extended),
   `*_measurement_time` (Glucifer),
   `*_minutes_since_update` (LibreLink gillesvs, Medtrum EasyView) or
   `*_bg_stale_minutes` (Nightscout v3).
6. The entity's `last_updated`, then `last_changed`.

Both ISO date strings and epoch values (seconds or milliseconds) are accepted.
Anything unparseable falls back to the next step, and so does a time more than
five minutes ahead of when Home Assistant received it: that is a timezone
mix-up, and trusting it would keep a dead sensor looking live.

**Accuracy depends on your integration**, because Home Assistant only advances
`last_updated` when the state or one of its attributes actually changes. A poll
that re-reports an identical value with identical attributes leaves both
`last_updated` and `last_changed` frozen. Home Assistant records that poll in
`last_reported`, which it does not send to the frontend, so a card cannot see
it. That is why the card prefers a time the integration itself reports.

| Integration                                              | Reading time                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| LibreView (PTST)                                         | Exact, from `measurement_timestamp`                                            |
| Gluroo                                                   | Exact, from `measured_at`                                                      |
| Nightscout, Nightscout Extended (kleinig)                | Exact, from `date`                                                             |
| Carelink, Tandem                                         | Exact, from the `*last_glucose_update` entity                                  |
| LibreLink (dodog)                                        | Exact, from the `*_last_measurement_timestamp` entity                          |
| LibreLinkUp, Sugar Sense, Nightscout Extended (aperetti) | Exact, from the `*_last_reading` entity                                        |
| Glucifer                                                 | Exact, from the `*_measurement_time` entity                                    |
| Nightscout v3, Medtrum EasyView                          | To the minute while the reading is recent, from the age entity (UTC-anchored)  |
| LibreLink (gillesvs)                                     | To the minute while the reading is recent, from `*_minutes_since_update`       |
| Dexcom                                                   | Exact from `*_glucose_reading_time` (HA 2026.11+); approximate before          |
| Nocturne                                                 | Approximate: it publishes no time at all, so a flat value can still look stale |

LibreLink (gillesvs) is the weak one. It reports an age rather than a time, and computes it
by subtracting a device-local reading time from the Home Assistant server's
clock, so the number is wrong by the offset between the two timezones
([gillesvs/librelink#27](https://github.com/gillesvs/librelink/issues/27)
reports -118 minutes). A wrong age cannot be told apart from an old reading, so
the card only trusts an age below the staleness threshold. Past it, the age and
`last_updated` both say "stale" anyway.

For an integration not listed above, pick its timestamp sensor as the reading
time sensor, or name the attribute in YAML with `timestamp_attribute`.

#### Showing the age instead of the clock

On a wall display a clock reading is one subtraction away from the thing you
actually want to know, and next to a real clock it reads as a second clock. Set
`relative_time: true` and the card shows how old the reading is in that spot
instead: "14 min ago", "14 мин назад", "vor 14 Min". Under a minute it reads
"now", past an hour it counts in hours.

![The same reading with the clock and with its age](sugartv-card-relative-time.png)

It is one or the other, not both. Every word comes from the browser's own locale
data rather than from anything the card ships, so it is right in every language
Home Assistant runs in, and it is the same phrasing Home Assistant uses
elsewhere in its interface. The stop CLDR puts after an abbreviated unit is
dropped in every language, so the card reads "14 min ago" and "vor 14 Min"
rather than carrying a full stop in some languages and not others. Hebrew is
spelled out instead, since the mark it abbreviates with is what makes the word
an abbreviation at all.

Languages differ a lot in how long this runs: "14 min ago" fits anywhere, "14
perccel ezelőtt" is nearly three times the width of the clock it replaces. Since
the line cannot wrap, the card measures the phrase and scales it down when it
would not fit beside the reading. The time gives way rather than the number,
which is the one thing the card exists to show.

Some browsers are built with a trimmed locale data set and have no wording for
every language. Rather than dropping to English in the middle of an otherwise
translated card, the card keeps showing the clock for those. If you turn this on
and still see a clock, that is why.

#### How the card fades as a reading ages

The fade runs one way: toward staleness. A current reading is drawn at full
strength, and the card loses contrast as the reading gets older. Older is never
brighter, so you can read the card's health from across a room without reading
the time at all.

![A current reading, one that has missed a poll, and a stale one](sugartv-card-age-tiers.png)

| Age              | What it looks like             | Reading it          |
| ---------------- | ------------------------------ | ------------------- |
| Under 1 interval | Full strength, nothing dimmed  | Nothing to see here |
| 1 to 3 intervals | The card fades a little        | A poll went missing |
| Over 3 intervals | The whole card, plus greyscale | Do not trust this   |

All three are measured against your sensor's own update interval, so they mean
the same thing whatever it is.

The bottom rung is the card's oldest behaviour and **has no setting**. A dead
sensor has to look dead, so that one is not yours to turn off.

The middle rung is yours: `dim_by_age: true` turns it on, off by default. It is
a preference rather than a safety signal, since a reading one poll old is
usually still worth trusting.

It does not colour anything. Orange already means "out of range" here, so a
second signal reaching for orange would paint two unrelated meanings the same
colour, and on the urgent zones it would land on red. Contrast is the one axis
still free.

> **Changed in v0.15.0.** Through v0.14.0 this option ran the other way: it
> dimmed the timestamp _while_ the reading was current and brought it up to full
> strength as the reading aged. That put the card's only "something is off"
> signal on the state where nothing is off. If you had it on, you will now see
> the opposite, and a current reading is no longer dimmed at all.

#### When the card calls a reading stale

The card dims once three polls have gone missing. Three of what depends on your
sensor, so the card measures rather than assumes: it reads the gaps between your
own readings in the recorder history and takes the typical one as the update
interval. A one minute CGM therefore dims after three minutes, a five minute one
after fifteen.

There is no setting for this, and the interval is not asked for. The card
already reads history to compute the delta, so the answer is in data it holds.

Two deliberate limits. It takes the median gap rather than the average or the
smallest. The average stretches the window on exactly the flat stretches where a
stuck sensor most needs catching, since Home Assistant writes no history entry
when a reading repeats. The smallest collapses it the other way: one poll
arriving early, after a retry or a restart, would otherwise redefine a five
minute sensor as a ninety second one. And a measured interval can only shorten
the window, never extend it past fifteen minutes: a live sensor that looks stale
is a harmless failure, a dead one that looks live is not. With the recorder
disabled, fifteen minutes is what you get.

### Glucose zone thresholds

Color-coded zones are enabled by default using the [AGP/TIR international standard](https://diabetesjournals.org/care/article/42/8/1593/36034) thresholds.

![An urgent low, an in-range and a high reading](sugartv-card-zones.png)

| Zone        | mg/dL     | mmol/L      | Style                      |
| ----------- | --------- | ----------- | -------------------------- |
| Urgent Low  | < 54      | < 3.0       | Red background, white text |
| Low         | 54 – 70   | 3.0 – 3.9   | Orange text                |
| In Range    | 70 – 180  | 3.9 – 10.0  | Normal                     |
| High        | 180 – 250 | 10.0 – 13.9 | Orange text                |
| Urgent High | > 250     | > 13.9      | Red background, white text |

To disable color coding, set `color_thresholds: false` or use the toggle in the visual editor.

### Theme integration

The card stands on the same panel as Home Assistant's own cards and follows the
theme's variables for it: `ha-card-background`, `ha-card-border-width`,
`ha-card-border-color`, `ha-card-border-radius`, `ha-card-box-shadow` and
`ha-card-backdrop-filter`. The urgent zones replace its background.

The zone colors have variables of their own:

```yaml
# In your HA theme
sugartv-urgent-bg: '#941818'
sugartv-urgent-text: '#ffffff'
sugartv-warning-text: 'light-dark(#7c2200, #ffa73b)'
```

## Troubleshooting

**The reading shows N/A.** The card is pointed at an entity Home Assistant has
no value for, so it is dimmed like a stale one and shows no time, trend or
forecast. Open Developer Tools, States and check the entity id exists and
holds a number; ids differ between installs even for the same integration, which
is why the table above matches the tail of an id rather than the whole thing.

**The trend is a question mark.** The card could not find a trend to go with the
reading. It looks for a sibling entity next to your glucose sensor, so a renamed
entity breaks the link. Pick the trend sensor in the editor (`glucose_trend`).

**The colours look wrong for my unit.** Thresholds are stored as plain numbers,
so a set written for mg/dL means something very different against a mmol
reading. The card drops thresholds that exactly match the other unit's defaults,
but it cannot second-guess numbers you chose yourself. Clear `thresholds` to
fall back to the standard ones for your unit.

**The clock is behind, or the card greys out while the sensor is fine.** The
card can only show a time its integration reports. When there is none, the card
falls back to when Home Assistant last saw the value change, and a reading that
repeats leaves that frozen. The table under Reading time above says what
each integration offers.

**I wanted the vertical layout.** It follows the shape of the slot, not a
setting. See Layout above.

## Names that cannot be renamed

Three strings in this project are external identities. Each one lives somewhere
outside the repository, so changing it breaks existing installs rather than
producing a rename to review.

| String                                    | Where it lives                                               | What breaks                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `wiltodelta/homeassistant-sugartv-card`   | The HACS default plugin list                                 | HACS resolves the card by repository path, so renaming the repository cuts off updates for everyone who installed it |
| `sugartv-card.js` in `hacs.json`          | Release assets                                               | HACS downloads this exact filename from the release                                                                  |
| `sugartv-card` in `customElements.define` | Every user's Lovelace config, as `type: custom:sugartv-card` | Cards stop rendering until each user edits their own dashboard                                                       |

The `name` field in `package.json` is not one of them: nothing is published to
npm under it, so it is free to change.

## Support

- Found a bug? [Create an issue](https://github.com/wiltodelta/homeassistant-sugartv-card/issues)
- Have an idea? [Suggest an improvement](https://github.com/wiltodelta/homeassistant-sugartv-card/issues)
- If the card works for you, a [star on GitHub](https://github.com/wiltodelta/homeassistant-sugartv-card) helps other CGM users find it.

If this card is useful to you, please consider supporting its development:

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub-ea4aaa.svg?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/wiltodelta)

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

Made by [Victor Kuznetsov](https://wiltodelta.com/).
