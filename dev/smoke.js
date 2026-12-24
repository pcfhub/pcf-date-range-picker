/*
 * Drives the real built bundle outside a browser.
 *
 *     npm run build && npm run smoke
 *
 * A **virtual** control returns the element it wants rendered rather than
 * writing into a container, so most of these assertions read the props it
 * passed down. That is the better test of the two: the props are the control's
 * decisions, where the DOM is one rendering of them.
 *
 * The calendar is the exception, and it is why `renderDeep` exists. A month
 * grid is the control's own work rather than a value it hands on, so there are
 * no props to read — and `updateView` only *builds* an element, so a
 * props-only suite cannot even see a crash inside the component. Those
 * assertions render to a static string with `react-dom/server` and read the
 * markup.
 *
 * Why it exists alongside `npm start`: this control has two bound columns, and
 * the states worth checking are the ones only two produce — one column secured
 * and the other not, one column's business rule failing, a range the control
 * shows but refuses to save. None of those can be reached from a property
 * panel.
 *
 * **Dates here are built from local components, never parsed from
 * `'2026-03-07'`.** That form parses as UTC midnight, so a fixture written the
 * obvious way carries the exact bug this control exists to avoid, and the suite
 * would agree with a broken control west of UTC. See `range.ts`.
 *
 * **What passing here does NOT mean.** Every value below is supplied by this
 * file. It cannot tell you that a real form hands down what these fixtures hand
 * down, that the calendar renders, or that a save persists anything. Keep those
 * in SPEC.md under "Not verified".
 */

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');
const dom = require('./dom.js');
const host = require('./host.js');
const clock = require('./clock.js');

const BUNDLE = path.join(root, 'out', 'controls', 'DateRangePicker', 'bundle.js');

if (!fs.existsSync(BUNDLE)) {
    console.error('\n  No bundle at out/controls/DateRangePicker. Run npm run build first.\n');
    process.exit(1);
}

/* ----------------------------------------------------------- the platform */

dom.install(global);

const time = clock.install(Date.UTC(2026, 0, 1, 12, 0, 0), global);

const registration = host.captureRegistration(global);

const source = fs.readFileSync(BUNDLE, 'utf8');

/*
 * The platform libraries, under the names the bundle actually asks for — read
 * out of the bundle rather than written down here. `pcf-scripts` maps a
 * declared version onto the platform build it supports, so the global carries a
 * version that is not the one the manifest declares, and hardcoding it is a
 * trap that springs on the next bump.
 */
const reactGlobals = [...new Set(source.match(/\bReactv[\w]*\b/g) || [])];
const fluentGlobals = [...new Set(source.match(/\bFluentUIReact[\w]*\b/g) || [])];

if (reactGlobals.length > 0) {
    const React = require(path.join(root, 'node_modules', 'react'));

    reactGlobals.forEach((name) => {
        global[name] = React;
    });
}

const fluent = new Proxy({}, { get: (_t, name) => (typeof name === 'string' ? name : undefined) });

fluentGlobals.forEach((name) => {
    global[name] = fluent;
});

vm.runInThisContext(source, { filename: 'bundle.js' });

/* ---------------------------------------------------------------- harness */

const results = [];

function check(label, ok, detail) {
    results.push({ ok, label, detail });
}

const marked = (key) => `resx:${key}`;
const day = host.localDate;

const live = [];

function disposeAll() {
    while (live.length > 0) {
        live.pop().destroy();
    }
}

function mount(options) {
    const context = host.createContext({ getString: marked, ...options });
    const instance = new registration.ctor();

    let notifications = 0;

    instance.init(context, () => {
        notifications += 1;
    });

    let element = instance.updateView(context);

    const handle = {
        instance,
        get element() {
            return element;
        },
        props: () => (element && element.props) || {},
        outputs: () => instance.getOutputs(),
        notifications: () => notifications,
        /** Re-render in a new state, as the platform does on every change. */
        update: (next) => {
            element = instance.updateView(host.createContext({ getString: marked, ...options, ...next }));

            return element;
        },
        destroy: () => {
            instance.destroy();

            const at = live.indexOf(handle);

            if (at !== -1) {
                live.splice(at, 1);
            }
        },
    };

    live.push(handle);

    return handle;
}

/**
 * Render what the control returned, executing the component bodies.
 *
 * **`updateView` only *builds* an element.** Nothing inside
 * `DateRangePickerControl` runs until something renders it, so a props-only
 * assertion cannot see a crash in the month grid — and since v0.2.0 the month
 * grid is where most of the new code lives. `react-dom/server` needs no DOM and
 * no browser.
 *
 * Two things to know about what comes back. Fluent is stubbed, so its
 * components render as their own names and the markup around them is
 * meaningless — only this control's own elements are worth asserting on. And
 * the stubbed `PopoverSurface` renders its children unconditionally where the
 * real one renders nothing until the popover opens, which is what puts the
 * calendar in this string at all. That is a property of the stub, not a claim
 * that a closed popover renders a calendar.
 */
function renderDeep(element) {
    const server = require(path.join(root, 'node_modules', 'react-dom', 'server'));

    // React's development warnings about unknown element types would bury the
    // report; the assertions are about markup, not about tag names.
    const warn = console.error;

    console.error = () => {};

    try {
        return server.renderToStaticMarkup(element);
    } finally {
        console.error = warn;
    }
}

/** How many times a pattern appears in a markup string. */
function count(markup, pattern) {
    return (markup.match(pattern) || []).length;
}

check('bundle registered a control', typeof registration.ctor === 'function');

if (typeof registration.ctor !== 'function') {
    report();
}

/* ------------------------------------------------------- what it hands down */

const plain = mount({});

check('returns an element rather than writing into a container', plain.element !== undefined && plain.element !== null);

check(
    'hands down both columns the platform supplied',
    plain.props().startDate.getTime() === day(2026, 3, 2).getTime()
        && plain.props().endDate.getTime() === day(2026, 3, 6).getTime(),
);

check("passes down the form's own label", plain.props().label === 'Booking period', plain.props().label);

/*
 * Formatting goes through `context.formatting`, not through `Intl`. It follows
 * the user's Dataverse settings rather than the browser's, so the control
 * agrees with the rest of the form instead of merely looking plausible — and
 * the `fmt:` marker is the only way to tell the two apart from here.
 */
check(
    "dates are formatted by the platform, not by the control",
    plain.props().formatDate(day(2026, 3, 2)) === 'fmt:2026-03-02',
    plain.props().formatDate(day(2026, 3, 2)),
);

/* ---------------------------------------------------- two columns, not one */

/*
 * **Each column carries its own security.** A user can be denied one and
 * allowed the other, so these cannot collapse into a single flag — and a
 * control that used one would either mask a column the user may read or, worse,
 * show one they may not.
 */
const halfDenied = mount({ startSecurity: 'no-access', start: null });

check(
    'a column the user cannot read is marked unreadable',
    halfDenied.props().startReadable === false,
    String(halfDenied.props().startReadable),
);

check(
    'and the other column is untouched by it',
    halfDenied.props().endReadable === true,
    String(halfDenied.props().endReadable),
);

/*
 * Two independent reasons to be read-only, and per column: the form's
 * `isControlDisabled` and each column's `security.editable`.
 */
const halfLocked = mount({ endSecurity: 'read-only' });

check(
    'a read-only column locks only itself on an editable form',
    halfLocked.props().startEditable === true && halfLocked.props().endEditable === false,
    `start: ${halfLocked.props().startEditable}, end: ${halfLocked.props().endEditable}`,
);

check(
    'and a read-only form locks both',
    mount({ disabled: true }).props().startEditable === false
        && mount({ disabled: true }).props().endEditable === false,
);

/*
 * The platform's validation is per column too, and it is kept apart from the
 * control's own range check — they are different failures, and one overwriting
 * the other loses whichever the user needed to read.
 */
const ruled = mount({ endError: true });

check(
    "a business rule on one column reaches that column's error",
    ruled.props().endError === host.DEFAULTS.errorMessage && ruled.props().startError === null,
    `start: ${JSON.stringify(ruled.props().startError)}, end: ${JSON.stringify(ruled.props().endError)}`,
);

check('and there is none to show when the platform reported none', plain.props().startError === null && plain.props().endError === null);

/* --------------------------------------------------- the edit that survives */

/*
 * **The re-render that discards an edit.**
 *
 * The platform hands down a fresh `Date` object on every pass, so `!==` on the
 * objects is always true and an unguarded control re-adopts the platform's
 * value over the edit that caused the callback. On a canvas app whose property
 * is bound to a constant that is *every* edit, and the control reads as frozen.
 *
 * So: change the range, then let the platform re-render with the values it
 * still holds, and the edit must survive.
 */
const edited = mount({});

edited.props().onChange(day(2026, 4, 1), day(2026, 4, 10));

check('an edit notifies the platform exactly once', edited.notifications() === 1, String(edited.notifications()));

edited.update({});

check(
    'and survives a re-render carrying the platform’s older values',
    // By day, not by instant. What the control kept is anchored at midday now,
    // and this asks whether the *edit* survived — the clock it is carried on is
    // `atMidday`'s business, asserted where that decision is made.
    edited.props().startDate.toDateString() === day(2026, 4, 1).toDateString()
        && edited.props().endDate.toDateString() === day(2026, 4, 10).toDateString(),
    `${edited.props().startDate.toDateString()} → ${edited.props().endDate.toDateString()}`,
);

/*
 * The other half of the same guard: a genuinely new value from the platform
 * must still be adopted, or the control ignores the record changing underneath
 * it.
 */
const refreshed = mount({});

refreshed.update({ start: day(2026, 5, 5), end: day(2026, 5, 9) });

check(
    'a new value from the platform is adopted',
    refreshed.props().startDate.getTime() === day(2026, 5, 5).getTime(),
    refreshed.props().startDate.toDateString(),
);

/*
 * An unchanged value must not count as a change either — the comparison is by
 * instant, not by object identity.
 */
const unchanged = mount({});

unchanged.props().onChange(day(2026, 3, 2), day(2026, 3, 6));

check(
    'handing back the values it already had does not notify',
    unchanged.notifications() === 0,
    String(unchanged.notifications()),
);

/* ------------------------------------- what the platform's formatters are given */

/*
 * **The platform's formatters do not render in the browser's timezone.**
 *
 * They render in the *Dataverse user's*, which is a separate setting and
 * routinely differs from the machine's. So a day handed to them as local
 * midnight comes back as the day before for anyone whose Dataverse timezone is
 * west of their browser's — and that is display only, with the stored value
 * perfectly correct, which is what makes it so confusing to look at.
 *
 * Reported from a real form after the columns had already been corrected to
 * Date Only: `getAttribute().getValue()` returned 2026-09-06T06:00:00.000Z and
 * 2026-10-31T06:00:00.000Z — the right days, local midnight — and the field
 * rendered "9/5/2026 – 10/30/2026".
 *
 * This fixture has one timezone and cannot reproduce the disagreement. What it
 * can hold is the half the control owns: everything handed to a platform
 * formatter is anchored at midday, where twelve hours of difference cannot push
 * it across a day boundary.
 *
 * `formatMonth` is the one worth naming. It is handed the *first* of the month,
 * so at midnight a westward user read the previous month's name over the grid.
 */
