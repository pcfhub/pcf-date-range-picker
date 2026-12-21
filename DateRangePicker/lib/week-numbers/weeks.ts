/*
 * _template/variants/lib/week-numbers — week numbers a control counts itself
 *
 * SHARED. Copied into a control as <Control>/lib/week-numbers/ and kept
 * current by `node ../_template/scripts/sync-rig.mjs --into .`. Edit the
 * template's copy and sync, never this one: an edited copy stops syncing.
 * Written for pcf-date-range-picker 0.5.0, whose 0.4.9 probe measured what it
 * rests on (21 December 2026).
 */

/**
 * **Why not `context.formatting.getWeekOfYear`.** Learn calls it "the ISO week
 * number". Asked on a model-driven form for 23 days either side of four year
 * boundaries, it answered .NET's `GetWeekOfYear(date, FirstFullWeek, Sunday)`
 * on all 23 — ISO on 8, and the user's own `calendarWeekRule` (0, beside a
 * Sunday `firstDayOfWeek`) on none. It reads the date's local day. The
 * platform's own date picker (Fluent v9's `Calendar`) shows no week numbers,
 * so there is no number on the form for a control's to agree with. Count them
 * here, by a scheme somebody can name.
 */

/** Sunday is 0, matching `UserSettings.dateFormattingInfo.firstDayOfWeek`. */
export type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * .NET's `CalendarWeekRule`, as `dateFormattingInfo.calendarWeekRule` hands it
 * over: 0 FirstDay, 1 FirstFullWeek, 2 FirstFourDayWeek.
 */
export type WeekRule = 0 | 1 | 2;

/** The day weeks start on, and which week is the year's first. */
export interface WeekScheme {
    firstDay: WeekDay;
    rule: WeekRule;
}

/** ISO 8601: Monday weeks, week 1 the first with four days in the year. */
export const ISO_WEEKS: WeekScheme = { firstDay: 1, rule: 2 };

/**
 * The user's own scheme off `dateFormattingInfo`, or `null` when the host
 * publishes neither member in range — canvas, the hub's demo — so the caller
 * chooses the fallback rather than this guessing one. Measured on a form: an
 * English (1033) user has `calendarWeekRule` 0 and `firstDayOfWeek` 0.
 */
export function userWeekScheme(info: unknown): WeekScheme | null {
    const source = (info ?? {}) as { firstDayOfWeek?: unknown; calendarWeekRule?: unknown };
    const first = source.firstDayOfWeek;
    const rule = source.calendarWeekRule;

    if (typeof first !== 'number' || !Number.isInteger(first) || first < 0 || first > 6) {
        return null;
    }

    if (rule !== 0 && rule !== 1 && rule !== 2) {
        return null;
    }

    return { firstDay: first as WeekDay, rule };
}

/** A day `days` later at local midnight, from local components. */
function addDays(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** A day as one number, immune to DST: subtracting two never comes out an hour short. */
function dayNumber(date: Date): number {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

function weekStart(date: Date, firstDay: WeekDay): Date {
    return addDays(date, -((date.getDay() - firstDay + 7) % 7));
}

/**
 * The number of the week `date` falls in — a whole week to one number, never
 * split across two years. The rule decides which year a week belongs to, and
 * every day of it takes that year:
 *
 *   - **0, FirstDay**: the week holding 1 January is week 1, its December days
 *     included.
 *   - **1, FirstFullWeek**: the first week wholly inside the year is week 1;
 *     the days before it are the last week of the year before.
 *   - **2, FirstFourDayWeek**: the week holding 4 January is week 1. With
 *     Monday weeks, ISO 8601.
 *
 * .NET's `GetWeekOfYear` differs under 0 and 2 at the year's edge: it counts
 * inside the date's own calendar year, so 31 December is never week 1 and one
 * week can carry two numbers. A calendar row is one week and shows one number.
 * Under 1 the two agree, which is why this reproduces the platform's measured
 * answers with `{ firstDay: 0, rule: 1 }`.
 */
export function weekNumber(date: Date, scheme: WeekScheme): number {
    const start = weekStart(date, scheme.firstDay);
    const year = scheme.rule === 0
        ? addDays(start, 6).getFullYear()
        : scheme.rule === 1
            ? start.getFullYear()
            : addDays(start, 3).getFullYear();
    const first = weekStart(new Date(year, 0, scheme.rule === 0 ? 1 : scheme.rule === 1 ? 7 : 4), scheme.firstDay);

    return Math.round((dayNumber(start) - dayNumber(first)) / 7) + 1;
}

/**
 * The number a calendar row shows. A row starts on the locale's first day,
 * which the scheme's need not be: under ISO a Sunday-first row is Sunday in
 * one week and Monday to Saturday in the next. It takes the number of its day
 * four along from the scheme's first — ISO's Thursday — which always lies in
 * the week holding most of the row; where the row *is* a week, it is simply in
 * it. `row` is the row's seven days, in order.
 */
export function rowWeekNumber(row: Date[], scheme: WeekScheme): number {
    const marker = (scheme.firstDay + 3) % 7;
    const day = row.find((date) => date.getDay() === marker) ?? row[0];

    return weekNumber(day, scheme);
}
