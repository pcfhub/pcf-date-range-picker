# pcf-date-range-picker — scaffolded, built, and packed

Picked to exercise three things nothing in the repository had: a control that
genuinely spans **two** columns, a `getOutputs()` returning more than one value,
and **dates** — and therefore timezones, which the skill had no section on at all.

Adopted from `_template` with `--framework react`. Verified with Microsoft's own
tooling and with timezone-shifted tests.

Bundle sizes are quoted in each release's notes rather than here: a number in
git that nobody re-runs reads as authoritative while being wrong. What does not
go stale is the reason they stay small — React and Fluent resolve to `Reactv16`
and `FluentUIReactv940` as externals and never enter the bundle, which the
README's grep confirms on the production output rather than from
`package.json`. That held through 0.2.0, which added a hand-built calendar and
a popover without adding a dependency.

## Two bound properties — the rule needed narrowing, not breaking

`references/control-patterns.md` says flatly **"one bound property for a field
control"**, from a real incident: `pcf-choices-picker` shipped two and makers were
asked to pick a second column for a control that attaches to one.

The mechanism it describes is real and applies here — the second bound property
does render as its own column picker in the configuration pane. The difference is
that here it *should*. A date range is two columns; being asked which one holds the
end date is the only way a maker can express the pair.

So the rule is right and its scope was too wide. It is not "one bound property" but
**one bound property per logical column**, and the test is not how many properties
there are but whether the extra column picker is a question the maker should be
asked. `pcf-choices-picker` needed one column and asked for two — wrong. This needs
two and asks for two — right.

`startDate` is declared first because a field control attaches to its first bound
property.

## `IOutputs` really does carry both

The artefact the exercise was for, straight from `refreshTypes`:

```ts
export interface IOutputs {
    startDate?: Date;
    endDate?: Date;
}
```

Only the *bound* properties appear; the four inputs do not. `getOutputs()` returns
both keys on every call.

The `null`-versus-`undefined` trap from `pcf-star-rating` applies twice over here,
and was written correctly from the start this time: the generated type is
`Date | undefined`, so `?? undefined` type-checks and silently converts every clear
into a no-op. Canvas honours that strictly. Both keys use the cast.

## Timezones — the finding, and it is not where people look

The received wisdom is to branch on `attributes.Behavior`. That turns out to be
close to irrelevant, and the platform's own typings say why. From the doc comment
above `DateTimeFieldBehavior` (which is otherwise typed as a bare `0 | 1 | 2 | 3`):

```
0 - None - Unknown DateTime Behavior,
1 - UserLocal - Respect user local time. Dates stored as UTC,
2 - DateOnly. Dates with time stored as midnight without conversion to UTC.
3 - TimeZoneIndependent - Dates and time stored without conversion to UTC.
```

All three named behaviours hand over a `Date` whose **local** components are the
calendar date the user means. So reading them locally is correct for every one, and
no branch is needed.

**That was right about reading and quiet about writing, and 0.2.3 is the bill for
the difference.** Look at behaviour 1 again: *dates stored as UTC*. A value handed
to that column is an instant, not a day — and which day it reads back as depends on
the timezone it is read in. The control emitted local **midnight**, which is the
one anchor with no tolerance at all: a day picked at 00:00 in a UTC-6 browser is
06:00Z, still the *previous* day for every viewer west of UTC-6.

Reported from a real form: 6 Sep – 31 Oct came back as 5 Sep – 30 Oct, both ends
exactly one day early. Measured across viewers, from a UTC-6 browser:

| viewer | from midnight | from midday |
| --- | --- | --- |
| UTC-11 | **09-05** | 09-06 |
| UTC-8 | **09-05** | 09-06 |
| UTC-6 | 09-06 | 09-06 |
| UTC+5 | 09-06 | 09-06 |
| UTC+9 | 09-06 | **09-07** |

Midnight fails every viewer west of the browser; midday fails only those more than
about twelve hours east of it. So the control now writes `atMidday` — which is
what `pcfhub.json`'s demo presets had used all along, every date in them written
`…T12:00:00`. The fixtures knew; the control did not.

Two honest limits on that. It is a **wider window, not a guarantee** — beyond
roughly twelve hours of disagreement the day still moves, and no client-side code
fixes a column that stores a day as an instant. And **rows written before 0.2.3
still hold midnight**, so they keep reading a day early until they are saved again.
The real fix is the column's behaviour, which `docs/limitations.md` has always
said should be **Date Only**.

**And there was a third one underneath both, on the display side.** With the
columns corrected to Date Only, the platform handed back exactly the right days
— measured on the form, `getAttribute().getValue()` returning
`2026-09-06T06:00:00.000Z`, which is local midnight and the right date — and the
field still rendered "9/5/2026 – 10/30/2026".

Nothing was wrong with the value. **`context.formatting` does not render in the
browser's timezone.** It renders in the *Dataverse user's*, a separate setting
that routinely differs from the machine's, so a day handed over as local midnight
formats as the day before for anyone whose Dataverse timezone is west of their
browser's. The stored data is right, the read is right, and only the text is
wrong — which is the most confusing shape a date bug can take, because every
check of the data agrees with you.

It reached four places, and the worst was the least visible: `formatDateYearMonth`
is handed the *first* of the month, so a westward user read "August" over
September's grid. The two that show are the trigger and the duration line; the
fourth is every day cell's `aria-label`, where only a screen-reader user would
have found it.

The fix is the same anchor as the write side — `atMidday` before every
`context.formatting` call — for the same reason: a value in the middle of the
day cannot be pushed across a boundary by twelve hours of disagreement.

Three bugs, one shape. **A whole day held as an instant is a day only as long as
nobody changes timezone, and there are three separate timezones in play** — the
browser's, the Dataverse user's, and whatever the column's behaviour stores in.
Anchoring at midday is what stops any pair of them disagreeing by less than half
a day from moving the date.

**And a fourth, which overturns the section this one opens with.** With the
columns corrected to Date Only and 0.2.4 deployed, the range still read a day
early — and this time *everything* in the control agreed on the wrong day: the
grid, the typed inputs and the trigger, all of which read local components
directly. A mis-formatted value would have disagreed with the typed inputs. This
did not, so the value was already wrong before any of them saw it.

The measurement, one column, one moment, the same stored day:

| | |
| --- | --- |
| `Xrm.Page.getAttribute('cll_startdate').getValue()` | `2026-09-18T06:00:00.000Z` — local midnight |
| `context.parameters.startDate.raw` | `2026-09-18T00:00:00.000Z` — **UTC** midnight |

**The two APIs do not agree, and nothing documents it.** A `DateOnly`-behaviour
column hands a *control* the day at UTC midnight, which read with local
components in a UTC-6 browser is 17 September. That is the whole bug, and it
appeared only after the columns were switched from UserLocal — under UserLocal
the value genuinely is an instant and reading it locally was right.

So `Behavior` is **not** nearly irrelevant, and the claim at the top of this
section was wrong in the half it was most confident about. It decides the shape
of the value you are handed:

- `1` UserLocal — an instant. Local components are the day.
- `2` DateOnly, `3` TimeZoneIndependent — the day itself, at UTC midnight. The
  **UTC** components are the day.
- `0`, absent `attributes`, or an `attributes` that names no table — no
  column to be wrong about; the instant reading is the safe default. A canvas
  app is the third of those, not the second, and states a `Behavior` all the
  same: see *0.3.2* below.

`dayFromPlatform` and `dayToPlatform` in `range.ts` are the whole fix, and they
are deliberately the *only* two places that know: everything between them works
in plain local-midnight days, so the grid, `toInputValue` and `dayNumber` needed
no changes at all.

The catch that made this invisible: a column can be *formatted* Date Only while
*behaving* as UserLocal. The manifest's `of-type="DateAndTime.DateOnly"` gates on
the format, so the control binds happily and nothing anywhere says the two
disagree.

**The day-shift is not in reading the `Date`. It is in serialising it.** Measured,
not reasoned about — the same two operations under two real timezones:

| | UTC-6 (Mexico City) | UTC+12 (Auckland) |
| --- | --- | --- |
| `toISOString().slice(0,10)` on a DateOnly midnight | ok | **08-19** — a day early |
| `toISOString().slice(0,10)` on an evening UserLocal value | **08-21** — a day late | ok |
| `new Date('2026-08-20')` read back locally | **08-19** — a day early | ok |
| local components (`range.ts`) | ok | ok |

Note which cells fail. **The naive code breaks on different inputs in each
hemisphere**, which is most of why this bug survives: a developer in UTC-6 cannot
reproduce the UTC+12 report and vice versa, and each concludes the other is
mistaken. The correct implementation shifted the day zero times in either zone.

The two rules, both in `range.ts`:

- `toInputValue` builds `yyyy-mm-dd` from `getFullYear/getMonth/getDate`, never
  `toISOString()`, which converts to UTC first.
- `fromInputValue` builds `new Date(y, m - 1, d)`, never `new Date(string)` — the
  spec parses a date-only ISO string as **UTC** midnight.

`<input type="date">` earns its place here beyond bundle size: its value is
`yyyy-mm-dd` regardless of display locale, so there is exactly one format to
convert at exactly one boundary.

A third, quieter one: `daysBetween` builds a UTC instant out of *local* components
and subtracts those, rather than subtracting timestamps. Subtracting timestamps is
an hour out across a DST transition, which is enough to make a `Math.round` of
"days between" wrong at the boundary. Both DST cases are in the tests.

## Two columns means two of everything

`security` is per property, so a user can be denied one column and permitted the
other — a case no control here had met. `startReadable` and `endReadable` are
separate, as are the editable flags and the platform's `error`/`errorMessage`,
which render under the field they belong to and are kept apart from the control's
own range message. They are different failures and one must not overwrite the
other.

## Validation gates the write

An invalid pair is rendered but never handed back: `onChange` returns early when
`validateRange` reports a problem, so `notifyOutputChanged` is not called and the
columns keep their previous values. A half-filled pair is deliberately *not* a
problem — a user who has filled in one of two fields has not made a mistake yet,
and reporting one there flashes an error at every keystroke.

`validateRange` lives in `range.ts` and is used by both the entry point and the
component, so "valid" has exactly one definition rather than two that drift.

## Demo

`fidelity: "full"` — no `feature-usage`, no `webAPI`, no `device`. Every input
property is set in every preset, per the `default-value`-arrives-as-a-string trap.

**Preset dates are written as `2026-08-20T12:00:00`, not `2026-08-20`**, and the
reason is the finding above. A date-only ISO string parses as UTC midnight, so if
the harness hands the string to `new Date()` the demo would render a day early for
every visitor west of UTC — the control's own documented bug, in its own demo. A
date-*time* string without a zone parses as local, and midday is more than twelve
hours from either boundary.

**Unverified:** exactly how the harness turns `presets[].props` into a
`DateTimeProperty`. The `T12:00:00` form is robust under the likely
implementations, but confirm against `demo-harness/context/Parameters.ts` in the
hub repo before publishing.

## The Power Fx in the docs was wrong, and nothing could have caught it