const formatCalls = [];

renderDeep(mount({ formatCalls }).element);

check(
    'every date handed to a platform formatter is anchored at midday',
    formatCalls.length > 0 && formatCalls.every((call) => call.value.getHours() === 12),
    (() => {
        const wrong = formatCalls.filter((call) => call.value.getHours() !== 12);

        return `${formatCalls.length} calls, ${wrong.length} not at midday`;
    })(),
);

check(
    'including the month headings, which are handed the first of the month',
    formatCalls.some((call) => call.fn === 'formatDateYearMonth')
        && formatCalls
            .filter((call) => call.fn === 'formatDateYearMonth')
            .every((call) => call.value.getHours() === 12 && call.value.getDate() === 1),
);

check(
    'and the day labels, one per cell',
    formatCalls.some((call) => call.fn === 'formatDateLong')
        && formatCalls
            .filter((call) => call.fn === 'formatDateLong')
            .every((call) => call.value.getHours() === 12),
);

/* --------------------------------------- the day that is not always an instant */

/*
 * **`context.parameters.x.raw` and `getAttribute().getValue()` do not agree.**
 *
 * Measured on a real form, one column, one moment, the same stored day:
 *
 *     attribute API   2026-09-18T06:00:00.000Z   local midnight
 *     PCF raw         2026-09-18T00:00:00.000Z   UTC midnight
 *
 * The second is what a `DateOnly`-behaviour column hands a control, and read
 * with local components in a UTC-6 browser it is **17 September**. Nothing
 * documents the difference, and the control had read local components since its
 * first release — correct for UserLocal, where the value really is an instant,
 * and a day early for the behaviour whose whole point is that it is not.
 *
 * What finally separated this from the formatting bug before it: every part of
 * the control agreed on the wrong day. A mis-formatted value would have
 * disagreed with the typed inputs, which read local components directly. These
 * did not disagree, so the value itself was wrong before any of them saw it.
 */
const dateOnly = mount({
    behavior: 2,
    start: day(2026, 9, 18),
    end: day(2026, 9, 21),
});

check(
    'a DateOnly column hands over UTC midnight, and the day is read out of it',
    dateOnly.props().startDate.getDate() === 18 && dateOnly.props().endDate.getDate() === 21,
    `${dateOnly.props().startDate.toDateString()} → ${dateOnly.props().endDate.toDateString()}`,
);

check(
    'and the calendar paints that day rather than the one before it',
    renderDeep(dateOnly.element).includes('data-day="2026-09-18" data-position="start"'),
);

/*
 * The same value on a UserLocal column is a genuine instant, where the local
 * components *are* the day. Reading it the DateOnly way would break it by
 * exactly as much, in the other direction — which is why this branches on
 * Behavior rather than picking one rule and hoping.
 */
const userLocal = mount({
    behavior: 1,
    start: day(2026, 9, 18),
    end: day(2026, 9, 21),
});

check(
    'while a UserLocal column keeps its local reading',
    userLocal.props().startDate.getDate() === 18 && userLocal.props().endDate.getDate() === 21,
    `${userLocal.props().startDate.toDateString()} → ${userLocal.props().endDate.toDateString()}`,
);

/*
 * A host that hands over no `attributes` — the hub's demo, `npm start` — has
 * no Behavior. Absent falls to the instant reading, which is the one that
 * cannot be wrong about a value it was never told anything about. (A canvas
 * app is not this host: it states a Behavior about nothing. See the end.)
 */
check(
    'and a host with no column metadata at all still reads the day',
    mount({ behavior: undefined, start: day(2026, 9, 18), end: day(2026, 9, 21) })
        .props().startDate.getDate() === 18,
);

/*
 * The round trip is the thing that has to close. What goes back out is shaped
 * for the column it came from — UTC midday for a behaviour that stores the day
 * itself, local midday for an instant — and either way it has to come back as
 * the same day it went out as.
 */
const roundTrip = (behavior) => {
    const control = mount({ behavior, start: null, end: null });

    control.props().onChange(day(2026, 9, 18), day(2026, 9, 21));

    const out = control.outputs().startDate;

    // Read it back exactly as host.js would have handed it over.
    return behavior === 2 || behavior === 3 ? out.getUTCDate() : out.getDate();
};

check(
    'a day written and read back through a DateOnly column is the same day',
    roundTrip(2) === 18,
    `came back as the ${roundTrip(2)}`,
);

check(
    'and through a UserLocal column too',
    roundTrip(1) === 18,
    `came back as the ${roundTrip(1)}`,
);

/*
 * Both anchored at midday in their own frame of reference, never midnight, so
 * that whichever end converts cannot land on a boundary.
 */
check(
    'both are anchored at midday rather than midnight',
    (() => {
        const dateOnlyOut = mount({ behavior: 2, start: null, end: null });
        const userLocalOut = mount({ behavior: 1, start: null, end: null });

        dateOnlyOut.props().onChange(day(2026, 9, 18), day(2026, 9, 21));
        userLocalOut.props().onChange(day(2026, 9, 18), day(2026, 9, 21));

        return (
            dateOnlyOut.outputs().startDate.getUTCHours() === 12
            && userLocalOut.outputs().startDate.getHours() === 12
        );
    })(),
);

/* ------------------------------------------------- the day that is an instant */

/*
 * **What leaves this control is anchored at midday.**
 *
 * `DateTimeFieldBehavior` 1 (UserLocal) stores a date as UTC, and a column can
 * be *formatted* Date Only while *behaving* that way — a misconfiguration with
 * no visible symptom until a timezone disagrees. Anchored at midnight, the
 * value breaks at the first hour of difference between the browser and the
 * Dataverse user: a day picked at 00:00 in a UTC-6 browser is 06:00Z, still the
 * previous day for every viewer west of it.
 *
 * Reported from a real form — 6 Sep – 31 Oct came back as 5 Sep – 30 Oct, both
 * ends one day early. Midday buys about twelve hours of tolerance in either
 * direction instead of none, and matches what pcfhub.json's demo presets have
 * always written.
 */
const anchored = mount({ start: null, end: null });

anchored.props().onChange(day(2026, 9, 6), day(2026, 10, 31));

check(
    'what it hands the platform sits at midday, not at midnight',
    anchored.outputs().startDate.getHours() === 12
        && anchored.outputs().endDate.getHours() === 12,
    `${anchored.outputs().startDate.getHours()}:00 and ${anchored.outputs().endDate.getHours()}:00`,
);

check(
    'and still names the day that was picked',
    anchored.outputs().startDate.getDate() === 6
        && anchored.outputs().startDate.getMonth() === 8
        && anchored.outputs().endDate.getDate() === 31
        && anchored.outputs().endDate.getMonth() === 9,
);

/*
 * The tolerance that buys, stated as the thing that failed: read the emitted
 * instant back in a spread of timezones and count how many still name the day
 * the user picked. Midnight from a UTC-6 browser fails every viewer west of
 * UTC-6; midday fails none of these.
 */
check(
    'so the day survives being read in another timezone',
    (() => {
        const at = (date, offset) => {
            const moved = new Date(date.getTime() + offset * 3600000);

            return `${moved.getUTCFullYear()}-${moved.getUTCMonth() + 1}-${moved.getUTCDate()}`;
        };

        // The browser this runs in is the reference; these are viewers within
        // half a day of it, which is every real pairing short of the extremes.
        return [-11, -8, -6, 0, 5].every(
            (offset) => at(anchored.outputs().startDate, offset) === '2026-9-6',
        );
    })(),
);

/*
 * The other half of the same change: what comes back may sit at any time on the
 * right day — the column's own midnight, or the midday this wrote — so "did it
 * change" is asked by day. Comparing instants would answer yes to a difference
 * the control does not care about, and dirty the form on a pick that changed
 * nothing.
 */
const repicked = mount({ start: null, end: null });

repicked.props().onChange(day(2026, 9, 6), day(2026, 10, 31));
repicked.props().onChange(day(2026, 9, 6), day(2026, 10, 31));

check(
    'picking the same two days again does not notify a second time',
    repicked.notifications() === 1,
    `${repicked.notifications()} notifications`,
);

/* ------------------------------------------- the time on the user's wall */

/*
 * **The platform never reads the instant a control hands it.** Measured on
 * 12 September 2026 against a User Local and a Time Zone Independent column
 * on one record, from a UTC-6 browser whose Dataverse user was in UTC-5:
 *
 *     handed over     2026-09-18T14:30:45Z   local components 08:30:45
 *     User Local      stored 13:30:45Z       08:30:45 in the *user's* zone
 *     TZI             stored 08:30:45Z       08:30:45, verbatim
 *
 * So the local components are the wall clock, on both — and on read, User
 * Local hands back the instant while TZI hands back the wall clock in the
 * UTC components. `host.store` is that contract, and every fixture below
 * goes through it: the suite seeds a wall clock, the host stores it the way
 * the server did, and the control has to show the wall clock again.
 *
 * `userOffset: -300` throughout, which is not this machine's zone in any
 * hemisphere the suite is likely to run in — a user in the browser's own zone
 * would hide every conversion bug there is.
 */
const at = host.localDateTime;
const USER = -300;

const timed = (extra) =>
    mount({
        format: 'datetime',
        behavior: 1,
        userOffset: USER,
        start: at(2026, 9, 18, 8, 30, 45),
        end: at(2026, 9, 19, 3, 15, 0),
        ...extra,
    });

const wall = (date) =>
    `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${date.getMinutes()}:${date.getSeconds()}`;

check(
    'a Date and Time column is recognised by its Format, not its type',
    timed().props().startHasTime === true && timed().props().endHasTime === true
        && mount({}).props().startHasTime === false,
);

check(
    'and each column is judged on its own',
    (() => {
        const mixed = mount({ startFormat: 'date', endFormat: 'datetime' });

        return mixed.props().startHasTime === false && mixed.props().endHasTime === true
            && mixed.props().rules.byInstant === false && timed().props().rules.byInstant === true;
    })(),
);

check(
    'on a host with no attributes there is no column, so the time input decides',
    mount({ behavior: undefined, time: 'show' }).props().startHasTime === true
        && mount({ behavior: undefined, time: 'auto' }).props().startHasTime === false,
);

check(
    'and hide keeps a Date and Time column to whole days',
    timed({ time: 'hide' }).props().startHasTime === false,
);

/*
 * User Local: the stored instant is 13:30:45Z, and the wall clock is that
 * instant in the user's UTC-5 — not in the browser's zone, which on the form
 * this was measured on was an hour away. A control reading local components
 * shows 07:30 in a UTC-6 browser and 13:30 in CI; a control calling
 * `getTimeZoneOffsetMinutes()` with no argument gets the standard offset and
 * shows 07:30 everywhere.
 */
check(
    "a User Local time is read on the user's clock, not the browser's",
    wall(timed().props().startDate) === '2026-9-18 8:30:45',
    wall(timed().props().startDate),
);

check(
    'and a Time Zone Independent time is read out of the UTC components',
    wall(timed({ behavior: 3 }).props().startDate) === '2026-9-18 8:30:45',
    wall(timed({ behavior: 3 }).props().startDate),
);

check(
    'seconds survive the read',
    timed().props().startDate.getSeconds() === 45 && timed({ behavior: 3 }).props().startDate.getSeconds() === 45,
);

/*
 * The write. What leaves the control is the wall clock as local components,
 * verbatim — no midday, no offset — because the platform will read it by
 * components and do its own conversion. Put through the host's measured
 * write, it has to land on exactly what the real server held.
 */
const written = timed({ start: null, end: null });

written.props().onChange(at(2026, 9, 18, 8, 30, 45), at(2026, 9, 19, 3, 15, 0));

check(
    'a time is handed over as its wall clock, not anchored at midday',
    wall(written.outputs().startDate) === '2026-9-18 8:30:45',
    wall(written.outputs().startDate),
);

check(
    'and stored by a User Local column as the instant the real server held',
    host.store(written.outputs().startDate, 1, 'datetime', () => USER).toISOString() === '2026-09-18T13:30:45.000Z',
    host.store(written.outputs().startDate, 1, 'datetime', () => USER).toISOString(),
);

check(
    'and by a Time Zone Independent column as the wall clock the real server held',
    host.store(written.outputs().startDate, 3, 'datetime', () => USER).toISOString() === '2026-09-18T08:30:45.000Z',
    host.store(written.outputs().startDate, 3, 'datetime', () => USER).toISOString(),
);

check(
    'while a whole-day column keeps its midday write',
    (() => {
        const dayOnly = mount({ start: null, end: null });

        dayOnly.props().onChange(day(2026, 9, 18), day(2026, 9, 21));

        return dayOnly.outputs().startDate.getHours() === 12;
    })(),
);

/*
 * The change guard, to the second. A reload hands back 08:30:45 and the
 * control must not call that an edit; a pick a minute away is one.
 */
const guarded = timed();

guarded.props().onChange(at(2026, 9, 18, 8, 30, 45), at(2026, 9, 19, 3, 15, 0));

check('handing back the same moment does not notify', guarded.notifications() === 0, String(guarded.notifications()));

guarded.props().onChange(at(2026, 9, 18, 8, 31, 45), at(2026, 9, 19, 3, 15, 0));

check('and a minute later does', guarded.notifications() === 1, String(guarded.notifications()));

/*
 * Same day, both timed: the order of the moments is a rule. One side a whole
 * day: it is not, because there is no moment to compare against.
 */
const backwardsTimed = timed({ start: null, end: null });

backwardsTimed.props().onChange(at(2026, 9, 18, 10, 0, 0), at(2026, 9, 18, 9, 0, 0));

check('an end earlier the same day is refused when both carry a time', backwardsTimed.notifications() === 0);

const mixedSameDay = mount({ startFormat: 'date', endFormat: 'datetime', behavior: 1, userOffset: USER, start: null, end: null });

mixedSameDay.props().onChange(day(2026, 9, 18), at(2026, 9, 18, 9, 0, 0));

check('but not when one side is a whole day', mixedSameDay.notifications() === 1, String(mixedSameDay.notifications()));

/*
 * What the user sees. The time is formatted by the control from the
 * organisation's pattern — measured `h:mm tt` on a real tenant — because the
 * platform's own time formatters were measured to disagree on whose clock to
 * use and to print the date in front of the time.
 */
const timedMarkup = renderDeep(timed().element);

check(
    'the field shows the date and the time, in the organisation\'s pattern',
    timedMarkup.includes('fmt:2026-09-18 08:30 – fmt:2026-09-19 03:15'),
    (timedMarkup.match(/fmt:[^<]*/) || [''])[0],
);

check(
    'and follows a twelve-hour pattern with its designators',
    (() => {
        const twelve = renderDeep(
            timed({ dateFormatting: { ...host.DATE_FORMATTING, shortTimePattern: 'h:mm tt', amDesignator: 'a.m.', pmDesignator: 'p.m.' } }).element,
        );

        return twelve.includes('fmt:2026-09-18 8:30 a.m. – fmt:2026-09-19 3:15 a.m.');
    })(),
);

check(
    'a time box appears beside each timed date box, and only those',
    count(timedMarkup, /type="time"/g) === 2
        && count(renderDeep(mount({ startFormat: 'date', endFormat: 'datetime' }).element), /type="time"/g) === 1
        && count(renderDeep(mount({}).element), /type="time"/g) === 0,
    `${count(timedMarkup, /type="time"/g)} on a timed pair`,
);

check(
    'and shows minutes, keeping the seconds the column holds',
    /type="time" class="[^"]*" value="08:30"/.test(timedMarkup),
);

check(
    'a time box with no date to sit on is disabled',
    /type="time" class="[^"]*" value="" disabled=""/.test(renderDeep(timed({ start: null }).element)),
);

check(
    'the duration is elapsed time, to the minute',
    (() => {
        // Real strings for this one: the marked getString would hide the
        // arithmetic behind a key name.
        const plain = renderDeep(timed({ getString: (key) => host.STRINGS[key] ?? key }).element);

        return plain.includes('18 h 44 min, fmt:2026-09-18 08:30 to fmt:2026-09-19 03:15');
    })(),
);

check(
    'and a multi-day one counts its days first',
    (() => {
        const plain = renderDeep(
            timed({ getString: (key) => host.STRINGS[key] ?? key, end: at(2026, 9, 20, 9, 30, 45) }).element,
        );

        return plain.includes('2 days 1 h, fmt:2026-09-18 08:30 to fmt:2026-09-20 09:30');
    })(),
);

/* ------------------------------------------------------------ the rules */

/*
 * **A range that breaks a rule is shown but never handed over**, so the columns
 * cannot come to hold a backwards pair. The component keeps rendering what the
 * user typed and says why it is not saved — refusing to notify is what keeps
 * those two facts from disagreeing.
 */
const backwards = mount({});

backwards.props().onChange(day(2026, 3, 10), day(2026, 3, 1));

check(
    'a backwards range is not handed to the platform',
    backwards.notifications() === 0,
    String(backwards.notifications()),
);

const sameDay = mount({ sameDay: 'block' });

sameDay.props().onChange(day(2026, 3, 4), day(2026, 3, 4));

check('nor is a same-day range when the maker disallowed it', sameDay.notifications() === 0);

const sameDayOk = mount({ sameDay: 'allow' });

sameDayOk.props().onChange(day(2026, 3, 4), day(2026, 3, 4));

check('and it is when they allow it', sameDayOk.notifications() === 1, String(sameDayOk.notifications()));

const tooEarly = mount({ min: day(2026, 3, 1) });

tooEarly.props().onChange(day(2026, 2, 20), day(2026, 3, 5));

check('a start before minDate is refused', tooEarly.notifications() === 0);

const tooLate = mount({ max: day(2026, 3, 31) });

tooLate.props().onChange(day(2026, 3, 5), day(2026, 4, 10));

check('an end after maxDate is refused', tooLate.notifications() === 0);

check(
    'and the boundaries reach the component so it can say why',
    mount({ min: day(2026, 3, 1), max: day(2026, 3, 31) }).props().rules.min.getTime() === day(2026, 3, 1).getTime(),
);

/* ------------------------------------------------------------ clearing */

/*
 * **`null` is not `undefined`, and this control gets it right on purpose.**
 *
 * The generated `IOutputs` types both columns as `Date | undefined`, so
 * `?? undefined` type-checks cleanly and quietly turns every clear into a
 * no-op: the platform reads an absent output as "no change" and the column
 * never empties. Canvas honours that strictly; a model-driven form is more
 * forgiving, which is how the bug reaches production having been "tested".
 * `pcf-star-rating` shipped it, and `pcf-choices-picker` was found to have it
 * by a suite exactly like this one.
 */
const cleared = mount({});

cleared.props().onChange(null, null);

check(
    'clearing both columns produces outputs the platform can act on, not "no change"',
    cleared.outputs().startDate === null && cleared.outputs().endDate === null,
    `getOutputs() returned ${JSON.stringify(cleared.outputs())}`,
);

check(
    'and getOutputs always carries both columns, never just the one that moved',
    Object.prototype.hasOwnProperty.call(plain.outputs(), 'startDate')
        && Object.prototype.hasOwnProperty.call(plain.outputs(), 'endDate'),
    Object.keys(plain.outputs()).join(', '),
);

/* ------------------------------------------------------------- the rest */

check('hidden is passed down rather than ignored', mount({ visible: false }).props().visible === false);

check('right-to-left comes from the user, not from a guess', mount({ rtl: true }).props().isRTL === true);

check('the duration can be switched off', mount({ duration: 'hide' }).props().showDuration === false);

/* ------------------------------------------------------ the calendar grid */

/*
 * From here the assertions read *markup* rather than props, because the grid is
 * the control's own work and props say nothing about it. What they can reach is
 * the shape and the per-day decisions; what they cannot reach is a click, an
 * arrow key, an effect or focus — `renderToStaticMarkup` has no DOM and no
 * reconciler. Those belong in SPEC.md under "Not verified", and saying so is
 * part of reporting a green run.
 */
const markup = renderDeep(plain.element);

check(
    'two months are rendered, not one',
    count(markup, /role="grid"/g) === 2,
    `${count(markup, /role="grid"/g)} grids`,
);

/*
 * **Six rows per month, always.** A grid that grows a row for a long month
 * starting late in the week makes the popover jump by a row's height as the
 * user pages, and the button under the pointer moves out from under it. Seven
 * column headers plus six weeks of cells, twice.
 */
check(
    'each month is six rows deep regardless of how the month falls',
    count(markup, /role="row"/g) === 14 && count(markup, /role="gridcell"/g) === 84,
    `${count(markup, /role="row"/g)} rows, ${count(markup, /role="gridcell"/g)} cells`,
);

/*
 * February 2026 has 28 days and starts on a Sunday, so under a Sunday-first
 * culture it fills exactly four weeks — the month most likely to render short
 * where every other month renders six rows.
 */
check(
    'including February, which fits in four weeks and must still be six',
    count(
        renderDeep(
            mount({ start: day(2026, 2, 1), end: day(2026, 2, 28), dateFormatting: null }).element,
        ),
        /role="row"/g,
    ) === 14,
);

check(
    'the range is painted across the days between its ends',
    markup.includes('data-day="2026-03-02" data-position="start"')
        && markup.includes('data-day="2026-03-04" data-position="between"')
        && markup.includes('data-day="2026-03-06" data-position="end"'),
);

check(
    'and a day outside it is painted as nothing',
    markup.includes('data-day="2026-03-07" data-position="none"'),
);

/*
 * A one-day range is `single`, not `start` and `end` fighting over the same
 * corner radii.
 */
check(
    'a single-day range is one shape rather than two',
    renderDeep(mount({ start: day(2026, 3, 4), end: day(2026, 3, 4) }).element).includes(
        'data-day="2026-03-04" data-position="single"',
    ),
);