Reported from a real canvas app: `DateAdd(Today(), 7, Days)` does not save. The
time unit has to be written **`TimeUnit.Days`** — a bare `Days` is not a name
Power Fx resolves, and the formula fails with an unrecognised-identifier error.

Three occurrences, across `docs/canvas.md` and `docs/examples.md`, all written
in the same sitting and all wrong the same way.

**Nothing in the pipeline could have caught this.** `npm run check` validates
filenames, `pcfhub.json` and the control shape; the hub compiles the Markdown;
neither reads a fenced code block. A Power Fx snippet in a doc page is
untested code shipped to a maker, and it costs them more than a prose error
because they paste it and get an error message about their own app.

The same round also found the canvas *binding* instructions too thin. Saying
"bind to a variable" is not the same as telling somebody where: the properties
appear as `startDate` and `endDate` in the formula-bar dropdown and as their
display names in the Advanced pane, and a maker who types a date into the
Advanced pane has done something that looks correct and behaves as though the
control is locked. `docs/canvas.md` now walks the four steps — create the
variables, bind both properties, set the rest, close the loop in `OnChange` —
rather than presenting a property table and assuming.

## 0.2.0 — what the calendar cost, and what it bought

v0.1.x was two native `<input type="date">` side by side. The trade was written
down at the time and it was a good one: the browser supplied the calendar, the
keyboard handling and the locale for nothing, and its `yyyy-mm-dd` value removed
a whole class of parsing bugs. What it did not supply was any sense that the two
dates were *one* thing — no band between them, no preview, no shortcut, and a
backwards pair answered with an error rather than prevented.

Replacing it meant taking back the two things the browser was giving away, and
they are worth naming so the next person weighs the same trade knowingly:

- **The keyboard is now this repository's problem.** A roving tabindex over the
  day grid, arrows by day and week, `Home`/`End`, `Page Up`/`Page Down` by
  month and with `Shift` by year. The horizontal arrows swap under RTL, which is
  invisible to an LTR reviewer and wrong for every right-to-left user.
- **The locale is now read explicitly**, from
  `userSettings.dateFormattingInfo` — `firstDayOfWeek`, `shortestDayNames`,
  `dayNames`. Reading it field by field rather than all-or-nothing matters: the
  three are independent, and a short array would otherwise index into
  `undefined` and render "undefined" as a column header. `toCalendarLocale`
  validates each and falls back per field.

What the platform gave back, and it is more than expected: **month headings and
day labels still come from `context.formatting`** — `formatDateYearMonth` and
`formatDateLong` — so no part of the calendar reaches for `Intl`. The control
therefore agrees with every other date on the form rather than with the browser.

### The defaults bug that shipped in 0.1.1

`allowSameDay` and `showDuration` were `TwoOptions` carrying
`default-value="true"`. That cannot work: `TwoOptionsProperty.raw` is a plain
`boolean`, so nothing means "the maker never touched this" and an untouched
property arrives as `false`. The shipped control blocked same-day ranges and hid
the duration by default — the opposite of what its own `.resx` descriptions
said, and of what `docs/examples.md` told makers to expect.

It is in `references/control-patterns.md` under *A `TwoOptions` input cannot
default to on*, and this control shipped it anyway. Nothing catches it: the
manifest is valid, the build is green, and the fixture in `dev/host.js` passed
`true` explicitly, which is exactly the value a real maker never supplies.
**A fixture that always supplies a value cannot test a default.** The 0.2.0 host
passes a deliberately invalid string instead, which reaches the same branch a
real untouched property does.

Fixed as `Enum`s — `sameDay: allow|block`, `duration: show|hide` — because an
Enum carries a real default and reads as the choice it is. The rename is
breaking; `docs/migration.md` says so plainly.

### The security branch nothing rendered

`index.ts` computed `startReadable` and `endReadable` separately, with a comment
explaining why they cannot collapse into one flag — and the component then hid
the entire control if *either* was false, contradicting the promise in
`docs/model-driven.md`.

Two assertions covered this and both passed, because they read the props and the
props were right. **An assertion on a decision is not an assertion on the
rendering of it.** `renderDeep` exists for that: `react-dom/server` needs no DOM
and no browser, executes the component body, and turns markup into something a
suite can read. It is also the only way the month grid is testable at all — a
grid is the control's own work rather than a value it hands on, so there are no
props to inspect.

### The harness ruling, and why this control is the exception

`_template` deletes `dev/harness.html` for `--framework react`, and
`TEMPLATE.md` calls it settled: a virtual bundle expects Fluent under a global,
`@fluentui/react-components` ships no UMD build, and adding a bundler to make
one would turn the harness into the thing that needs building. The stated
escape hatches are "Fluent ships a UMD build" or "a control whose bug can only
be seen and not asserted".

The second one happened, twice, in one afternoon of looking at this control in a
browser — and neither was reachable from `npm run smoke`:

- **The field was two tab stops.** `PopoverTrigger` clones its child and puts
  `role`, `tabindex` and `aria-expanded` on it, so a real `<button>` inside a
  styled `<div>` trigger produced a focusable div *and* a focusable button. The
  surface and the button are now one element.
- **The roving tabindex put `0` on two buttons.** Fourteen dates are drawn in
  both months at once — the trailing days of one are the leading days of the
  next — and keying on the date alone matched both copies. The ref map had the
  same collision, so focusing a date reached whichever month rendered last.

A third arrived from a user looking at the published demo, and it is the one
that made the pattern worth naming: **a range ending in the right-hand month
drew three solid marks.** The start, and the end *twice* — once in the left
month's trailing row and once where it belongs. The pair behind it was correct
throughout, which is exactly why it reads as broken and checks out as right.

All three are the same mistake wearing different clothes: **a date drawn in two
grids is one date wearing two hats, and every per-date decision has to pick a
hat.** The tabindex picked both. The ref map picked whichever rendered last. The
range paint picked both. Suppressing the duplicate each time would have been
three fixes; drawing each date once is one, and it makes the next member of the
family unreachable rather than merely handled — a day outside its own month is
now an empty cell. The cell stays, so the grid keeps six rows and the popover
keeps its height.

Both of the first two are now asserted, because both turned out to be visible in
`renderToStaticMarkup`. That is the honest sequence and worth keeping: the
browser found them, the suite keeps them found.

What justified the page rather than the ruling is the ratio. This control is
almost entirely its own DOM and imports four Fluent components — a provider and
a popover in three parts. `dev/fluent-stub.js` stands in for those in eighty
lines and says in its header how it is *less* capable: inline rather than
portalled, no focus trap, no tokens unless asked. **The portal difference is the
dangerous one**, because a stylesheet rule scoped under `.DateRangePicker`
rather than `.DateRangePicker-popover` would work on that page and match
nothing on a form. `npm start` remains the authority for that, and the page
says so.

Two things it caught that were not bugs in the control:

- **Every day disabled in `npm start`.** `pcf-start` prefills `minDate` and
  `maxDate` with the same date, so exactly one day was selectable and the
  control was right. A guard against an `Invalid Date` was written and then
  reverted: `pcf-start` converts an unparseable date to `undefined`
  (`harness.js`: `r = new Date(e), isNaN(r) && (r = void 0)`), so `?? null`
  already handles it and the guard would have shipped a comment asserting
  something untrue.
- **The native date inputs stayed light on a dark form.** Not a stylesheet bug —
  the browser draws their glyph, spinners and popup, and no rule reaches any of
  it. `color-scheme`, set from `fluentDesignLanguage.isDarkTheme` rather than
  from `prefers-color-scheme`, is the one property that fixes it.

### The demo frame clips a floating layer, and one of those was self-inflicted

Reported against the published v0.2.0 demo: clicking the field opened the
calendar as a scrolling sliver about one row tall, inside the control's own
box. Two causes, and separating them mattered.

**The frame.** `pcfhub.dev` renders the demo in a cross-origin iframe from
`demos.pcfhub.dev`, sized to the control's resting height — **68px** for this
control — with `overflow: hidden` on the element around it. A popover portals
to its document's `body`, and **nothing can paint outside an iframe**, so no
change here can make the calendar escape it. That is the hub's to fix, and it
is not specific to this control: any component with a popover, dropdown, menu
or tooltip has the same problem in that frame.

**The sliver, which was ours.** `max-height: min(80vh, 40rem)` on the popover
surface was added so a phone could scroll to reach the footer. In a 68px frame
`80vh` is 54px, so the rule that was meant to cap the calendar destroyed it —
measured at 54.4px of max-height against 335px of content. A floor,
`max(22rem, min(80vh, 40rem))`, restores the full 337px; the frame still clips
it, but the document then reports a 397px scroll height, which is a number a
resizing frame could act on.

The general shape of this is worth keeping: **a viewport-relative cap has a
lower end, and something will find it.** `vh` units read as "a fraction of a
screen" and are a fraction of whatever box the control was given.

`demo.fidelity` dropped to `limited` for one release while that was true.
PCFHub fixed the frame — its harness now measures a portalled overlay and
grows the iframe to fit, so the calendar opens at full size — and `full` is
honest again from 0.2.2. The limitation is gone rather than reworded: a demo
note describing a bug somebody else already fixed is worse than none.

### Still not assertable

The rig has no DOM and no reconciler, so a click, an arrow key, an effect and
focus are all out of reach. The click-order swap is the notable one: the *shape*
it depends on is asserted (a backwards pair still paints between its ends,
because `positionInRange` normalises), but the swap itself needs a click.

## 0.2.6 — paging painted a range nobody had picked

Reported with three screenshots: pick 7 September as the start, press the
month arrow twice, and October and then November each show days 1–6 banded with
a solid cap on the 7th — a range across months the user never touched. Click an
end date and the committed range is correct, so the value was never wrong. Only
the picture was, and only while half a selection was in progress.

**Two correct decisions, one wrong relationship.** The month arrows moved the
focused day with the window, which is right — a keyboard user who pages to
December and then presses an arrow key must continue in December, not be thrown
back to wherever the focus was left. And the preview painted from the focused
day, which is also right: that is what makes arrowing around show the range it
would select. Together they meant the *window* was driving the preview.

The tell is in the numbers rather than in the pixels. Paging twice from
7 September painted through to the 7th of each month, because paging added a
month to the focused day and left the day-of-month alone.

The fix splits the two ideas apart. `calendar.ts` now holds a `CalendarView` —
the window, the focused day, and **`pointed`**, the day the pointer is over or
the keyboard was last deliberately moved to — with four transitions on it:
`pageWindow`, `moveFocus`, `pointAt` and `rangeToPaint`. `pointed` is null
until the user points somewhere, and the preview falls back to the anchor alone
rather than to the focus. That is not a smaller version of the same guard: with
the moves written as functions on one value, **`pointed` is simply absent from
the paging step**, so the bug has no way to be expressed.

Focus stopped previewing too, and deliberately: tabbing into the grid moves the
tab stop and paints nothing. Only the pointer and the arrow keys are pointing.

### Reproducing it, since the suite cannot

`npm run build && npm run harness`, then in the console on
`dev/harness.html?bare=1&open=1&start=&end=`:

```js
const marks = () => [...document.querySelectorAll('[data-position]')]
    .filter((b) => b.dataset.position !== 'none')
    .map((b) => `${b.dataset.day}:${b.dataset.position}`);

document.querySelector('[data-day="2026-09-07"]').click();
[...document.querySelectorAll('.DateRangePicker-nav-button')].pop().click();
setTimeout(() => console.log(marks()), 100);
```

`[]` is the fix. Before it, seven entries — `2026-10-01:between` through
`2026-10-07:end`. The same script with an arrow key instead of the nav button
must print two entries, or the keyboard preview has been broken in the process.

**This is the second bug in this control that only a page could show**, after
the popover clipped in a short frame, and both were found by looking rather
than by asserting. The suite drives the built bundle through
`react-dom/server`, which runs a component once and never updates it — so every
transition above is unreachable from `npm run smoke` by construction, not by
omission.

## 0.3.0 — a date and time range, measured before it is written

Picked by looking outward, the way `pcf-data-table` 0.4.0 was. The PCF Gallery's
request board has one date topic that people keep reading — *Start and End
Date/Time Control*, 1,841 views — and it is marked completed with a follow-up
from the requester saying the control they were pointed at "does not allow for
the selection of times". That is this control's own `docs/limitations.md`,
first bullet: **whole days only**, and it does not even appear on a Date and
Time column. `docs/faq.md` says *open an issue if you need times*. 0.3.0 is
that issue.

**0.2.7 is a probe build and is not a release.** It ships the one manifest
change the feature cannot be measured without — the two bound properties
type-grouped over `DateAndTime.DateOnly` and `DateAndTime.DateAndTime` — plus
`DateRangePicker/probe.ts`, which logs one object once and parks four calls on
`window.__pcfDateRangeProbe`. It added no behaviour, and it is gone: the probe
and its lines in `index.ts` were deleted before the first line of 0.3.0 was
written. The type-group stays, and 0.2.7 was never tagged.

One thing the probe build already settled without a form: **a type-group whose
members are all `DateAndTime.*` costs nothing in the generated types.**
`refreshTypes` still emits `DateTimeProperty` for both bound properties, so
`raw` stays `Date | null` and `attributes` stays `DateTimeMetadata`. The
`raw: any` fallback `pcf-choices-picker` paid for is what a group with no
common generated type gets — the rule the skill already states for
`Whole.None | Decimal`, now with a second family behind it.

### The design, in brief

- **Times appear when the bound column has them.** On a model-driven form the
  column's `attributes.Format` decides; on canvas there is no column, so a new
  `time` Enum input (`auto` / `show` / `hide`) decides, defaulting to
  `auto`, which is "whatever the column says, and hide when nothing does".
- **Each column is judged on its own.** If the maker portal allows a Date Only
  start with a Date and Time end (question 1), the start stays a whole day and
  the end carries a time. The two columns already have separate `Behavior`
  handling, so this is the same shape one level up.
- **A time box beside each date box in the popover**, `<input type="time">`,
  for the same reason the date boxes are the browser's: one value format at one
  boundary. The calendar itself is unchanged; picking a day keeps whatever time
  the box holds, and a day picked with no time yet gets the column's current
  time or midnight.
- **The day-anchoring rule narrows rather than goes away.** `atMidday` and the
  midday write exist because a whole day held as an instant moves across
  timezones. A Date and Time value *is* an instant, so it is written as the
  moment the user meant and never re-anchored. Only a Date Only column keeps
  the midday write.
- **Whose clock the time is on is not designed here.** The native field shows
  a Date and Time value in the *Dataverse user's* timezone, and 0.2.4 measured
  that zone routinely differing from the browser's. Whether the control
  converts through `userSettings.getTimeZoneOffsetMinutes()` to agree with the
  form, and what a TimeZoneIndependent column hands over at all, are questions
  9, 6 and 10 below — and the answer decides the whole conversion layer.
- **Duration gains an hours part** when either end carries a time; the range
  rules gain "end before start" *by instant* on a same-day pair.
- **`minDate` and `maxDate` stay Date Only.** A bound on the day is what a
  maker means by a bound.

**Amended 2026-09-12, after both Date and Time pairs (questions 6 and 7).**
Whose clock the time is on is decided, and it is neither of the two the bullet
above weighed. **On write, the platform reads a Date by its browser-local
components and treats them as the wall clock** — for every behaviour. What it
does with that wall clock is the behaviour: User Local converts it out of the
Dataverse user's zone to UTC; Time Zone Independent stores it as it is. On
read, the two hand the wall clock back in different halves of the Date: User
Local as a true instant, Time Zone Independent in the UTC components.

So the control works in one representation throughout — **wall-clock Dates**,
local components meaning the clock on the user's wall — and converts at
exactly two places, the way `dayFromPlatform`/`dayToPlatform` already do
for days:

- **in, User Local (1):** `raw` is an instant; shift it by
  `userSettings.getTimeZoneOffsetMinutes(raw)` (the date argument is not
  optional — question 9) and rebuild as local components.
  `formatUTCDateTimeToUserDate(raw)` is the same arithmetic and is the
  cross-check in the rig, not the implementation: it is not in the typings.
- **in, Time Zone Independent (3):** `raw` carries the wall clock in its UTC
  components; rebuild those as local ones. The existing branch, one level
  down.
- **out, both:** hand the wall-clock Date over verbatim. No re-anchoring, no
  midday — the components *are* the value.

Every time shown in the popover is then the one the native field's
`formatted` shows, and every time typed is the one the form will store. The
browser's zone is used in neither direction. A Date Only column keeps the
0.2.x day handling untouched, midday write included.

### What must be measured first

Every bullet above rests on at least one claim nothing in this repository has
watched a platform make. The probe build asks these, in this order, and the
answers are written back here as *Measured* before a line of the feature
exists. **A question answered the wrong way removes the feature that depends on
it rather than being worked around** — that rule cut the lookup editor from
`pcf-data-table` 0.4.0 and is the reason to ask first.

The form needs two columns it may not have yet: a **Date and Time / User Local**
pair and a **Date and Time / Time Zone Independent** pair on `account`. The
second pair is the one no control in the catalogue has ever bound, and the
audit on the gap map has been asking for it since `pcf-date-range-picker`
disproved `pcf-sla-timer`'s claim that `Behavior` needs no branch.

1. **The maker portal, with a type-group on two bound properties.** After the
   upgrade, is the control still bound on `cll_startdate`/`cll_enddate`, or
   did the property type change under an installed binding reset it? Is it now
   offered in the control picker on a Date and Time column? When placed on
   one, does the *End date* column picker list Date Only columns, Date and
   Time columns, or both? Can a Date Only start be paired with a Date and
   Time end?

   *Measured 2026-09-12, in part.* The existing binding on
   `cll_startdate`/`cll_enddate` **survived** the type change — the first
   dump after the upgrade came from it, still bound, still reading the right
   day. The control **is** offered on a Date and Time column, and placed on
   `cll_windowstart` the End picker offered `cll_windowend`, another Date and
   Time column. Whether that picker also lists Date Only columns beside them,
   and whether a mixed pair is accepted, is still unobserved.
2. **Import.** What, verbatim, does the import say for a manifest whose bound
   property types changed? Nothing, a warning, or a refusal?

   *Measured:* —
3. **`property.type` per placement.** From `dump()`: `startDate.type` and
   `endDate.type` on each pair. Expected `DateAndTime.DateOnly` and
   `DateAndTime.DateAndTime`; this is the value the control would branch on.

   *Measured 2026-09-12, Date Only pair.* `startDate.type` and `endDate.type` are
   both the string `'DateAndTime.DateOnly'` — the resolved member, not the
   group name. An **unbound optional input** (`minDate`) reports `type: null`,
   `raw: null`, and — worth knowing — `security: {}` and `attributes: {}`:
   empty objects, not `undefined`. A bound column with no field security
   reports the full `{ secured: false, editable: true, readable: true }`. The
   rig withholds `security` as `undefined`; the host does not, on either kind
   of property. The Date and Time pairs are still to be read.
4. **`attributes` on a Date and Time column.** The exact `Format` string
   (`'dateandtime'`? `'DateAndTime'`?), the `Behavior` number, and the full
   key list — anything beyond `Behavior`, `Format`, `ImeMode`, `LogicalName`,
   `DisplayName` that the typings do not carry.

   *Measured on the Date Only column; the Date and Time column is still to be
   read.* The node carries far more than the typings' three keys:
   `DisplayName`, `LogicalName`, `Type: 'datetime'`, `IsSecured`,
   `RequiredLevel`, `ImeMode`, `EntityLogicalName`, `Precision: 2`,
   `Format: 'date'`, `Behavior: 2`, `Options: null`, `SourceType`,
   `Description`, `Timestamp`. So the format vocabulary is lower-case
   (`'date'`, and presumably `'datetime'` for the other), and
   `Xrm.Page.getAttribute(...).getFormat()` says the same `'date'`.

   *And on the Date and Time column, 2026-09-12:* the same fourteen keys with
   `Format: 'datetime'` and `Behavior: 1`. So the vocabulary is
   `'date'` / `'datetime'`, lower-case, and the control can branch on it.
5. **`raw` on a User Local Date and Time column.** `raw.iso` against
   `xrm.value.iso` and against the time the native field shows. Expected: the
   same instant, and the native field showing it in the Dataverse user's zone.

   *Measured 2026-09-12.* `raw`, `Xrm.Page.getAttribute().getValue()` and the
   Web API **all agree**: `2026-09-18T13:30:45Z`, one instant, no six-hour
   split — that split is a DateOnly-behaviour artefact and User Local has none
   of it. The platform's own `formatted` reads `'9/18/2026 8:30 AM'`, which
   is 13:30Z in the **Dataverse user's** zone (UTC-5 today), and
   `formatTime(raw, 1)` renders the same string. `formatDateShort(raw, true)`
   renders `'7:30 AM'` — the browser's zone — and is therefore the wrong call
   for a time on a form. What the native field's text box shows is still to
   be read off the screen, but `formatted` is the platform's own rendering
   and there is no reason to expect the field to differ from it.
6. **`raw` on a Time Zone Independent Date and Time column.** The audit's open
   item. Is the wall-clock time in the **UTC** components — the way a DateOnly
   column keeps its day — or in the local ones? Does `xrm.value` disagree with
   `raw` by the user's offset, the way the two did for DateOnly in 0.2.5?

   *Measured 2026-09-12.* **Yes — the wall-clock time is in the UTC components**,
   exactly as a DateOnly column keeps its day. The server holds
   `2026-09-18T08:30:45Z`; `raw` is that same string as a Date, so
   `raw.utcParts` reads `08:30:45` and `raw.localParts` reads `02:30:45` in
   the UTC-6 browser. `Xrm.Page.getAttribute().getValue()` is
   `2026-09-18T14:30:45Z` — local components `08:30:45` — so the two APIs
   disagree by the browser's offset, the DateOnly split reproduced with a
   time in it. `formatted` reads `'9/18/2026 8:30 AM'`, the wall clock;
   `formatTime(raw, 3)` and `formatTime(raw, 2)` render the same;
   `formatDateShort(raw, true)` renders `'2:30 AM'`, which is wrong on this
   host for the third time in three columns. `dayFromPlatform`'s
   `storesTheDayItself` branch extends to the time unchanged: rebuild the
   UTC components as local ones, and the value is the wall clock.