/*
 * A pair the platform hands down backwards still paints, because the grid
 * normalises the ends. That normalisation is what the click-order swap rests
 * on; the swap itself needs a click and is not reachable from here.
 */
const reversed = renderDeep(mount({ start: day(2026, 3, 10), end: day(2026, 3, 1) }).element);

check(
    'a backwards pair is still painted between its ends rather than dropped',
    reversed.includes('data-day="2026-03-05" data-position="between"'),
);

/*
 * Bounds reach the day buttons, so a day outside them cannot be clicked at all
 * rather than being clicked and then silently refused.
 */
const bounded = renderDeep(
    mount({ min: day(2026, 3, 5), max: day(2026, 3, 20), start: null, end: null }).element,
);

check(
    'days outside the bounds are disabled rather than merely refused',
    /data-day="2026-03-04"[^>]*disabled/.test(bounded)
        && /data-day="2026-03-21"[^>]*disabled/.test(bounded)
        && !/data-day="2026-03-10"[^>]*disabled/.test(bounded),
);

/*
 * Day names come from the platform's `formatDateLong`, for the same reason the
 * trigger's dates come from `formatDateShort`: a cell showing "14" has to
 * announce the whole date, and the organisation's culture is the platform's
 * answer to give rather than the browser's.
 */
check(
    'a day cell announces the whole date, formatted by the platform',
    markup.includes('aria-label="long:2026-03-02"'),
);

check('and the month heading comes from the platform too', markup.includes('ym:2026-03'));

/*
 * A phone gets one month. Two stacked months push the footer off the bottom
 * of the screen, which a real form showed at a viewport just under 500px —
 * so below 36rem the component renders the left month alone and the arrow
 * keys page a one-month window. Desktop is unchanged: two headings.
 */
check(
    'two months on a desktop viewport',
    count(markup, /DateRangePicker-month-heading/g) === 2,
    `${count(markup, /DateRangePicker-month-heading/g)} headings`,
);

check(
    'and one on a phone',
    (() => {
        global.__viewport.narrow = true;

        try {
            return count(renderDeep(mount({}).element), /DateRangePicker-month-heading/g) === 1;
        } finally {
            global.__viewport.narrow = false;
        }
    })(),
);

/*
 * The glyph in the field is a hover target of its own, the way the platform's
 * lookup and date fields treat theirs: it carries the browser's tooltip (an SVG
 * title), while the button keeps the accessible name — the svg stays
 * aria-hidden so the name is not read twice. The brand hover colour is CSS and
 * is checked in the harness, not here.
 */
check(
    'the field glyph carries a tooltip and stays out of the accessible name',
    /<svg class="DateRangePicker-icon"[^>]*aria-hidden="true"[^>]*><title>resx:DateRangePicker_Placeholder<\/title>/.test(markup),
);

/*
 * **The grid is one tab stop, and a date is drawn twice.**
 *
 * The trailing days of the left month are the leading days of the right one,
 * so fourteen dates have two buttons in this popover. A roving tabindex keyed
 * on the date alone put `0` on both — two tab stops for a grid meant to be
 * one, and a ref map in which focusing a date reached whichever month rendered
 * last. Found by reading the DOM in `npm start`; catchable here, which is why
 * it is now.
 */
check(
    'exactly one day carries the tab stop, across both months',
    count(markup, /tabindex="0"/g) === 1,
    `${count(markup, /tabindex="0"/g)} tabbable days`,
);

/*
 * **No date is drawn twice**, which is what makes the assertion above hold
 * rather than merely happen to.
 *
 * Both grids are built as six full rows, so the left month's trailing days are
 * the right month's leading days — fourteen dates with a cell in each. They
 * used to carry a button apiece, and this assertion used to check that the
 * overlap *existed*, because at the time the roving tabindex had to work around
 * it. Pointing it the other way is what the fix is.
 */
check(
    'no date has two buttons, across both months',
    (() => {
        const days = markup.match(/data-day="(\d{4}-\d{2}-\d{2})"/g) || [];
        const twice = days.filter((day, at) => days.indexOf(day) !== at);

        return twice.length === 0;
    })(),
    (() => {
        const days = markup.match(/data-day="(\d{4}-\d{2}-\d{2})"/g) || [];

        return `${days.filter((day, at) => days.indexOf(day) !== at).length} drawn twice`;
    })(),
);

/*
 * A day belonging to the month next door is an empty cell, so the grid keeps
 * its shape — 84 cells and six rows a month — while holding 61 days for March
 * and April. That is the six-row height guarantee and the no-duplicates rule
 * being true at the same time, which is the whole point of drawing the cell and
 * omitting only its button.
 */
check(
    'the cells stay even though the out-of-month days are gone',
    count(markup, /DateRangePicker-cell--empty/g)
        + count(markup, /data-day="/g) === 84,
    `${count(markup, /DateRangePicker-cell--empty/g)} empty + ${count(markup, /data-day="/g)} days`,
);

/*
 * **The reported bug, in one assertion.**
 *
 * A range ending in the right-hand month drew three solid marks: the start, and
 * the end twice over — once in the left month's trailing row and once where it
 * belongs. Reported against 20 Aug – 5 Sep on the published demo, which is the
 * case rendered here. The pair behind it was always correct; only the painting
 * was doubled, which is why it read as broken and checked out as right.
 */
const spanning = renderDeep(
    mount({ start: day(2026, 8, 20), end: day(2026, 9, 5) }).element,
);

check(
    'a range crossing the month boundary has one start and one end, not three marks',
    count(spanning, /data-position="start"/g) === 1
        && count(spanning, /data-position="end"/g) === 1,
    `${count(spanning, /data-position="start"/g)} start, ${count(spanning, /data-position="end"/g)} end`,
);

check(
    'and paints each day of it once',
    (() => {
        const banded = [...spanning.matchAll(/data-day="([^"]+)" data-position="between"/g)].map(
            (match) => match[1],
        );

        return banded.filter((date, at) => banded.indexOf(date) !== at).length === 0;
    })(),
);

/* -------------------------------------------------- the first day of week */

/*
 * The platform hands over Sunday-first arrays plus the culture's own first day,
 * and rotating them is the control's job. A German or French organisation
 * starts on Monday; a fixture that only ever supplied Sunday would let that bug
 * through.
 */
check(
    'the week starts where the organisation says it does',
    markup.indexOf('aria-label="Monday"') < markup.indexOf('aria-label="Sunday"'),
);

/*
 * And a host that publishes no date culture at all — canvas, `npm start` — must
 * still render a calendar rather than seven headers reading "undefined".
 */
const noCulture = renderDeep(mount({ dateFormatting: null }).element);

check(
    'a host that publishes no date culture still gets a calendar',
    noCulture.indexOf('aria-label="Sunday"') < noCulture.indexOf('aria-label="Monday"')
        && !noCulture.includes('undefined'),
);

/* ------------------------------------------------------- the quick ranges */