7. **The write shape, per behaviour.** `write('2026-09-18T14:30:45Z',
   '2026-09-19T09:15:00Z')`, save, hard-reload, then `dump()` and
   `readBack()`. On User Local, does the server hold `14:30:45Z`? On Time Zone
   Independent, does it hold `14:30` wall-clock, `14:30` shifted by the user's
   offset, or something else — and which `Date` shape makes it hold `14:30`
   wall-clock? Does `write(null, null)` clear both?

   *Measured 2026-09-12, User Local half.* **The platform does not store the
   instant it is handed. It stores the Date's browser-local wall clock, read as
   the Dataverse user's wall clock.** `write('2026-09-18T14:30:45Z',
   '2026-09-19T09:15:00Z')` handed over two instants whose local components
   in the UTC-6 browser are 08:30:45 and 03:15:00; after save and reload the
   Web API holds `2026-09-18T13:30:45Z` and `2026-09-19T08:15:00Z` — 08:30:45
   and 03:15:00 **in UTC-5**, the user's zone today, one hour off the instants
   handed over. `formatUserDateTimeToUTC(x, 1)` is that exact arithmetic,
   and `formatUTCDateTimeToUserDate(raw)` is its inverse (it returned
   `14:30:45Z`, whose local components are the stored wall clock).

   This is the mechanism under every 0.2.x date bug, now measured directly
   rather than inferred from a table of viewers: a whole day handed over at
   local midnight is re-read as the user's midnight, and any hour of
   difference between the two zones lands it on the wrong day. `atMidday`
   survived it by accident of being twelve hours from the boundary. **For a
   time it cannot be survived — it has to be modelled.** The design section
   below is amended.

   *Time Zone Independent half, same day.* The same two instants handed over —
   local components `08:30:45` and `03:15:00` — and the server holds
   `2026-09-18T08:30:45Z` and `2026-09-19T03:15:00Z`: **the local
   components, stored verbatim, no conversion.** So the write contract is the
   same for both behaviours — *the Date's browser-local components are the
   wall clock* — and only what the platform then does with that wall clock
   differs: User Local converts it out of the user's zone to UTC, Time Zone
   Independent keeps it. Neither reads the instant. `dayToPlatform`'s
   UTC-midday write for behaviours 2 and 3 has therefore been landing the
   right day by a different route than it thought — a UTC-midday Date in a
   UTC-6 browser has local components of 06:00, and 06:00 on the right day
   is what got stored — and it stays as it is, because it is measured to
   work and a day has twelve hours to spare.

   **The clear is unmeasured, twice.** `write(null, null)` reported handing
   over `null` for both on each pair, and each read-back afterwards returned
   the same values under the *same ETag* (`W/"33739104"`, then
   `W/"33739107"`) — so either the form never went dirty or it was not
   saved. Two identical outcomes make the first reading the likelier one.
   On the follow-up list, with the question sharpened: after
   `write(null, null)`, do the native fields blank and does the form show
   unsaved changes?
8. **Seconds.** After 7, does the server hold `:45`, and does `raw` carry it
   back after the reload? Decides the time box's `step` and whether the
   change guard compares to the minute or to the second.

   *Measured 2026-09-12.* **Seconds survive.** `:45` was handed over, the
   server holds `13:30:45Z`, and `raw` carries `:45` back after a hard
   reload; `Precision: 2` on the node is unrelated to it. Only the rendering
   drops them — `formatted` and `shortTimePattern` are `h:mm tt`, and
   `longTimePattern` is the one with `ss`. So a time box with `step=60`
   would silently truncate a value the column holds, and the change guard
   has to compare to the second or a reload will look like an edit.
9. **`userSettings.getTimeZoneOffsetMinutes()`.** Its sign and value beside
   the browser's own `getTimezoneOffset()` — the browser's is minutes *behind*
   UTC, the platform's is documented only as "from UTC" — and whether it
   changes between the January and July dates. And whether, on this machine,
   the two zones differ at all.

   *Measured 2026-09-12.* **The sign is the opposite of the browser's.** In a
   UTC-6 browser `new Date().getTimezoneOffset()` is `360`;
   `getTimeZoneOffsetMinutes()` is `-360` — minutes *ahead* of UTC, the way
   people write "UTC-6". **And the two zones are not the same zone.** The
   browser is `America/Mexico_City`, which has had no DST since 2022 (360 in
   January and July alike); the Dataverse user's zone answers `-360` for
   15 January and `-300` for 15 July, so it observes DST and is an hour ahead
   of the browser for half the year — including, if it is US Central, today.
   **The no-argument call is not "now".** Confirmed on the same form, three
   calls side by side: `userSettings.timeZoneUtcOffsetMinutes` is `-360`,
   `getTimeZoneOffsetMinutes(new Date())` is `-300`, and the PCF
   `getTimeZoneOffsetMinutes()` with no argument answered `-360` — the
   *standard* offset, DST ignored. `Xrm.Utility.getGlobalContext()
   .userSettings.getTimeZoneOffsetMinutes()` with no argument answers
   `-300`, so the two APIs default differently for the same name. **Always
   pass the date**, and pass the date being converted rather than today's:
   a range that straddles a DST change has two offsets.
10. **`formatting.formatTime` and `formatDateShort(x, true)`.** From
    `formatsOfFixed` (14:30Z on 18 September): what each behaviour renders,
    in which zone, and whether any of the thirteen calls throws.

    *Measured 2026-09-12, on 14:30Z.* None of the thirteen calls threw, and
    **the formatters do not agree on whose clock it is:**

    | call | rendered | zone |
    | --- | --- | --- |
    | `formatDateShort(x, true)` | `9/18/2026 8:30 AM` | browser, UTC-6 |
    | `formatTime(x, 0)` | `9/18/2026 8:30 AM` | browser |
    | `formatTime(x, 1)` | `9/18/2026 9:30 AM` | **Dataverse user, UTC-5** |
    | `formatTime(x, 2)` / `(x, 3)` | `9/18/2026 2:30 PM` | the UTC components, unshifted |
    | `formatDateAsFilterStringInUTC(x, true)` | `2026-09-18T08:30:00` | browser components, mislabelled UTC |
    | `formatUTCDateTimeToUserDate(x)` | a Date at `15:30Z` | shifts by (user − browser) = +60 min |
    | `formatUserDateTimeToUTC(x, 1)` | a Date at `19:30Z` | shifts by −(user offset) = +300 min |

    Two things follow. **`formatTime` renders the date as well as the time**,
    so its name lies and it cannot be used for a time-only label. And
    **`formatTime(x, 1)` is the only call here that renders in the Dataverse
    user's zone**; `formatDateShort(x, true)` uses the browser's. Which of
    the two the native Date and Time field agrees with is question 5, and it
    is the question that decides the conversion layer. The last two calls are
    not in the typings and shift *components*, not instants — usable, but
    only once the sign convention above is pinned. Against the DateOnly
    `raw` (`2026-08-12T00:00Z`) `formatTime(x, 2)` rendered
    `8/12/2026 12:00 AM` — the right day, read out of the UTC components,
    which is the platform doing what `dayFromPlatform` does.
11. **`dateFormattingInfo` on a real organisation.** `shortTimePattern`,
    `amDesignator`, `pmDesignator`, `timeSeparator`, and the key list. The
    fixture has always supplied these; whether a live tenant fills the time
    half decides whether the control can tell 12-hour from 24-hour without
    asking the browser.

    *Measured 2026-09-12.* Fully populated, and under **two spellings at once**:
    every key is present Pascal-cased (`ShortTimePattern`) and camel-cased
    (`shortTimePattern`). The camel-cased ones are what the typings name.
    For this organisation: `shortDatePattern: 'M/d/yyyy'`,
    `shortTimePattern: 'h:mm tt'`, `longTimePattern: 'h:mm:ss tt'`,
    `timeSeparator: ':'`, `amDesignator: 'AM'`, `pmDesignator: 'PM'`,
    `firstDayOfWeek: 0`. So the control *can* tell 12-hour from 24-hour from
    the platform — `tt` in the pattern — without asking the browser.
12. **The Date Only pair still reads the right day.** `dump()` on the original
    `cll_startdate` placement: `startDate.raw.utcParts` names the day the
    native field shows. The type-group must not have cost 0.2.6's fix.

    *Measured 2026-09-12.* Holds. `raw` is `2026-08-12T00:00:00.000Z` and
    `raw.utcParts` names 12 August; `Xrm.Page.getAttribute('cll_startdate')
    .getValue()` is `2026-08-12T06:00:00.000Z`, local midnight of the same
    day — the six-hour disagreement from 0.2.5, reproduced exactly. The
    type-group cost nothing. **And a cheaper reading appeared:** the
    property's own `formatted` is `'8/12/2026'`, the right day, straight
    from the platform — where `formatDateShort(raw)` gives `'8/11/2026'`.
    The control currently formats `atMidday(day)` itself; `formatted` would
    do for the trigger, though not for the calendar's cells.

### What the answers decide

| Answer | Consequence |
| --- | --- |
| 1 — the existing binding reset | `docs/migration.md` is written for 0.3.0, and the release notes say so first. |
| 1 — mixed pairs refused by the portal | the per-column judgement above is dead code and is not written. |
| 2 — the import refuses | the type-group is not a change 0.3.0 can ship; a separate control (`DateTimeRangePicker`) is the shape instead. |
| 4 — no `Format` on the node | the control cannot tell a column's format on its own, and the `time` Enum is the only switch — on both hosts. |
| 6 — TZI is *not* in the UTC components | `dayFromPlatform`'s `storesTheDayItself` branch is wrong for behaviour 3 with a time, and 0.3.0 splits 2 from 3. |
| 7 — no shape persists a TZI wall-clock time | TZI columns are read-only in 0.3.0, and `docs/limitations.md` says so with the measurement. |
| 8 — seconds are dropped | `step` is 60 and the change guard compares minutes. |
| 9 — the zones differ and the sign is opposite | the conversion layer is written against the platform's sign, with the browser's used nowhere. |
| 11 — the time half is empty | 12/24-hour follows the browser's locale, and the FAQ says why the form and the box can disagree. |

### What shipped

Built against the measurements above and nothing else. 92 smoke assertions, up
from 70; the three that carry the release were mutation-tested — the User
Local read moved to browser components, the offset call stripped of its date
argument, the timed write anchored at midday — and each broke the suite, with
the bundle hash checked across every rebuild so a mutation that never built
could not pass as one that did.

- **`range.ts`** gains `ColumnShape` (`behavior` + `hasTime`), an `OffsetFor`
  type, and `fromPlatform`/`toPlatform` one level up from
  `dayFromPlatform`/`dayToPlatform`: a whole day goes through the old pair
  untouched; a moment is rebuilt from the UTC components for behaviour 3, slid
  by `getTimeZoneOffsetMinutes(raw)` and rebuilt for behaviour 1, and handed
  back **verbatim** on the way out. `validateRange` gains `byInstant`, a
  same-day order check that applies only when both columns carry a time.
  `timeOf`, `withTime`, `toTimeInputValue`, `fromTimeInputValue` and
  `isSameSecond` are the time-of-day helpers.
- **`calendar.ts`** gains the time half of `CalendarLocale` —
  `shortTimePattern`, `amDesignator`, `pmDesignator`, read field by field like
  the rest — and `formatTimeOfDay`, a .NET short-time-pattern renderer. The
  control's own rather than `context.formatting`, because question 10 measured
  the platform's time formatters disagreeing on whose clock to use and every
  one of them printing the date in front of the time.
- **`index.ts`** decides `hasTime` per column: `attributes.Format ===
  'datetime'` on a form, the new `time` Enum on canvas (`show`), with `hide`
  overriding either. The change guard compares to the second for a timed
  column and by day for a whole-day one. `getOutputs` goes through
  `toPlatform`.
- **The manifest** carries the type-group and a `time` Enum
  (`auto`/`show`/`hide`, default `auto`); five `.resx` files carry its
  strings, the two time-box labels and the four elapsed-time fragments.
- **The component** adds an `<input type="time">` beside each date box whose
  column carries a time — disabled while that end has no day, minutes only —
  and keeps each end's time across a day pick, a preset and a typed date. The
  trigger reads date and time; the duration becomes elapsed time to the
  minute when either end has a time.
- **On a phone** — below 36rem — one month, the quick ranges as chips, the
  date and time boxes wrapping as pairs, and the field value wrapping rather
  than truncating. Between 36rem and 44rem the chips stay and both months
  return. Desktop is unchanged.
- **The rig** models the measured contract in `host.store`: the write reads
  local components as the wall clock, User Local converts them out of the
  user's zone, TZI keeps them; `raw` is what the server holds. `userOffset`
  is in the platform's sign, the no-argument offset call answers the standard
  offset an hour behind, and the fixture's time pattern is `HH:mm` so a
  twelve-hour assumption shows. The harness page gains switches for format,
  `time`, behaviour and offset, and its date boxes take `yyyy-mm-ddTHH:mm`.

### Found by looking, not by asserting

Two, both in the stylesheet, both invisible to `react-dom/server`:

- **The time box clipped its own designator.** `7.5em` looked like room for
  `08:30 AM` and Chrome rendered `08:30 AN` — the browser's time input draws
  a clock glyph inside its width and the last letter went under it. `9.25em`.
- **Four typed boxes pushed the Done button off the screen.** The popover
  surface takes its width from its content, and a `flex-wrap` row still
  reports its single-line width *as* content — so the footer, which had always
  fitted, widened the whole surface past the viewport and the browser clipped
  it. `contain: inline-size` on the footer takes it out of that measurement:
  the calendar decides the width and the footer wraps inside it, with the
  action buttons pushed to the end of their own line.

Neither is a wrong value. Both are the class of defect the skill says
screenshots exist to find, and the screenshot pass found them on its first
frame.

**And a third, from the form on a phone.** At a viewport just under 500px the
popover showed the quick-range rail as seven full-width rows, the two months
stacked underneath, and the footer below the fold — and the field read
`9/12/2026 6:00 AM – 10…`. Three separate causes:

- The chip rule was keyed to `max-width: 30rem` (480px), so at 495px it had
  not fired, and a rail that cannot sit beside the months wraps as a
  *column*. It is 44rem now, which is where the rail and two months stop
  fitting side by side.
- Two months side by side need about 464px; below that the second wraps under
  the first and doubles the height. The component now asks
  `matchMedia('(max-width: 36rem)')` and renders one month, and `moveFocus`
  takes the window size so arrowing off the 30th pages to October rather
  than into a month that is not drawn. Driven in the harness: 19 ArrowRights
  from the 12th end on Oct 1 with the heading reading October.
- The field value was `white-space: nowrap` with an ellipsis, which on a phone
  hides the end of the range. Below 36rem it wraps.

Two more were visible only at that width: the footer's date and time boxes
wrapped individually and orphaned *End time* on a row of its own — they are
grouped as pairs now, so a pair wraps as a unit — and `dev/harness.html` had
no `<meta viewport>`, so a phone rendered it at 980px and no width query could
ever fire there.

The second look, from the form again: the chip row makes the surface as wide
as the screen, so a one-month grid at its desktop 224px sat beside an empty
half, over a blank sixth row. Below 36rem the month now fills the surface —
44px rows, a 40px circle for the day, the band painted on the *cell* (full
width between the ends, half width under an end) because a circle inside a
wider cell would otherwise leave a gap in it either side of every day — and
a row with no day in it is dropped. Both rules lean on `:has()`, which the
mobile WebView has.

And the third: the desktop cap of `80vh` put the Done button behind a
scrollbar on a 603px-tall form where the whole popover would have fitted.
Below 36rem the cap is the viewport less a margin (`100dvh`, `100vh` for a
WebView without it), the rows are 40px with a 36px circle, and the chip and
body spacing is tightened — a two-row rail, a five-row month and a four-box
footer come to 531px, which fits a 375×667 phone with the field at the top
and no scroll. The scroll is still there for a screen shorter than that,
which is what it was always for. The glyph in the field also gained the native fields' hover:
brand blue and a tooltip, on the glyph alone.

### Not verified in 0.3.0

*Walkthrough, 2026-09-12.* 0.3.0 went onto the Accounts form on all three pairs
— Date Only, User Local and Time Zone Independent — and came back "looks good
and works as expected", including the phone layout on a device, after three
rounds on the phone layout that each started from a screenshot of the form:
the glyph hover, the chip and one-month breakpoints, and the surface using the
viewport height rather than 80vh. That is the release-level verdict; the
items below were not each measured individually and stay listed.

- **Each item, individually.** 0.3.0 was imported and walked through (above),
  and the verdict was the release's, not a measurement per item. The
  conversion layer is written from the 0.2.7 measurements and the rig repeats
  those measurements back, which is the strongest thing a rig can do and is
  still not a form; a Web API read-back of a time typed on the form is the
  one reading that would close it, and was not pasted.
- **The clear on a Date and Time column.** `write(null, null)` never dirtied
  the form on either pair (same ETag before and after), and the probe could
  not say whether the null was refused or the form was never saved. The
  control's clear path is unchanged from 0.2.x, where it works on Date Only
  columns; whether a Date and Time column accepts `null` from a virtual
  control is the first thing to try on the form.
- **A mixed pair in the maker portal.** Whether the End picker offers a Date
  Only column beside a Date and Time start is unobserved (question 1). The
  control handles the pair either way; the portal may never produce it.
- **The import message** (question 2). The probe went in as an upgrade of an
  installed solution and nothing was captured.
- **A time on canvas.** Measured for 0.3.2, and the premise here was wrong:
  canvas does hand over `attributes`. See *0.3.2* below.
- **A twelve-hour organisation end to end.** `formatTimeOfDay` is asserted
  against `h:mm tt`, the pattern measured on the live tenant, and the harness
  renders `8:30 AM` — but the box beside it is the browser's, in the
  browser's locale, and the two can disagree on a machine whose locale is not
  the organisation's. The FAQ says so.
- **DST inside a range.** The offset is asked per date, which is the design;
  a range whose two ends sit either side of a DST change has not been put
  through a form.
- **The phone layout on the Power Apps mobile app itself.** Verified at
  375px, 495px and 650px in a desktop browser's emulation and in the
  harness; the mobile app's WebView, its viewport meta and its own chrome
  around the form are the unmeasured half.

## 0.3.1 — a scrollbar that appeared for a tenth of a second

Reported from the form the day 0.3.0 shipped: open the picker and a vertical
scrollbar appears on the popover, then vanishes about a second later — desktop
and phone alike. The screenshot caught the surface mid-fade, which pointed at
the entrance animation and was a red herring: Fluent's two keyframes animate
opacity and a translate, neither of which touches layout.

**What it was.** Sampled every 8ms from the click in `npm start`, which hosts
the real Fluent (the dev harness's stub could never have shown this): between
roughly 20ms and 120ms after opening, `scrollHeight` read 546 against a
`clientHeight` of 545, with every child's height unchanged — and two extra
children present, one of them ending exactly one pixel past the content.
Tabster, Fluent's focus trap, inserts two `<i data-tabster-dummy>` guards at
the start and end of the surface **in flow**, and gives them
`position: fixed` about a hundred milliseconds later. Until it does, the
trailing guard is a one-pixel line box under the footer, and one pixel of
content past the surface is a scrollbar. The stylesheet now takes them out of
flow from the first frame; Tabster's inline `fixed` then supersedes it, and
the trap still wraps (measured: Tab from Done lands on the first chip).

**What it also found.** Fluent's own `PopoverSurface` class sets
`padding: 16px`, Griffel injects it after this stylesheet, and one class
against one class is decided by order — so `.DateRangePicker-popover {
padding: 0 }` had been losing since 0.2.0, silently, and the surface carried
32px of padding around a body and a footer that have their own. The harness
stub has no padding to lose to, which is why every measurement here was 32px
shorter than the form's: 531px in the harness, 577px with real Fluent, against
a 579px cap at a 603px viewport. That two-pixel margin is why 0.3.0 scrolled on
the form where the harness said it would not. The padding rule now lives under
a doubled selector — and *only* the padding, because doubling the whole
surface rule outranked the narrow media rules below it, which are one class
deep, and silently disabled the phone height cap. Measured after: 547px.

Two rules for the file, both learned here: **a Fluent surface's own class is a
competitor for every declaration on that element**, so check the computed
style rather than the stylesheet; and **the stub is not the surface** — a
measurement that has to be true of the real popover is taken in `npm start`.

### Not verified in 0.3.1

- The fix is measured in `npm start` at 525×603 and on the desktop pane; the
  form itself is the walkthrough.
- Tabster's guard timing is Fluent 9.46's. A later Fluent that inserts the
  guards already positioned makes the rule redundant, not wrong.

## 0.3.2 — a canvas app states a behaviour for no column

Every release through 0.3.1 assumed a canvas app hands a bound property no
`attributes`; this file, the control's comments, its rig and the skill all
said so. A probe control read a published canvas app on 6 October 2026
(`.probe-kit/attributes-probe` beside this repository has the dumps): every
bound property gets an `attributes` that describes the *property* — an empty
`EntityLogicalName`, its own name as `LogicalName` — and a date property gets
a `Behavior` and a `Format` with it, over a `raw` that is the true instant
(local midnight for a day). It is the same from a literal, a variable, a
collection and a Dataverse Date Only column.

**For this control Studio lists both properties as `DateTime`**, although the
type group names `DateOnly` first, so the placeholder is `Behavior: 3`,
`Format: 'datetime'` for every binding. 0.3.1 believed both. Watched in a
canvas app with the released 0.3.1 build, the same app read in three zones:

| Bound to | Mexico City (UTC−6) | Berlin (UTC+2) | Tokyo (UTC+9) |
| --- | --- | --- | --- |
| `Date(2026, 10, 6)` … `Date(2026, 10, 9)` | 10/6/2026 6:00 AM – 10/9/2026 6:00 AM | 10/5/2026 10:00 PM – 10/8/2026 10:00 PM | 10/5/2026 3:00 PM – 10/8/2026 3:00 PM |
| a Dataverse Date Only column, 20 Oct | 10/20/2026 6:00 AM | 10/19/2026 10:00 PM | 10/19/2026 3:00 PM |
| `DateTimeValue("2026-10-06T23:30:00Z")`, `time: show` | 10/6/2026 11:30 PM | 10/6/2026 11:30 PM | 10/6/2026 11:30 PM |
| the same, `time: auto` | 10/6/2026 11:30 PM | 10/6/2026 11:30 PM | 10/6/2026 11:30 PM |

So: a time under `auto` although the docs said whole days; the **UTC** clock
in every zone (that instant is 5:30 PM in Mexico City and 1:30 AM on the 7th
in Berlin); and the day itself a day early east of UTC. From UTC−6 a plain
date still names the right day, which is the only reason this lived through
four releases written there.

**The fix is one question, asked once**: `columnOf` in `index.ts` takes
`attributes` as a column's only when `EntityLogicalName` names a table (it
was `cll_loan` on a form for a date, a date-time, a text and a choice column,
and empty for every property in canvas). `Behavior` and `Format` are read
through it; with no column the value is an instant, `auto` shows no time, and
the user-offset call is never made — in canvas it answers the browser's
`getTimezoneOffset()`, the opposite sign to a form's, and would have been
wrong too.

**The rig was the reason nothing failed.** `dev/host.js` modelled canvas as
`behavior: undefined`. It now has `host: 'canvas'` with the placeholder as
read, and the suite asserts a canvas day in Mexico City, Berlin, Tokyo and
Auckland by switching `TZ` inside the run. Against the 0.3.1 bundle the new
assertions fail 11 of 109; against 0.3.2 none.

**Watched in a canvas app with 0.3.2**, the same published app on 7 October
2026, a fourth zone added:

| Bound to | Mexico City (UTC−6) | Berlin (UTC+2) | Tokyo (UTC+9) | Auckland (UTC+13) |
| --- | --- | --- | --- | --- |
| `Date(2026, 10, 6)` … `Date(2026, 10, 9)` | 10/6/2026 – 10/9/2026 | the same | the same | the same |
| a Dataverse Date Only column, 20 Oct | 10/20/2026 | 10/20/2026 | 10/20/2026 | 10/20/2026 |
| `DateTimeValue("2026-10-06T23:30:00Z")`, `time: show` | 10/6/2026 5:30 PM | 10/7/2026 1:30 AM | 10/7/2026 8:30 AM | 10/7/2026 12:30 PM |
| the same, `time: auto` | 10/6/2026 | 10/7/2026 | 10/7/2026 | 10/7/2026 |

And a range picked in the player, 12 to 15 October, read back by a label as
`Text(picker.startDate, "yyyy-mm-dd hh:mm")`: `2026-10-12 12:00 > 2026-10-15
12:00` in all four zones — local midday of the day picked, as the suite
asserts.

**Getting the new build into the app took a save, not only a publish.** A
published canvas app serves the bundle from its own package (the player
fetched `PCFHub.DateRangePicker.bundle.js` from the app's runtime address,
24,591 bytes while the environment's web resource was already 24,698), and
Studio ran the new build in the editing session without marking the app
changed: Save stayed disabled, and two publishes in that state left the player
on 0.3.1. Importing the component again changed nothing either. An edit to any
formula, then Save, then Publish, and the player served 24,694 bytes. Which of
the last steps counts was not separated — the re-import came before the edit.

### Not verified in 0.3.2

- **A picked time read by a formula.** Only whole days were picked in the
  player; the two time inputs under `time: show` were not typed into.
- **Sources other than a literal and Dataverse.** A SharePoint, Excel or SQL
  date was not bound. Nothing read so far depends on the source.
- **A phone player.** Desktop browser only.

## 0.3.4 — a popover left open over the header

pcf-lookup-search 0.3.0 was reported with its list riding up over the form's
header after the form scrolled. This popover is portalled the same way.
Measured on the test form, 2026-10-14, on 0.3.1: the popover open, a scroll
that put the field at y 221 (the form's scroller starts at 286) left the
popover open, drawn from 253, over the tabs and header, flagged
`data-popper-reference-hidden`.

The shared `lib/close-when-hidden` closes it once less than half the field is
visible, and the first build (0.3.3, imported to the test environment only)
found the second half of the problem: the popover closed, Fluent's
`trapFocus` handed focus back to the field, and focusing it scrolled the form
from scrollTop 491 back to 269 — the user's scroll undone. 0.3.4 focuses the
field itself first, with `preventScroll`, so there is nothing to restore.
Walked on 0.3.4 at 1100×650: a 60px scroll kept the popover; the scroll that
put the field at 230 closed it, the form stayed at 491, focus was on the
field, and the record was not dirty. An abandoned first click is dropped with
the close, as on Escape. **0.3.3 was never released**; the tag goes from 0.3.2
to 0.3.4.

## 0.4.0 and 0.4.1 — ranges of your own, bounds that move, a month and year jump

Picked by the thirtieth demand survey (29 October 2026). Over twelve days on the
hub this control was the steadiest climber (21 → 24 → 25 downloads, fourth
overall), and its own limitations page named three gaps:
- ten fixed quick ranges;
- bounds fixed at configuration time on a model-driven form;
- no month or year jump.

Two PCF Gallery controls, Quick Date Navigator and RangeBoundDatePicker, exist
for exactly those gaps.

### What must be measured first — probe 0.3.9

0.3.9 was a probe build and never tagged. It shipped the manifest 0.4.0 needs
(`minDays`, `maxDays`, `fiscalYearStart`, WebAPI not required) and
`DateRangePicker/probe.ts`, which logged one snapshot and parked `dump()` and
`org()` on `window.__pcfDateRangeProbe`. It was imported to the test
environment, and `minDays` was set to `-30` in the form XML of the Date Only
pair only. The organisation's fiscal start was moved to 1 April through the Web
API for the reading. The probe and its line in `index.ts` were deleted before
0.4.0 was written.

1. **Can the organisation row be read through the control's own `webAPI`?**
   *Measured 2026-10-29, as a System Administrator.*
   `retrieveMultipleRecords('organization', '?$select=fiscalcalendarstart,…')`
   resolved with one row: `fiscalcalendarstart` the string
   `"2022-04-01T10:59:00Z"` with a formatted value `"4/1/2022"`,
   `fiscalperiodtype` `2002` (formatted "2,002": quarters, the organisation's
   period format being *Quarter {0}*) and `fiscalyeardisplaycode` `1`. **Not
   measured for a user without System Administrator**, so the control treats
   a refusal as January.
2. **Which day does `fiscalcalendarstart` hold?** *Measured.* Learn lists the
   column as UserLocal behind a Date Only format, the shape 0.2.x spent four
   releases on, and the value is an instant. Set as 1 April, it holds
   `10:59Z`. In the Dataverse user's zone (−300 that day) that is
   05:59 on 1 April, which is the day the formatted value names. It would be
   2 April east of UTC+13. A start entered near midnight would sit on the
   other side of the UTC day. So the month is read from the instant moved
   into the user's zone (`monthOfFiscalStart`), never from its UTC or browser
   components. The original value, read before anything changed, was
   `"2022-01-01T10:59:00Z"`. That is the same time of day, so the settings
   page writes a fixed hour, not midnight.
3. **A negative and an unset Whole input.** *Measured at runtime.* `-30` in
   the form XML arrives as the number `-30`, `type: 'Whole.None'`. An unset
   `maxDays` arrives as `raw: null, type: null`. **Whether the modern form
   designer lets a maker type `-30` is not verified**: the value went in
   through the form XML.
4. **The month-name arrays.** *Measured.* `monthNames`,
   `abbreviatedMonthNames` and both genitive arrays arrive with **13** entries,
   the last an empty string. That is .NET's shape, and the reason
   `toCalendarLocale` takes the first twelve and falls back unless all twelve
   are there. `yearMonthPattern` is `MMMM yyyy`.
5. **Canvas.** *Not measured.* No canvas app was run against 0.3.9. The
   control asks the Web API only on a form, so it cannot misread a canvas
   offset, and it treats a missing or failing read as January.

**And one answer nobody asked for, which changed the code.** `fiscalYearStart`
arrived as **`raw: null`**, not as its manifest default `org`. The control was
already on the form before the property existed, so the form XML has no entry
for it, and `default-value` is applied only when a maker configures the
property. So `null` has to mean the default, and `fiscalSetting` reads it that
way. A mutation that read `null` as January fails five assertions.

### What 0.4.0 built (0.4.1 adds W5's fix, below)

**`calendar.ts`**
- **The quick-range grammar.** The tokens are `today`; `lastN` and `nextN`
  for N from 1 to 366; this, last and next week; this, last and next month
  and quarter; month, quarter, year and fiscal year to date; this and last
  year; and this and last fiscal year and fiscal quarter.
- **Their order.** They sort into one canonical order, with the counted ones
  by their count inside their slot. The ten 0.3.x tokens keep their relative
  order, so an existing rail is unchanged.
- **The month jump.** `jumpTo` lands the picked month on the left and clamps
  the focused day into it. Like `pageWindow`, it leaves `pointed` alone, for
  the reason 0.2.6 found.
- **`monthSelectable`** decides which months the month-and-year view disables.

**`range.ts`** gains `effectiveBounds`: the static and rolling bounds, the
tighter of each pair.

**`fiscal.ts`** holds `fiscalSetting`, `monthOfFiscalStart`, and
`readFiscalMonth`, which reads once per Web API object, never rejects, and
answers January on failure.

**`index.ts`**
- **Asks only when it needs to.** The organisation is read only for a rail
  with a fiscal range and `org`. The read is held on the instance as well:
  the rig hands a new `webAPI` to every pass, and so might a host.
- **The user's zone only on a form.** It applies the user-zone offset only
  where a table is named. In canvas the offset call answers the browser's,
  in the opposite sign (0.3.2).

**The component**
- **It waits on the read.** The component holds the read's answer in state,
  because a virtual control cannot ask for another `updateView`.
- **A fiscal button waits visibly.** Until the answer arrives it is
  `aria-disabled` and `aria-busy`, never `disabled`. A user resting on it
  would otherwise be blurred (the workspace's busy-button rule).
- **The month-and-year view.** The left month's heading is a button that
  opens it: a year and twelve months in a 3×4 grid with one tab stop. The
  arrows move (swapped under RTL), Page Up and Page Down change the year,
  Enter picks, and Escape goes back to the days without closing the popover.
  It takes the day grids' size, 248px tall and 464px for two months, so the
  popover does not change shape.

**The manifest, strings and demo**
- **The manifest** gains the three properties and
  `<uses-feature name="WebAPI" required="false">`.
- **The strings.** Five `.resx` files carry 39 new strings each.
- **The demo.** `pcfhub.json` sets the three new inputs in every preset, all
  of them naming a month, so the demo makes no Web API call and stays `full`.
  A new *fiscal* preset shows April quarters within a rolling year.

**The rig and the suite**
- **The rig.** `dev/host.js` hands `minDays`, `maxDays` and `fiscalYearStart`
  over as the form does (`null` when unset) and stands in for `webAPI` with
  the organisation row in the measured shape. It can be refused, delayed or
  absent (canvas). Its date culture's month names are the measured
  thirteen-entry arrays, in German, so an English fallback shows.
- **The suite.** 136 assertions, up from 109. The pure modules are loaded from
  source through the template's `dev/modules.js`, so "today" can be any day.
  Every new range is worked by hand on Thursday 29 October 2026, Monday-first.
  The fiscal ranges are checked for April, July, February and January starts,
  either side of the year boundary and across a leap February.
- **Mutation-tested**, with the bundle hash checked across each rebuild:
  - the fiscal month read from UTC (1 failure);
  - `null` read as January (5 failures);
  - the looser bound winning (1 failure).

### Checked in a browser

Driven with real keys in headless Chrome on the harness:
- The rail shows the eleven new ranges with their English labels.
- From September, the heading button, ↓ (December), Page Down (2027) and Enter
  put December 2027 on the left with focus on the 15th.
- Escape from the view went back to the days, kept the popover open, and
  left focus on the heading.
- The month-and-year view has the day grids' size at 760px wide.
- At 375px the rail is chips and the view fills the width under them.

### Walkthrough on the form — and 0.4.1

0.4.0 went onto the test form's Date Only pair. The pair was configured with
`today,lastWeek,last90,thisQuarter,lastFiscalQuarter,thisFiscalQuarter,fiscalYearToDate,thisFiscalYear,next14`,
`minDays` `-30`, `maxDays` `90` and `fiscalYearStart` unset. The organisation's
fiscal start was still 1 April.

| # | On the form | Answer |
| --- | --- | --- |
| W1 | Open the popover | The rail in canonical order, with English labels. The fiscal ranges were already active when it drew. **One** `GET …/v9.0/organizations?$select=fiscalcalendarstart → 200` for the whole form (the two Date and Time pickers list no fiscal range). |
| W2 | **This fiscal year** | The typed boxes proposed 2026-04-01 → 2027-03-31, so the April start reached the control. The bound refused it ("That date is earlier than this range allows."), and both columns stayed empty. |
| W3 | **This fiscal quarter** | Written: `getValue()` read 1 October and 31 December. The field showed 10/1/2026 – 12/31/2026. **This quarter** showed as pressed too: April quarters line up with calendar quarters. |
| W4 | Month heading, real Enter | The view opened with focus on October 2026. January to August were disabled (none of their days is on or after 29 September). |
| W5 | ← then Page Down | **Failed on 0.4.0.** Focus was on September 2027, a month outside the 90-day bound. React reuses the twelve buttons for the new year, so the focused one turned `disabled` and Chrome blurred it to `BODY` two frames later: this session's busy-button finding, in this control's own new code. **0.4.1** makes an out-of-bounds month `aria-disabled` and refuses its pick. Re-walked on 0.4.1: focus stayed on September 2027 (`aria-disabled="true"`, focusable), and Enter there did nothing. |
| W6 | Page Up, Enter on September 2026 | The window moved to September with focus on the 29th, the focused day carried over. The 28th was disabled and the 29th enabled (today − 30). |
| W7 | Heading, Enter, Escape | The month view closed and **Fluent's real popover stayed open**, with focus on the heading. |

The record was never saved. The reload that brought 0.4.1 discarded W3's
write, and the form read *Saved* throughout.

**0.4.0 was never released.** It is the build the walkthrough found W5 in,
and a re-import at the same number left the web resource unchanged, so the
fix needed a new number. The tag goes from 0.3.4 to 0.4.1, as 0.3.2 went to
0.3.4.

### Not verified in 0.4.1

- **The designer accepting `-30`** (question 3).
- **A user without System Administrator reading the organisation row**
  (question 1). A refusal gives January, which is the documented fallback,
  not a failure.
- **Canvas** (question 5).
- **The device's midnight against the user's.** Rolling bounds and the
  presets move at the browser's midnight, not the Dataverse user's. For the
  hours the two disagree, they are a day off from the user's point of view.
  This is written into the limitations rather than converted, because the
  calendar's today has always worked this way.

## 0.5.0 — week numbers, ranges of your own, a range's length

Picked by the thirty-fifth demand survey (21 December 2026). Over 39 days on the
hub this control gained 26 downloads (41 → 67, third overall), more than twice
the next control and six times the median. Its own limitations page named two
of the three gaps:
- "No week numbers";
- "Quick ranges come from a list, and none of them is labelled by you" — "the
  current sprint" was the example it gave;
- and a paid competitor (Craftware's date range picker) limits a range's
  shortest and longest length, which this control did not.

### What must be measured first — probe 0.4.9

0.4.9 is a probe build and is never tagged. It ships no manifest change: only
`DateRangePicker/probe.ts` and two lines in `index.ts`, which park `settings()`
and `weeks()` on `window.__pcfDateRangeProbe` and log one snapshot. Both calls
return their answers. Imported to `cll365` (`--environment
https://cll365.crm.dynamics.com/`; `pac` was signed in to `vibe-cll`) on
21 December 2026.

1. **Is `context.formatting.getWeekOfYear` there on a form, and what does it
   answer?** Learn says "the ISO week number", in model-driven and canvas apps.
   `weeks()` asks it for 23 days either side of four year boundaries, beside
   ISO 8601, .NET's `GetWeekOfYear` under the user's own rule, and .NET under
   the ISO rule — the three disagree somewhere in that list.
2. **What are the test user's `calendarWeekRule` and `firstDayOfWeek`?** The
   typings declare `calendarWeekRule: number`; nothing in this repository has
   read it.
3. **Does `getWeekOfYear` read a `Date`'s local or UTC half?** Each day is asked
   at local midnight, noon and 23:30, and at UTC midnight.
4. **What does the platform's own date control show?** Whether a model-driven
   form's date picker has week numbers at all, so this one agrees with it or
   says why not.

**Answered on 21 December 2026**, on the account Information form (Adventure
Works (sample)), the page confirmed running 0.4.9 (`__pcfDateRangeProbe.version`).
The user is the System Administrator, English (1033), browser and Dataverse
user both at UTC−6 (`browserOffsetNow: 360`, `userOffsetNow: -360`).

1. **`getWeekOfYear` is there, and it is not ISO.** `typeof` is `'function'`
   (as is `page.getClientUrl`, answering `https://cll365.crm.dynamics.com`).
   Its answers, noon local, against ISO 8601 and .NET's rules:

   | Day | | Platform | ISO | .NET, user's rule (FirstDay, Sun) |
   | --- | --- | --- | --- | --- |
   | 2020-12-31 | Thu | 52 | 53 | 53 |
   | 2021-01-01 | Fri | 52 | 53 | 1 |
   | 2021-01-03 | Sun | 1 | 53 | 2 |
   | 2024-12-30 | Mon | 52 | 1 | 53 |
   | 2025-01-01 | Wed | 52 | 1 | 1 |
   | 2025-01-05 | Sun | 1 | 1 | 2 |
   | 2026-01-01 | Thu | 52 | 1 | 1 |
   | 2026-01-04 | Sun | 1 | 1 | 2 |
   | 2026-12-28 | Mon | 52 | 53 | 53 |
   | 2027-01-01 | Fri | 52 | 53 | 1 |
   | 2027-01-03 | Sun | 1 | 53 | 2 |
   | 2027-01-10 | Sun | 2 | 1 | 3 |

   Of 23 days it agreed with ISO on 8 and with the user's own rule on **none**.
   It agreed on **all 23** with .NET's `GetWeekOfYear(date,
   CalendarWeekRule.FirstFullWeek, DayOfWeek.Sunday)` (worked offline from the
   probe's own arithmetic, `dotnetWeek(…, 1, 0)`): weeks start on Sunday, and
   week 1 is the first one wholly inside the year, so 1 January 2026 — a
   Thursday — is week 52 of 2025. Learn's "the ISO week number" is wrong for
   this user. Whether its Sunday is fixed or the user's `firstDayOfWeek` cannot
   be told apart here (the user's is Sunday too) without changing the user's
   settings, which this probe did not do.
2. **The user's settings:** `calendarWeekRule` **0** (FirstDay),
   `firstDayOfWeek` **0** (Sunday) — en-US's own. Every member of
   `dateFormattingInfo` arrives twice, PascalCase and camelCase, as the
   12 September 2026 reading found.
3. **It reads the local day.** Midnight, noon and 23:30 local gave the same
   number every time; a `Date` at UTC midnight — 18:00 the day before, here —
   gave the day before's week (on each Sunday, the previous week). Local to the
   browser or to the Dataverse user cannot be told apart: here they are the
   same zone.
4. **The platform's own date control shows no week numbers.** A contact's
   Birthday field opens Fluent v9's `Calendar` (`fui-CalendarDayGrid`):
   Sunday-first headers and no week-number cell; closed with Escape, the record
   not dirty.

**What the answers decided.** The control counts weeks itself and **never calls
`getWeekOfYear`**: the platform's number follows neither ISO nor the user's own
rule, and its own date picker shows none, so there is nothing on the form for
this one to agree with. `weekNumbers` offers `hide` (the default, so an
installation is unchanged), `user` — the user's `calendarWeekRule` and
`firstDayOfWeek`, which on a German format are ISO's own — and `iso`, for an
organisation that numbers weeks by ISO 8601 whatever each user's format says.

### Built before the probe answered

Ranges of your own and the length limits rest on nothing the probe asks, so
they were written first, while the probe waited for a signed-in browser.

- **`ranges`** (`SingleLine.Text`): a JSON list, inline or in a web resource
  (`lib/config-source`, adopted; a model-driven form refuses a static value
  over 100 characters, measured by pcf-code-editor). Three shapes: a fixed
  pair; a repeating period, `every` days from `from`, `offset` periods away
  from the one holding today; a built-in token under the maker's label. A label
  is text or texts keyed by language code: the user's, else `1033`, else the
  lowest — **not "the first written"**, because a JSON object's integer-like
  keys come back in numeric order (the suite caught it). Shown before the
  built-in ones, in the order written; at most 20. A bad entry is skipped and
  counted, and the rail says so once.
- **A fiscal token under a label reads the organisation** as a fiscal token
  does. From a web resource the read waits until the list is known to hold
  one.
- **`minLength`, `maxLength`** (`Whole.None`): days counted inclusively — the
  duration line's count. Unset, zero, negative or fractional is no limit. A
  pair outside them is `TooShort` / `TooLong`, not written, and the message
  carries the number. While a selection is open the calendar marks the days
  that would break them **`aria-disabled`, never `disabled`**: the anchor
  itself can be one (a single day under a two-day minimum), and a disabled
  button under the focus drops it to the page.
- **Checked in the harness page with real clicks** (21 December 2026): with a
  7-day maximum, a first click on 23 December left 17–29 December open and the
  rest `aria-disabled`, focus on the 23rd and no `disabled` attribute; a click
  on the 31st kept the selection open; the 27th committed 23–27 December and
  cleared the marking. *This sprint* (14 days from 5 January 2026) resolved to
  21 December – 3 January and was refused under the 7-day maximum, "A range
  here can be at most 7 days long."
- **The suite:** 170 assertions, up from 136. Mutation-tested, each caught:
  the length counted exclusively (4 failures), in one direction only (2), zero
  read as a limit (1), periods truncated toward zero (1), no English fallback
  for a label (1), no cap of twenty (1).

### Week numbers, built on the answers

- **`weekNumbers`** (Enum `hide` | `user` | `iso`, default `hide`): a
  `rowheader` before each week ("Week 52"), a `columnheader` over them, no tab
  stop, nothing in a row that holds no day of the month. The grid becomes
  `28px repeat(7, 32px)`, the two-month view 520px wide; under 480px the days
  share what is left.
- **Counted by the control, never by `getWeekOfYear`** — the answers above.
  `user` is `dateFormattingInfo.firstDayOfWeek` with `calendarWeekRule` (read
  in `toCalendarLocale`, 0 where it is missing or out of range); `iso` is
  Monday and rule 2. One number to a row: the rule gives the whole week a
  year (FirstDay the year of its last day, FirstFullWeek of its first,
  FirstFourDayWeek of its fourth), where .NET would number a week that crosses
  31 December twice. ISO on a row that does not start on Monday is the
  number of the row's Thursday.
- **The arithmetic is the template's** `lib/week-numbers` (`_template`
  87347f9), written here and lifted before release; `calendar.ts` keeps the
  input and the scheme.
- **The harness had been lying about its culture.** "Monday-first, from the
  host" drew Sunday-first: `dateFormatting: undefined` in the page's options
  overwrote the rig's default. Fixed in `dev/harness.js`; the rig's culture
  gains German's `calendarWeekRule` 2.
- **Checked in the harness page** (21 December 2026): ISO on the Monday-first
  culture reads 49–53 down December 2026 and 53, 1–4 down January 2027, each
  row header named "Week N"; the column holds at 375px.
- **The suite:** 180 assertions. The platform's 23 measured answers
  reproduced under FirstFullWeek/Sunday; ISO for every day of 2020–2028
  against the textbook construction; the measured user's FirstDay/Sunday
  around 1 January 2027; ISO on a Sunday-first row; the grid's numbers under
  `hide`, `iso` and the measured user's scheme. Mutation-tested, each caught:
  FirstDay taking the week's start year, FirstFourDayWeek taking it, a
  FirstFullWeek week 1 counted from 1 January, a row labelled by its first
  day.

### 0.5.0 on the form — 21 December 2026

Imported unmanaged into cll365 over the probe (`customcontrol` 0.5.0, the
bundle web resource replaced at 20:48Z), on the account Information form's
**Period** control (Date Only `cll_startdate` / `cll_enddate`, nine quick
ranges, bounds −30/+90), English user, Sunday weeks, `calendarWeekRule` 0.

- **Nothing set, nothing changed:** the same rail and calendar as 0.4.1, no
  week column.
- **Then `weekNumbers` `user`, `ranges` inline**
  (`[{"label":"This sprint","from":"2026-01-05","every":14}]`, 57 characters)
  **and `maxLength` 14**, written into the form's three form-factor entries
  and published:
  - The week column read 49, 50, 51, 52, 1 down December 2026 (the sixth row
    empty) and 1–6 down January 2027, each a `rowheader` "Week N", exactly
    the suite's numbers for the measured user's scheme. The popover opened
    above the field, 687 × 477.
  - *This sprint* headed the rail and wrote 21 December – 3 January to both
    columns, "14 days", `aria-pressed`. *Next 14 days* was pressed beside it:
    today the two are the same range, and both say so.
  - A first click on 21 December left 8 December – 3 January open (27 days)
    and 35 days `aria-disabled` and struck through; no `disabled` attribute,
    focus on the 21st.
- **Put back:** the three properties removed and published (the form XML
  compared equal to what it was), the record reloaded unsaved — both columns
  still empty, `modifiedon` 31 October.
- **Not walked that day:** `ranges` naming a web resource, `iso`, and a canvas
  app. The first two were walked on 23 December, below.

**23 December 2026, the released 0.5.0, the same form, control and user**, with
`ranges` naming a Data (XML) web resource of 444 characters and `weekNumbers`
`iso`:

- **The list came from the web resource** (served 200, `text/xml`, the body as
  uploaded): *This sprint*, *Last sprint* (`offset` −1), *Year-end freeze*
  (`from`/`to`) and *Fortnight back* (a `preset` under a label by language)
  headed the rail in the order written. A fifth entry, with `from` `"soon"`,
  was left out and counted in the rail's message.
- *Last sprint* wrote 7 – 20 December, "14 days"; *Year-end freeze* wrote
  14 December – 4 January, "22 days". Only the button picked was pressed.
- **ISO on Sunday-first rows** read 49, 50, 51, 52, 53 down December 2026 and
  53, 1, 2, 3, 4, 5 down January 2027: each row's Thursday, 31 December in
  week 53 and 7 January in week 1.
- **The web resource deleted, the form still naming it:** "The ranges of your
  own in cll_drp_ranges_check.json could not be loaded.", and the nine
  built-in ranges and the week column still there.
- **Put back:** the form XML equal to what it was and published, the web
  resource gone, the record never saved.
- **One entry left out reads wrong in English:** "1 of the ranges of your own
  could not be read and *are* not shown". The string has no singular.
- **Not walked that day:** a canvas app. October's test app has been deleted.

**24 December 2026, the released 0.5.0 in a canvas app:** a new blank app in
Studio's preview, English user, the dates bound to two variables written by
`OnChange`, never saved.

- **A bug, in 0.4.1 and 0.5.0: a freshly placed picker offers only today.**
  Studio gives an unset `Whole.None` input the formula `0`, and
  `effectiveBounds` reads `minDays` 0 and `maxDays` 0 as today and today.
  Clearing the formula puts the `0` back; `Blank()` still locked its side of
  the calendar. A number (`-36500`, `36500`) opens it. The form was measured
  (unset is `null`, question 3 of 0.3.9) and canvas was not, though the skill's
  `bound-property.md` had the fact. `lengthLimit` reads 0 as no limit, so
  `minLength` and `maxLength` are not affected. Fixed in 0.5.1, below.
- **`ranges` as a formula with its quotes doubled** put *This sprint* at the
  head of the rail, and it wrote 21 December – 3 January, "14 days".
- **`weekNumbers` as the text `"iso"`** was accepted: 49–53 down December, 53
  and 1–5 down January, as on the form.
- **`maxLength` 14:** from 5 January everything after the 18th was struck out, a
  click on the 20th picked nothing, and the 18th wrote 5 – 18 January, both at
  midday. **`minLength` 3:** the 4th and the 6th struck out, the 3rd and the
  7th open.
- **A quick range outside a limit is drawn and not written:** *This month* read
  "A range here can be at most 14 days long." and both variables kept the
  sprint's dates.
- **Seen once, not repeated:** the first click of the session, on *Last 7 days*,
  closed the calendar with nothing drawn and no message. From an empty picker
  later the same click drew the range as above.
- **Not walked:** the published player, and an app that already held an older
  version and took the update.

## 0.5.1 — a canvas app has no unset number

- **In a canvas app, 0 in `minDays` or `maxDays` is no bound** (`daysLimit`).
  Per side, not only when both are 0: `-30` and an untouched `0` would
  otherwise close the future on a maker who set one limit. The cost is a maker
  who typed 0 to mean today; `maxDate` set to `Today()` says it, and
  `docs/migration.md` tells them.
- **Canvas is the host whose bound property names its table `''`**
  (`inCanvas`), read on 6 October 2026. Not "no table named": the hub's demo
  names none at all, and its *Fiscal ranges, last year to today* preset means
  its `maxDays` 0. On a form, or a host that says nothing, 0 is still today.
- **The rig was why nothing failed**, as in 0.3.2: `dev/host.js` handed a
  canvas app `null` for an unset number, which no canvas app does. It hands
  `0`, `''` for a text and an Enum's default now, and with that alone the
  canvas midday check from 0.3.2 stopped getting a date back.
- **One skipped range has a string of its own** (`RangesSkippedOne`), in the
  five languages.
- **In the hub's demo harness**, the production build, 24 December 2026, days
  open out of the 62 in December and January: 0 and 0 on its canvas host, 62;
  0 and 0 on its form host, 1, the 24th; the fiscal preset's -365 and 0 on the
  form host, 24, ending on the 24th. All nine presets clean in `demo-check`.
- **In a real canvas app**, a blank one in Studio's preview, never saved,
  24 December 2026, with 0.5.1 freshly placed and `minDays` and `maxDays` both
  at the 0 Studio writes: every day of December and January is open, and *Last
  7 days* fills in. `minDays` -30 with `maxDays` still 0: open from
  24 November, no end. `maxDate` `Today()` on top of that: closed after the
  24th, which is what `docs/migration.md` tells an app that used 0 for today.
- **Studio does write a manifest default** into a placed control: SLA Timer's
  `warningMinutes` came in as 60 and Kanban Board's `laneWidth` as 280, beside
  its `pageSize`, which declares none, at 0. A default on `minDays` could
  therefore have told unset from today for a new picker, and not for one
  already in an app.
- **Not verified:** the published player, and an app that held an older version
  and took the update.

## Still open
Everything here is **Not verified** in the strict sense: read-correct against
the real typings, compiled, and asserted as far as a rig without a browser can
reach.

- **Not imported into a real environment.** The per-column security and
  business-rule error paths compile and are asserted against fixtures, but are
  not observed on a form.
- **The keyboard has not been driven by a keyboard.** Roving tabindex, the arrow
  and paging keys, the RTL swap, focus entering and leaving a trapped popover —
  none of it is reachable from `npm run smoke`, which has no DOM. `dev/harness.html`
  can reach it, and the attempt failed for an environment reason rather than a
  control one: `document.hasFocus()` was false in the automated browser, so
  `.focus()` moved nothing. What *was* confirmed there is that the grid carries
  exactly one tab stop, that paging with the month arrows carries it along, and
  — from 0.2.6 — that an arrow key after paging continues in the month on
  screen and previews from it, while paging alone previews nothing. Those were
  driven by dispatching `keydown` at the grid rather than by a real key press,
  so the handler is observed and the browser's own focus is still not.
- **The focus trap and Escape are unobserved.** Both are Fluent's, and
  `dev/fluent-stub.js` has neither, so only `npm start` or a real form shows
  them.
- **The click-order swap is asserted only in the shape it rests on.** See above.
- **`dateFormattingInfo` has not been read from a real organisation.** The
  fixture supplies the shape the typings describe; whether a live tenant fills
  every field is unobserved, which is why each is validated separately.
- **Whether PCFHub's demo harness publishes `fluentDesignLanguage` or
  `dateFormattingInfo` is unknown.** Both have fallbacks — `webLightTheme` and a
  Sunday-first English culture — so the demo renders either way, but the hub's
  screenshot may not match a themed form.
- **The `Behavior` conclusion** was drawn from the platform's own typings and from
  timezone tests of the boundary functions, not from a live environment — and a
  live form found the half it got wrong, which is written up under *Timezones*
  above. What is still unverified is the other direction: no column of each
  behaviour has been observed, so how each one round-trips `atMidday` is still
  read from the typings rather than seen.