check(
    'the quick ranges the maker asked for are the ones offered',
    count(markup, /data-preset="/g) === 3
        && markup.includes('data-preset="today"')
        && markup.includes('data-preset="last7"')
        && markup.includes('data-preset="thisMonth"'),
    `${count(markup, /data-preset="/g)} presets`,
);

/*
 * The property is text and a canvas formula can put anything in it, so a typo
 * costs one button rather than the control.
 */
check(
    'an unknown token is dropped rather than thrown',
    count(renderDeep(mount({ presets: 'today,nonsense,last30' }).element), /data-preset="/g) === 2,
);

check(
    'and an empty list means no rail at all',
    count(renderDeep(mount({ presets: '' }).element), /data-preset="/g) === 0,
);

/*
 * A preset is pressed when the pair *is* that range, so the rail doubles as a
 * read-out. The clock is fixed at 1 January 2026, so "this month" is January.
 */
check(
    'a preset reads as pressed when the columns already hold its range',
    renderDeep(
        mount({ presets: 'thisMonth', start: day(2026, 1, 1), end: day(2026, 1, 31) }).element,
    ).includes('aria-pressed="true"'),
);

check(
    'and not when they hold something else',
    !renderDeep(mount({ presets: 'thisMonth' }).element).includes('aria-pressed="true"'),
);

/* --------------------------------------------- the Enum reads, defensively */

/*
 * The generated type is a string union, which is a compile-time claim about a
 * runtime the compiler does not control. An unexpected value must land on the
 * documented default rather than on the rarer branch — which is the v0.1.x bug
 * seen from the other side: a `TwoOptions` pair carrying `default-value="true"`
 * silently defaulted to `false`, and shipped a control that blocked same-day
 * ranges and hid the duration.
 */
const oddEnum = mount({ sameDay: 'nonsense', duration: 'nonsense' });

oddEnum.props().onChange(day(2026, 3, 4), day(2026, 3, 4));

check(
    'an unexpected sameDay value allows the same day, as the default does',
    oddEnum.notifications() === 1,
    String(oddEnum.notifications()),
);

check('and an unexpected duration value shows it', oddEnum.props().showDuration === true);

/* ------------------------------------------- security, rendered per column */

/*
 * v0.1.x computed `startReadable` and `endReadable` separately and then hid the
 * entire control if *either* was false — contradicting docs/model-driven.md,
 * and invisible to a suite that read the props and never rendered. This is that
 * suite, rendering.
 */
const oneHidden = renderDeep(mount({ startSecurity: 'no-access', start: null }).element);

check(
    'a user denied one column sees the other rather than nothing',
    oneHidden.includes('resx:DateRangePicker_Restricted')
        && oneHidden.includes('fmt:2026-03-06')
        && !oneHidden.includes('resx:DateRangePicker_NoAccess'),
);

check(
    'and is told why, rather than reading it as a missing value',
    oneHidden.includes('resx:DateRangePicker_PartialAccess'),
);

check(
    'a user denied both columns is told so, and shown no picker',
    renderDeep(mount({ startSecurity: 'no-access', endSecurity: 'no-access' }).element).includes(
        'resx:DateRangePicker_NoAccess',
    ),
);

/*
 * A read-only column locks the picker rather than opening a calendar that can
 * only commit one end: the control edits one range, and half a range is not one.
 */
check(
    'a read-only column leaves the picker read-only rather than half-editable',
    /class="DateRangePicker-field is-readonly"/.test(
        renderDeep(mount({ endSecurity: 'read-only' }).element),
    ),
);

/* --------------------------------------------------- what destroy owes */

/*
 * **Keep this when the rest of the file changes.** It needs no knowledge of
 * what this control takes.
 *
 * Both numbers are zero today — the control's own `destroy` says so in a
 * comment, and this turns that comment into something that fails if it stops
 * being true.
 */
disposeAll();

const timersBefore = time.pending();
const listeners = () => Object.values(dom.document.listeners).reduce((total, list) => total + list.length, 0);
const listenersBefore = listeners();

mount({}).destroy();

check('destroy() releases every timer the control took', time.pending() === timersBefore, `${timersBefore} → ${time.pending()}`);

check('and every document-level listener', listeners() === listenersBefore, `${listenersBefore} → ${listeners()}`);

/*
 * A canvas app, which is not a host without `attributes`.
 *
 * Every assertion above that says "canvas" was written against
 * `behavior: undefined` — no `attributes` at all — because that is what this
 * rig, the template's and the skill all said canvas hands over. A probe control
 * read a published canvas app on 6 October 2026: every bound property gets an
 * `attributes` describing the *property* (`EntityLogicalName` empty,
 * `LogicalName` its own name). For this control's two properties that is
 * `Behavior: 3` and `Format: 'datetime'`, whatever the maker binds, over a
 * `raw` that is the true instant — **local** midnight for a day. 0.3.1 took
 * both at their word: it showed a time under `auto` and read the UTC clock,
 * so `Date(2026, 10, 6)` read "10/6/2026 6:00 AM" at UTC-6 and "10/5/2026
 * 10:00 PM" in Berlin (watched in a canvas app, 6 October 2026). Hence the
 * zones: the day itself only moves east of UTC, and a suite run from the
 * Americas cannot see that half.
 */
const homeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const inZone = (zone, run) => {
    process.env.TZ = zone;

    try {
        return run();
    } finally {
        // Deleting TZ does not put the machine's zone back on Windows; naming it does.
        process.env.TZ = homeZone;
    }
};

for (const zone of ['America/Mexico_City', 'Europe/Berlin', 'Asia/Tokyo', 'Pacific/Auckland']) {
    const read = inZone(zone, () => {
        const canvas = mount({ host: 'canvas', start: day(2026, 10, 6), end: day(2026, 10, 9) });

        return `${canvas.props().startDate.getDate()}–${canvas.props().endDate.getDate()}`;
    });

    check(`canvas, ${zone}: a day is read from the instant it is, not from the UTC half its Behavior points at`, read === '6–9', read);

    const written = inZone(zone, () => {
        const canvas = mount({ host: 'canvas', start: null, end: null });

        canvas.props().onChange(day(2026, 10, 6), day(2026, 10, 9));

        const out = canvas.outputs().startDate;

        // A canvas formula reads the output as the instant it is.
        return `${out.getDate()} at ${out.getHours()}`;
    });

    check(`canvas, ${zone}: a picked day goes out at local midday, the same day for the formula that reads it`, written === '6 at 12', written);
}

check(
    'canvas: a time the maker asked for is the wall clock of the instant, not its UTC clock',
    inZone('Europe/Berlin', () => {
        const canvas = mount({
            host: 'canvas', time: 'show', format: 'datetime',
            start: host.localDateTime(2026, 10, 6, 17, 30), end: host.localDateTime(2026, 10, 6, 19, 0),
        });

        return canvas.props().startHasTime === true && canvas.props().startDate.getHours() === 17
            && canvas.props().startDate.getMinutes() === 30 && canvas.props().endDate.getHours() === 19;
    }),
);

check(
    'canvas: the host\'s Format is the declared type talking, so `auto` shows no time whichever type it names',
    mount({ host: 'canvas', time: 'auto' }).props().startHasTime === false
        && mount({ host: 'canvas', time: 'auto', canvasType: 'DateAndTime.DateOnly' }).props().startHasTime === false
        && mount({ host: 'canvas', time: 'show' }).props().startHasTime === true,
);

check(
    'canvas: a plain date shows no time and keeps its midnight, in the zone 0.3.1 was watched getting it wrong',
    inZone('America/Mexico_City', () => {
        const canvas = mount({ host: 'canvas', start: day(2026, 10, 6), end: day(2026, 10, 9) });

        return canvas.props().startHasTime === false && canvas.props().startDate.getDate() === 6
            && canvas.props().startDate.getHours() === 0;
    }),
);

check(
    'canvas: a property the host calls date-only is the instant too, though its Behavior says 2',
    inZone('Europe/Berlin', () => {
        const canvas = mount({ host: 'canvas', canvasType: 'DateAndTime.DateOnly', start: day(2026, 10, 6), end: day(2026, 10, 9) });

        return canvas.props().startDate.getDate() === 6 && canvas.props().endDate.getDate() === 9;
    }),
);

check(
    'rig: a canvas host names no table and its own property, states a Behavior, and answers the offset with the browser\'s sign',
    inZone('Europe/Berlin', () => {
        const context = host.createContext({ host: 'canvas', start: day(2026, 10, 6) });
        const start = context.parameters.startDate;

        return start.attributes.EntityLogicalName === '' && start.attributes.LogicalName === 'startDate'
            && start.attributes.Behavior === 3 && start.attributes.Format === 'datetime' && start.raw.toISOString() === '2026-10-05T22:00:00.000Z'
            && context.userSettings.getTimeZoneOffsetMinutes(start.raw) === -120;
    }),
);

check(
    'rig: a form names the table, which is how the control tells a column from a description of nothing',
    host.createContext({ behavior: 2 }).parameters.startDate.attributes.EntityLogicalName === 'booking',
);

disposeAll();

/* ===================================================================== 0.4.0 */

/*
 * The range arithmetic, the bounds and the fiscal read, as pure modules —
 * loaded from source through `dev/modules.js` so "today" can be any day, not
 * only the fixed clock the bundle sees. What the bundle does with them is
 * asserted after, through `mount`.
 */
const { createLoader } = require('./modules.js');
const load = createLoader({
    root: path.join(root, 'DateRangePicker'),
    forbid: [[/^react/, 'React'], [/components\//, 'the component tree']],
});
const cal = load('calendar');
const rng = load('range');
const fis = load('fiscal');

const iso = (date) => (date ? rng.toInputValue(date) : 'null');
const span = (range) => `${iso(range.start)}..${iso(range.end)}`;
const mondayFirst = cal.toCalendarLocale(host.DATE_FORMATTING);
const tokens = (raw) => cal.parsePresets(raw).map((preset) => preset.token).join(',');

/* ------------------------------------------------- 0.4.0: the token grammar */

check(
    'a counted range is any lastN or nextN from 1 to 366, sorted by its count inside its slot; 0, 367 and nonsense are dropped',
    tokens('last90,today,next14,lastQuarter,last7,bogus,last0,last367,next30,thisFiscalYear') === 'today,last7,last90,lastQuarter,thisFiscalYear,next14,next30',
    tokens('last90,today,next14,lastQuarter,last7,bogus,last0,last367,next30,thisFiscalYear'),
);

check(
    'the ten 0.3.x tokens keep their order, so a rail configured before 0.4.0 looks as it did',
    tokens('nextMonth,next30,next7,thisYear,lastMonth,thisMonth,last30,last7,thisWeek,today') === 'today,thisWeek,last7,last30,thisMonth,lastMonth,thisYear,next7,next30,nextMonth',
    tokens('nextMonth,next30,next7,thisYear,lastMonth,thisMonth,last30,last7,thisWeek,today'),
);

check('a duplicate collapses, last007 included', tokens('last7, last007 ,last7') === 'last7');

/* ---------------------------------------------- 0.4.0: what each one means */

/*
 * Thursday 29 October 2026, weeks starting Monday: every new range, worked by
 * hand. Both ends inclusive; a "to date" range ends today.
 */
const thursday = day(2026, 10, 29);
const expectedOn29Oct = {
    last90: '2026-08-01..2026-10-29',
    next14: '2026-10-29..2026-11-11',
    lastWeek: '2026-10-19..2026-10-25',
    nextWeek: '2026-11-02..2026-11-08',
    monthToDate: '2026-10-01..2026-10-29',
    quarterToDate: '2026-10-01..2026-10-29',
    thisQuarter: '2026-10-01..2026-12-31',
    lastQuarter: '2026-07-01..2026-09-30',
    nextQuarter: '2027-01-01..2027-03-31',
    yearToDate: '2026-01-01..2026-10-29',
    lastYear: '2025-01-01..2025-12-31',
};
const wrongOn29Oct = Object.entries(expectedOn29Oct)
    .map(([token, want]) => [token, want, span(cal.resolvePreset(cal.parsePresets(token)[0], thursday, mondayFirst))])
    .filter(([, want, got]) => want !== got);

check('every new calendar range, on 29 October 2026', wrongOn29Oct.length === 0, JSON.stringify(wrongOn29Oct));

/*
 * The fiscal ranges, with the year starting in April (month 3): on 29 October
 * 2026, inside the year; on 15 February 2027, before April, so the fiscal
 * year began the calendar year before. And a July start either side of the
 * boundary, and a February start whose quarter crosses a leap February.
 */
const fiscalCases = [
    ['thisFiscalYear', thursday, 3, '2026-04-01..2027-03-31'],
    ['lastFiscalYear', thursday, 3, '2025-04-01..2026-03-31'],
    ['fiscalYearToDate', thursday, 3, '2026-04-01..2026-10-29'],
    ['thisFiscalQuarter', thursday, 3, '2026-10-01..2026-12-31'],
    ['lastFiscalQuarter', thursday, 3, '2026-07-01..2026-09-30'],
    ['thisFiscalYear', day(2027, 2, 15), 3, '2026-04-01..2027-03-31'],
    ['thisFiscalQuarter', day(2027, 2, 15), 3, '2027-01-01..2027-03-31'],
    ['lastFiscalQuarter', day(2027, 2, 15), 3, '2026-10-01..2026-12-31'],
    ['thisFiscalYear', day(2026, 6, 30), 6, '2025-07-01..2026-06-30'],
    ['thisFiscalYear', day(2026, 7, 1), 6, '2026-07-01..2027-06-30'],
    ['thisFiscalQuarter', day(2028, 1, 31), 1, '2027-11-01..2028-01-31'],
    ['thisFiscalQuarter', day(2028, 2, 29), 1, '2028-02-01..2028-04-30'],
    ['thisFiscalYear', thursday, 0, '2026-01-01..2026-12-31'],
];
const wrongFiscal = fiscalCases
    .map(([token, today, month, want]) => [token, iso(today), month, want, span(cal.resolvePreset(cal.parsePresets(token)[0], today, mondayFirst, month))])
    .filter((row) => row[3] !== row[4]);

check('every fiscal range, for April, July, February and January starts, either side of the year boundary', wrongFiscal.length === 0, JSON.stringify(wrongFiscal));

check(
    'a leap February is whole: this month on 10 February 2028 ends on the 29th',
    span(cal.resolvePreset(cal.parsePresets('thisMonth')[0], day(2028, 2, 10), mondayFirst)) === '2028-02-01..2028-02-29',
);

check(
    'only the five fiscal ranges are fiscal',
    cal.parsePresets('thisFiscalYear,lastFiscalYear,fiscalYearToDate,thisFiscalQuarter,lastFiscalQuarter').every(cal.isFiscal)
        && !cal.parsePresets('thisQuarter,yearToDate,last90,thisYear').some(cal.isFiscal),
);

/* ----------------------------------------------- 0.4.0: bounds from today */

check(
    'minDays and maxDays are days from today, signed: -30 and 90 on 29 October 2026',
    iso(rng.effectiveBounds(null, null, -30, 90, thursday).min) === '2026-09-29'
        && iso(rng.effectiveBounds(null, null, -30, 90, thursday).max) === '2027-01-27',
);

check(
    'with a static bound as well, the tighter of each pair wins',
    iso(rng.effectiveBounds(day(2026, 10, 1), day(2026, 12, 31), -30, 90, thursday).min) === '2026-10-01'
        && iso(rng.effectiveBounds(day(2026, 9, 1), day(2027, 6, 30), -30, 90, thursday).min) === '2026-09-29'
        && iso(rng.effectiveBounds(day(2026, 9, 1), day(2026, 12, 31), -30, 90, thursday).max) === '2026-12-31'
        && iso(rng.effectiveBounds(day(2026, 9, 1), day(2027, 6, 30), -30, 90, thursday).max) === '2027-01-27',
);

check(
    'an unset Whole input — measured as null — is no bound, not today; nor is anything that is not a finite number',
    rng.effectiveBounds(null, null, null, null, thursday).min === null
        && rng.effectiveBounds(null, null, NaN, undefined, thursday).max === null
        && iso(rng.effectiveBounds(null, null, 0, null, thursday).min) === '2026-10-29',
);

/* ------------------------------------- 0.4.0: the month-and-year view */

(() => {
    const view = { leftMonth: day(2026, 1, 1), focusDay: day(2026, 1, 31), pointed: day(2026, 1, 20) };
    const jumped = cal.jumpTo(view, day(2026, 2, 1));

    check(
        'a jump lands the month on the left, the focused day clamped into it, and the pointer where it was',
        iso(jumped.leftMonth) === '2026-02-01' && iso(jumped.focusDay) === '2026-02-28' && jumped.pointed === view.pointed,
        `${iso(jumped.leftMonth)} ${iso(jumped.focusDay)}`,
    );
})();

check(
    'a month is disabled only when no day in it is inside the bounds',
    !cal.monthSelectable(day(2026, 9, 1), day(2026, 10, 15), null)
        && cal.monthSelectable(day(2026, 10, 1), day(2026, 10, 15), null)
        && cal.monthSelectable(day(2027, 1, 1), null, day(2027, 1, 10))
        && !cal.monthSelectable(day(2027, 2, 1), null, day(2027, 1, 10)),
);

check(
    'month names: the first twelve of the thirteen a real organisation hands over; anything short or with a blank falls back to English',
    mondayFirst.monthNames.length === 12 && mondayFirst.monthNames[2] === 'März' && mondayFirst.abbreviatedMonthNames[11] === 'Dez'
        && cal.toCalendarLocale({ monthNames: ['a', 'b'] }).monthNames[0] === 'January'
        && cal.toCalendarLocale({ monthNames: ['Jan', '', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', ''] }).monthNames[1] === 'February',
);

/* ------------------------------------------- 0.4.0: the fiscal year's start */

check(
    'fiscalYearStart: a month by its name; null — what a form configured before 0.4.0 hands over — and anything else mean the organisation',
    JSON.stringify(fis.fiscalSetting('apr')) === '{"month":3}'
        && JSON.stringify(fis.fiscalSetting('DEC')) === '{"month":11}'
        && fis.fiscalSetting(null) === 'org'
        && fis.fiscalSetting(undefined) === 'org'
        && fis.fiscalSetting('org') === 'org'
        && fis.fiscalSetting('april') === 'org',
);

/*
 * The organisation's start is an instant, and its month is the user's zone's.
 * 03:00Z on 1 April is still 31 March in UTC−5; 23:30Z on 31 March is already
 * 1 April in UTC+1. Reading the UTC or the browser month gets both wrong.
 */
check(
    'the organisation\'s start month is read in the user\'s zone, not UTC\'s and not the browser\'s',
    fis.monthOfFiscalStart('2022-04-01T10:59:00Z', () => -300) === 3
        && fis.monthOfFiscalStart('2022-04-01T03:00:00Z', () => -300) === 2
        && fis.monthOfFiscalStart('2022-03-31T23:30:00Z', () => 60) === 3
        && fis.monthOfFiscalStart('2022-04-01T10:59:00Z', () => 840) === 3,
    [fis.monthOfFiscalStart('2022-04-01T03:00:00Z', () => -300), fis.monthOfFiscalStart('2022-03-31T23:30:00Z', () => 60)].join(','),
);

check(
    'nothing to read is no month',
    fis.monthOfFiscalStart(undefined, () => 0) === null && fis.monthOfFiscalStart('soon', () => 0) === null && fis.monthOfFiscalStart('', () => 0) === null,
);

/* ------------------------------------------- 0.4.0: through the bundle */

const stringsOrMarked = (key) => (host.STRINGS[key] !== undefined ? host.STRINGS[key] : `resx:${key}`);

check(
    'a counted range with no string of its own reads from the template; last7 keeps its own',
    (() => {
        const m = renderDeep(mount({ presets: 'last90,last7', getString: stringsOrMarked }).element);

        return m.includes('>Last 90 days<') && m.includes('resx:DateRangePicker_Preset_last7');
    })(),
);

check(
    'minDays and maxDays reach the rules as dates from today — the clock is 1 January 2026',
    (() => {
        const rules = mount({ minDays: -30, maxDays: 90 }).props().rules;

        return iso(rules.min) === '2025-12-02' && iso(rules.max) === '2026-04-01';
    })(),
);

check(
    'canvas: a picker nobody configured has no bounds and no length limits — Studio wrote 0 into all four numbers',
    (() => {
        const canvas = mount({ host: 'canvas' });
        const raw = host.createContext({ host: 'canvas' }).parameters;
        const rules = canvas.props().rules;

        return raw.minDays.raw === 0 && raw.maxDays.raw === 0
            && rules.min === null && rules.max === null && rules.minLength === null && rules.maxLength === null;
    })(),
);

check(
    'canvas: a picker nobody configured offers yesterday and tomorrow, not today alone, and writes them',
    (() => {
        const canvas = mount({ host: 'canvas', start: null, end: null });

        canvas.props().onChange(day(2025, 12, 31), day(2026, 1, 2));

        const out = canvas.outputs();

        return out.startDate !== null && out.startDate.getDate() === 31 && out.endDate !== null && out.endDate.getDate() === 2;
    })(),
);

check(
    'canvas: one rolling bound set leaves the other side open, and a static date of today still closes it',
    (() => {
        const one = mount({ host: 'canvas', minDays: -30 }).props().rules;
        const today = mount({ host: 'canvas', minDays: -30, max: day(2026, 1, 1) }).props().rules;

        return iso(one.min) === '2025-12-02' && one.max === null
            && iso(today.min) === '2025-12-02' && iso(today.max) === '2026-01-01';
    })(),
);

check(
    'a form, or a host that says nothing of a table, means its 0: today. The hub\'s demo is the second',
    (() => {
        const form = mount({ minDays: -365, maxDays: 0 }).props().rules;
        const demo = mount({ minDays: 0, maxDays: 0, behavior: undefined }).props().rules;

        return iso(form.min) === '2025-01-01' && iso(form.max) === '2026-01-01'
            && iso(demo.min) === '2026-01-01' && iso(demo.max) === '2026-01-01';
    })(),
);

check(
    'a host built against the 0.3.x manifest hands over no such parameters, and the static bounds are all there is',
    (() => {
        const rules = mount({ minDays: undefined, maxDays: undefined, fiscalYearStart: undefined, min: day(2026, 1, 5) }).props().rules;

        return iso(rules.min) === '2026-01-05' && rules.max === null;
    })(),
);

check(
    'the left month\'s heading is the button into the month-and-year view; the right one stays text',
    (() => {
        const m = renderDeep(mount({}).element);

        return count(m, /DateRangePicker-month-jump/g) === 1 && count(m, /DateRangePicker-month-heading/g) === 2
            && m.includes('aria-label="resx:DateRangePicker_ChooseMonth"') && m.includes('aria-expanded="false"');
    })(),
);

/* ===================================================================== 0.5.0 */

/*
 * Length limits and ranges of your own, as pure modules first and then
 * through the bundle. "Today" here is Monday 21 December 2026 where a day is
 * needed, every range worked by hand.
 */
const own = load('ranges');
const dec21 = day(2026, 12, 21);
const limits = (minLength, maxLength) => ({ allowSameDay: true, min: null, max: null, byInstant: false, minLength, maxLength });

/* ------------------------------------------------ 0.5.0: the length limits */

check(
    'a length limit is a whole number of days from 1 up; null, 0, a negative, a fraction and text are no limit',
    rng.lengthLimit(7) === 7 && rng.lengthLimit(1) === 1
        && [null, undefined, 0, -3, 2.5, '7', NaN, Infinity].every((value) => rng.lengthLimit(value) === null),
);

check(
    'a range is counted inclusively, in either order: the same day is 1, Monday to Sunday is 7',
    rng.rangeLength(dec21, dec21) === 1 && rng.rangeLength(dec21, day(2026, 12, 27)) === 7
        && rng.rangeLength(day(2026, 12, 27), dec21) === 7,
);

check(
    'the shortest: 7 days passes a 7-day minimum and 6 is TooShort',
    rng.validateRange(dec21, day(2026, 12, 27), limits(7, null)) === null
        && rng.validateRange(dec21, day(2026, 12, 26), limits(7, null)) === 'TooShort',
);

check(
    'the longest: 14 days passes a 14-day maximum and 15 is TooLong — across the year end too',
    rng.validateRange(dec21, day(2027, 1, 3), limits(null, 14)) === null
        && rng.validateRange(dec21, day(2027, 1, 4), limits(null, 14)) === 'TooLong',
);

check(
    'no limits, no change: the 0.4.x rules with both null still pass a year-long range',
    rng.validateRange(day(2026, 1, 1), day(2026, 12, 31), limits(null, null)) === null,
);

check(
    'an incomplete pair is still not a problem with limits set',
    rng.validateRange(dec21, null, limits(7, 14)) === null && rng.validateRange(null, dec21, limits(7, 14)) === null,
);

check(
    'what the calendar marks while anchored: the anchor itself is out under a 2-day minimum, and both directions count',
    !rng.lengthAllows(dec21, dec21, limits(2, null))
        && rng.lengthAllows(dec21, day(2026, 12, 22), limits(2, null))
        && rng.lengthAllows(dec21, day(2026, 12, 20), limits(2, null))
        && rng.lengthAllows(dec21, day(2026, 12, 27), limits(null, 7))
        && !rng.lengthAllows(dec21, day(2026, 12, 28), limits(null, 7))
        && rng.lengthAllows(dec21, day(2026, 12, 15), limits(null, 7))
        && !rng.lengthAllows(dec21, day(2026, 12, 14), limits(null, 7)),
);

/* --------------------------------------- 0.5.0: ranges of your own, parsed */

const parsedOwn = own.parseOwnRanges(JSON.stringify([
    { label: 'Year-end freeze', from: '2026-12-14', to: '2027-01-04' },
    { label: 'This sprint', from: '2026-01-05', every: 14 },
    { label: 'Last sprint', from: '2026-01-05', every: 14, offset: -1 },
    { label: { 1033: 'Fortnight', 1031: 'Zwei Wochen' }, preset: 'last14' },
]));

check(
    'the three shapes read: fixed, repeating (with and without an offset) and a relabelled token, in the order written',
    parsedOwn.ranges.map((range) => range.kind).join(',') === 'fixed,every,every,preset'
        && parsedOwn.ranges.map((range) => range.key).join(',') === 'own0,own1,own2,own3'
        && parsedOwn.skipped === 0 && parsedOwn.unreadable === false
        && iso(parsedOwn.ranges[0].start) === '2026-12-14' && parsedOwn.ranges[2].offset === -1
        && parsedOwn.ranges[3].preset.token === 'last14',
    JSON.stringify(parsedOwn.ranges.map((range) => range.kind)),
);

const skippedOwn = own.parseOwnRanges(JSON.stringify([
    { from: '2026-12-14', to: '2027-01-04' },
    { label: '  ', from: '2026-12-14', to: '2027-01-04' },
    { label: 'Backwards', from: '2027-01-04', to: '2026-12-14' },
    { label: 'Not a day', from: '14/12/2026', to: '2027-01-04' },
    { label: 'No end', from: '2026-12-14' },
    { label: 'Zero', from: '2026-01-05', every: 0 },
    { label: 'Fraction', from: '2026-01-05', every: 1.5 },
    { label: 'Both', from: '2026-01-05', every: 14, to: '2026-01-18' },
    { label: 'Unknown', preset: 'lastFortnight' },
    { label: 'Two', preset: 'today,last7' },
    { label: 'Mixed', preset: 'today', from: '2026-01-05' },
    'today',
    { label: 'Kept', from: '2026-12-21', to: '2026-12-21' },
]));

check(
    'a malformed entry costs that entry: twelve kinds of bad are skipped and counted, and the good one beside them kept',
    skippedOwn.skipped === 12 && skippedOwn.ranges.length === 1 && skippedOwn.ranges[0].key === 'own12',
    `${skippedOwn.skipped} skipped, ${skippedOwn.ranges.length} kept`,
);

check(
    'text that is not JSON, or JSON that is not a list, is unreadable; one object alone is a list of one; empty is nothing',
    own.parseOwnRanges('[{label:"x"}').unreadable === true
        && own.parseOwnRanges('"a string"').unreadable === true
        && own.parseOwnRanges('42').unreadable === true
        && own.parseOwnRanges('{"label":"One","preset":"today"}').ranges.length === 1
        && own.parseOwnRanges('').ranges.length === 0 && own.parseOwnRanges(null).unreadable === false,
);

const many = own.parseOwnRanges(JSON.stringify(Array.from({ length: 23 }, (_v, i) => ({ label: `R${i}`, preset: 'today' }))));

check('at most twenty; the rest are counted as skipped', many.ranges.length === 20 && many.skipped === 3);

check(
    'inline is a list or an object; anything else is a web resource name',
    own.isInlineRanges('[') && own.isInlineRanges('{') && !own.isInlineRanges('cr123_/ranges.json'),
);

check(
    'a label in the user\'s language, else English, else the lowest code (a JSON object\'s number keys come back sorted), and plain text as it is',
    own.labelFor({ 1033: 'Fortnight', 1031: 'Zwei Wochen' }, 1031) === 'Zwei Wochen'
        && own.labelFor({ 1036: 'Quinzaine', 1033: 'Fortnight', 1031: 'Zwei Wochen' }, 1041) === 'Fortnight'
        && own.labelFor(JSON.parse('{"3082":"Quincena","1036":"Quinzaine"}'), 1041) === 'Quinzaine'
        && own.labelFor('Sprint', 1031) === 'Sprint',
);

/* ------------------------------------- 0.5.0: ranges of your own, resolved */

const sprint = (offset, from = '2026-01-05') => ({ kind: 'every', key: 'k', label: 'x', from: rng.fromInputValue(from), every: 14, offset });
const resolvedOn = (range, today) => span(own.resolveOwnRange(range, today, mondayFirst));

/*
 * Fourteen-day sprints from Monday 5 January 2026: 21 December is 350 days
 * later, 25 × 14 exactly, so it is the first day of the 26th period —
 * 21 Dec–3 Jan — and the one before it is 7–20 Dec.
 */
check(
    'this sprint on 21 Dec 2026 is 21 Dec–3 Jan; the last is 7–20 Dec; the next 4–17 Jan',
    resolvedOn(sprint(0), dec21) === '2026-12-21..2027-01-03'
        && resolvedOn(sprint(-1), dec21) === '2026-12-07..2026-12-20'
        && resolvedOn(sprint(1), dec21) === '2027-01-04..2027-01-17',
    `${resolvedOn(sprint(0), dec21)} / ${resolvedOn(sprint(-1), dec21)} / ${resolvedOn(sprint(1), dec21)}`,
);

check(
    'a period\'s first and last days are in it, and the day after starts the next',
    resolvedOn(sprint(0), day(2026, 12, 20)) === '2026-12-07..2026-12-20'
        && resolvedOn(sprint(0), day(2027, 1, 3)) === '2026-12-21..2027-01-03'
        && resolvedOn(sprint(0), day(2027, 1, 4)) === '2027-01-04..2027-01-17',
);

check(
    'a from in the future still has a period holding today — counted backwards',
    resolvedOn(sprint(0, '2027-01-04'), dec21) === '2026-12-21..2027-01-03'
        && resolvedOn(sprint(0, '2027-01-05'), dec21) === '2026-12-08..2026-12-21',
    `${resolvedOn(sprint(0, '2027-01-04'), dec21)} / ${resolvedOn(sprint(0, '2027-01-05'), dec21)}`,
);

check(
    'a fixed range is its two days whatever today is, and a relabelled token is the token',
    resolvedOn(parsedOwn.ranges[0], dec21) === '2026-12-14..2027-01-04'
        && resolvedOn(parsedOwn.ranges[3], dec21) === '2026-12-08..2026-12-21',
);

check(
    'only a relabelled fiscal token waits on the fiscal start',
    own.ownIsFiscal(own.parseOwnRanges('{"label":"FY","preset":"thisFiscalYear"}').ranges[0])
        && !own.ownIsFiscal(parsedOwn.ranges[1]) && !own.ownIsFiscal(parsedOwn.ranges[3]),
);

check(
    'a web resource that was there is its list; one that was not names itself; nothing configured is nothing',
    own.toOwnRangesLoad({ state: 'ready', text: '[{"label":"T","preset":"today"}]', from: 'webresource', name: 'r' }).ranges.ranges.length === 1
        && own.toOwnRangesLoad({ state: 'notFound', name: 'cr1_r' }).notLoaded === 'cr1_r'
        && own.toOwnRangesLoad({ state: 'noHost', name: 'cr1_r' }).notLoaded === 'cr1_r'
        && own.toOwnRangesLoad({ state: 'none' }).notLoaded === null,
);

/* ---------------------------------------------------- 0.5.0: week numbers */

/*
 * The platform's `getWeekOfYear`, measured on a form by 0.4.9's probe
 * (21 December 2026, SPEC.md): the answers that decided this control counts
 * weeks itself. Under FirstFullWeek with Sunday weeks, `weekNumber` has to
 * reproduce every one of them — the one scheme where a row and .NET agree.
 */
const PLATFORM_WEEKS = {
    '2020-12-31': 52, '2021-01-01': 52, '2021-01-03': 1, '2021-01-04': 1,
    '2024-12-29': 52, '2024-12-30': 52, '2025-01-01': 52, '2025-01-05': 1, '2025-01-06': 1,
    '2025-12-28': 52, '2025-12-29': 52, '2026-01-01': 52, '2026-01-04': 1, '2026-01-05': 1,
    '2026-12-27': 52, '2026-12-28': 52, '2026-12-31': 52, '2027-01-01': 52, '2027-01-02': 52,
    '2027-01-03': 1, '2027-01-04': 1, '2027-01-10': 2, '2027-01-11': 2,
};
const fromIso = (text) => rng.fromInputValue(text);

{
    const misses = Object.entries(PLATFORM_WEEKS)
        .filter(([text, week]) => cal.weekNumber(fromIso(text), { firstDay: 0, rule: 1 }) !== week);

    check(
        'FirstFullWeek from Sunday reproduces all 23 of the platform\'s measured getWeekOfYear answers',
        misses.length === 0,
        misses.map(([text]) => text).join(', '),
    );
}

{
    // ISO 8601 by the textbook construction — the Thursday of the date's week
    // names the year — checked against the scheme for every day of nine years.
    const isoReference = (date) => {
        const thursday = cal.addDays(date, 3 - ((date.getDay() + 6) % 7));
        const jan4 = new Date(thursday.getFullYear(), 0, 4);
        const firstThursday = cal.addDays(jan4, 3 - ((jan4.getDay() + 6) % 7));

        return Math.round((rng.dayNumber(thursday) - rng.dayNumber(firstThursday)) / 7) + 1;
    };
    let misses = 0;
    let days = 0;

    for (let date = day(2020, 1, 1); date.getFullYear() < 2029; date = cal.addDays(date, 1)) {
        days += 1;
        misses += cal.weekNumber(date, cal.ISO_WEEKS) === isoReference(date) ? 0 : 1;
    }

    check('ISO 8601 for every day from 2020 to 2028', misses === 0 && days === 3288, `${misses} of ${days} wrong`);
}

{
    const usUser = { firstDay: 0, rule: 0 };

    check(
        'the measured user\'s own rule (FirstDay, Sunday): the week holding 1 January is week 1, December days included',
        cal.weekNumber(day(2027, 1, 1), usUser) === 1 && cal.weekNumber(day(2026, 12, 27), usUser) === 1
            && cal.weekNumber(day(2026, 12, 26), usUser) === 52 && cal.weekNumber(day(2027, 1, 3), usUser) === 2,
        [day(2027, 1, 1), day(2026, 12, 27), day(2026, 12, 26), day(2027, 1, 3)].map((d) => cal.weekNumber(d, usUser)).join(','),
    );
}

{
    const sundayRow = (start) => Array.from({ length: 7 }, (_v, i) => cal.addDays(start, i));

    check(
        'ISO on a Sunday-first row takes its Thursday\'s week: 27 Dec 2026–2 Jan 2027 is 53, 3–9 Jan 2027 is 1',
        cal.rowWeekNumber(sundayRow(day(2026, 12, 27)), cal.ISO_WEEKS) === 53
            && cal.rowWeekNumber(sundayRow(day(2027, 1, 3)), cal.ISO_WEEKS) === 1,
    );
}

check(
    'weekNumbers reads user and iso, and anything else — null, unset, a typo — as hide',
    cal.weekNumbering('user') === 'user' && cal.weekNumbering('iso') === 'iso'
        && [null, undefined, '', 'ISO', 'show'].every((raw) => cal.weekNumbering(raw) === 'hide'),
);

check(
    'the user\'s scheme is their first day and their rule; ISO is Monday and four days; hide is none',
    cal.weekScheme('hide', mondayFirst) === null
        && cal.weekScheme('iso', mondayFirst) === cal.ISO_WEEKS
        && JSON.stringify(cal.weekScheme('user', mondayFirst)) === '{"firstDay":1,"rule":2}'
        && JSON.stringify(cal.weekScheme('user', cal.toCalendarLocale({ firstDayOfWeek: 0, calendarWeekRule: 0 }))) === '{"firstDay":0,"rule":0}',
);

check(
    'a rule the host does not publish, or publishes out of range, is FirstDay',
    cal.toCalendarLocale({}).calendarWeekRule === 0 && cal.toCalendarLocale({ calendarWeekRule: 7 }).calendarWeekRule === 0
        && cal.toCalendarLocale({ calendarWeekRule: 1 }).calendarWeekRule === 1,
);

{
    const december = { start: day(2026, 12, 21), end: day(2026, 12, 22) };
    const plainGrid = renderDeep(mount(december).element);
    const iso = mount({ ...december, weekNumbers: 'iso' });
    const isoGrid = renderDeep(iso.element);
    const usGrid = renderDeep(mount({
        ...december,
        weekNumbers: 'user',
        dateFormatting: { ...host.DATE_FORMATTING, firstDayOfWeek: 0, calendarWeekRule: 0 },
    }).element);
    const weeks = (markup) => (markup.match(/data-week="\d+"/g) || []).map((m) => m.replace(/\D/g, '')).join(',');

    check('hide draws the 0.4.x grid: no week column at all', iso.props().weekScheme !== null
        && !plainGrid.includes('DateRangePicker-weeknum') && !plainGrid.includes('is-numbered'));

    check(
        'ISO on the Monday-first rig: December 2026 is weeks 49–53, January 2027 53 and 1–4 (its sixth row holds no January day), each a row header',
        weeks(isoGrid) === '49,50,51,52,53,53,1,2,3,4'
            && isoGrid.includes('role="rowheader"') && isoGrid.includes('resx:DateRangePicker_WeekColumnFull'),
        weeks(isoGrid),
    );

    check(
        'the measured user\'s own settings (Sunday, FirstDay): the row holding 1 January 2027 is week 1 in both months',
        weeks(usGrid) === '49,50,51,52,1,1,2,3,4,5,6',
        weeks(usGrid),
    );
}

/* ------------------------------------------ 0.5.0: through the bundle */

const longest = mount({ maxLength: 7 });

longest.props().onChange(day(2026, 3, 2), day(2026, 3, 9));
check('a pair longer than maxLength is not written', longest.notifications() === 0);
longest.props().onChange(day(2026, 3, 2), day(2026, 3, 8));
check('and one exactly that long is', longest.notifications() === 1, String(longest.notifications()));

const shortest = mount({ minLength: 3 });

shortest.props().onChange(day(2026, 3, 2), day(2026, 3, 3));
check('a pair shorter than minLength is not written', shortest.notifications() === 0);

check(
    'the limits reach the component; unset is null, and so is a host with no such parameter (0.4.x manifest)',
    mount({ minLength: 3, maxLength: 14 }).props().rules.maxLength === 14
        && mount({}).props().rules.minLength === null
        && mount({ minLength: undefined, maxLength: undefined }).props().rules.maxLength === null,
);

{
    const m = mount({ maxLength: 7, start: day(2026, 3, 2), end: day(2026, 3, 12) });
    const markup = renderDeep(m.element);

    check(
        'a stored range that breaks the limit says so with the limit in the message',
        markup.includes('resx:DateRangePicker_TooLong'),
        (markup.match(/DateRangePicker-message is-error[^<]*<?[^<]*/) || [''])[0],
    );
}

{
    const inline = mount({ ranges: '[{"label":"Year-end freeze","from":"2026-12-14","to":"2027-01-04"}]', presets: 'today' });
    const markup = renderDeep(inline.element);

    check(
        'inline ranges reach the rail at once, before the built-in ones, with no read',
        inline.props().ownRanges.ranges.length === 1 && inline.props().ownRangesPending === null
            && markup.indexOf('data-range="own0"') !== -1
            && markup.indexOf('data-range="own0"') < markup.indexOf('data-preset="today"')
            && markup.includes('>Year-end freeze</button>'),
    );
}

{
    const broken = renderDeep(mount({ ranges: '[{"label":"x", oops}]' }).element);
    const two = renderDeep(mount({ ranges: '[{"label":"ok","preset":"today"},{"label":"bad"},{"label":"worse"}]' }).element);

    check(
        'unreadable ranges, and skipped ones, are said once above the rail',
        broken.includes('DateRangePicker-presets-notice') && broken.includes('resx:DateRangePicker_RangesUnreadable')
            && two.includes('resx:DateRangePicker_RangesSkipped<'),
    );
}

check(
    'one skipped range is said in the singular, a string of its own',
    renderDeep(mount({ ranges: '[{"label":"ok","preset":"today"},{"label":"bad"}]' }).element).includes('resx:DateRangePicker_RangesSkippedOne<'),
);

check(
    'no ranges configured: the rail is the 0.4.x rail, with no notice',
    !renderDeep(mount({}).element).includes('DateRangePicker-presets-notice')
        && !renderDeep(mount({}).element).includes('data-range='),
);

(async () => {
    /*
     * A named month is used as it is, and nothing is read.
     */
    const named = [];
    const april = mount({ presets: 'thisFiscalYear', fiscalYearStart: 'apr', webApiCalls: named, start: day(2025, 4, 1), end: day(2026, 3, 31) });

    check(
        'a fiscal year starting in a named month needs no read, and a pair that is that year reads as pressed',
        named.length === 0 && april.props().fiscalMonth === 3 && april.props().fiscalPending === null
            && renderDeep(april.element).includes('aria-pressed="true"'),
    );

    /*
     * `org` — here as the null a form hands over — reads the organisation once,
     * and only for a rail that lists a fiscal range.
     */
    const calls = [];
    const org = mount({ presets: 'thisFiscalYear,thisQuarter', webApiCalls: calls, fiscalStart: '2022-04-01T10:59:00Z', userOffset: -300 });
    const pendingMarkup = renderDeep(org.element);

    check(
        'org: one organisation read, for fiscalcalendarstart, and the fiscal range waits for it — aria-disabled, not pressed',
        calls.length === 1 && calls[0].entity === 'organization' && /fiscalcalendarstart/.test(calls[0].query)
            && org.props().fiscalMonth === null && org.props().fiscalPending instanceof Promise
            && /data-preset="thisFiscalYear"[^>]*aria-disabled="true"/.test(pendingMarkup)
            && !/data-preset="thisQuarter"[^>]*aria-disabled/.test(pendingMarkup),
        `${calls.length} calls; ${(pendingMarkup.match(/<button[^>]*data-preset="thisFiscalYear"[^>]*>/) || [''])[0]}`,
    );

    check('…which answers April, read in the user\'s zone', (await org.props().fiscalPending) === 3);

    org.update({});
    check('a re-render asks nothing more', calls.length === 1, `${calls.length} calls`);

    const quiet = [];
    mount({ presets: 'today,thisQuarter', webApiCalls: quiet });
    check('a rail with no fiscal range costs no request', quiet.length === 0);

    const refused = mount({ presets: 'thisFiscalYear', webAPI: 'fails' });
    check('a refused read is January, not a broken rail', (await refused.props().fiscalPending) === 0);

    const canvas = mount({ presets: 'thisFiscalYear', host: 'canvas' });
    check('canvas has no Web API to ask: January, at once', canvas.props().fiscalPending === null && canvas.props().fiscalMonth === 0);

    /* ------------------------------ 0.5.0: ranges in a web resource, async */

    const realFetch = global.fetch;
    const fetched = [];
    const resources = {
        'cr1_/ranges.json': '[{"label":"This sprint","from":"2026-01-05","every":14}]',
        'cr1_/fiscal.json': '[{"label":"FY","preset":"thisFiscalYear"}]',
    };

    global.fetch = (url) => {
        fetched.push(url);

        const name = decodeURIComponent(String(url).replace(/^.*\/WebResources\//, ''));
        const body = resources[name];

        return Promise.resolve({ status: body === undefined ? 404 : 200, ok: body !== undefined, text: () => Promise.resolve(body ?? '') });
    };

    try {
        const quietCalls = [];
        const named = mount({ ranges: 'cr1_/ranges.json', presets: 'today', webApiCalls: quietCalls });
        const first = named.props().ownRangesPending;

        check(
            'a web resource name is fetched from the organisation, same-origin, once',
            first instanceof Promise && fetched.length === 1
                && fetched[0] === 'https://org.example.crm.dynamics.com/WebResources/cr1_/ranges.json',
            fetched.join(' '),
        );

        const loaded = await first;

        check('…and resolves with its list', loaded.ranges.ranges.length === 1 && loaded.notLoaded === null);

        named.update({});
        check(
            'a re-render reuses the read, and a list with no fiscal range asks the organisation nothing',
            named.props().ownRangesPending === first && fetched.length === 1
                && (await named.props().fiscalPending) === 0 && quietCalls.length === 0,
            `${fetched.length} fetches, ${quietCalls.length} reads`,
        );

        const missing = await mount({ ranges: 'cr1_/nothere.json' }).props().ownRangesPending;

        check('a name that is not there is said by name, and the rail stays', missing.notLoaded === 'cr1_/nothere.json' && missing.ranges.ranges.length === 0);

        const canvasNamed = await mount({ ranges: 'cr1_/ranges.json', host: 'canvas' }).props().ownRangesPending;

        check('canvas has no organisation to fetch from: said by name, nothing fetched', canvasNamed.notLoaded === 'cr1_/ranges.json');

        const fiscalCalls = [];
        const fiscalNamed = mount({ ranges: 'cr1_/fiscal.json', presets: '', webApiCalls: fiscalCalls, fiscalStart: '2022-04-01T10:59:00Z', userOffset: -300 });

        check(
            'a web resource holding a fiscal range reads the organisation once it is known to — April here',
            (await fiscalNamed.props().fiscalPending) === 3 && fiscalCalls.length === 1,
            `${fiscalCalls.length} reads`,
        );

        const inlineCalls = [];

        mount({ ranges: '[{"label":"FY","preset":"thisFiscalYear"}]', presets: '', webApiCalls: inlineCalls });
        check('an inline fiscal range reads the organisation as a fiscal token does', inlineCalls.length === 1);
    } finally {
        global.fetch = realFetch;
    }

    disposeAll();
    report();
})().catch((error) => {
    check('the asynchronous checks ran', false, error && error.stack);
    report();
});

function report() {
    const failed = results.filter((result) => !result.ok);

    for (const result of results) {
        const detail = result.detail ? `  — ${result.detail}` : '';

        console.log(`  ${result.ok ? 'ok  ' : 'FAIL'}  ${result.label}${detail}`);
    }

    console.log(
        failed.length > 0
            ? `\n  ${failed.length} of ${results.length} failed\n`
            : `\n  ${results.length} passed — the control's own decisions only; see SPEC.md for what a real form still has to confirm\n`,
    );

    process.exit(failed.length > 0 ? 1 : 0);
}
