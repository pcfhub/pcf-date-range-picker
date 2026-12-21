/*
 * 0.4.9 — a probe build, not a release. It asks the form what 0.5.0's week
 * numbers rest on (SPEC.md, "0.5.0 — what must be measured first") and is
 * deleted, with its two lines in index.ts, before the first line of 0.5.0 is
 * written.
 *
 * Passive: one object logged once. Active: `window.__pcfDateRangeProbe`,
 * refreshed every pass so it always holds the current context. Every call
 * returns its answer as well as logging it, so a session driving the form can
 * read it straight back.
 */

import { IInputs } from './generated/ManifestTypes';

const VERSION = '0.4.9';

let logged = false;

/** Days either side of four year boundaries, picked so ISO, US and the user's rule disagree somewhere. */
const DAYS: [number, number, number][] = [
    [2020, 12, 31], [2021, 1, 1], [2021, 1, 3], [2021, 1, 4],
    [2024, 12, 29], [2024, 12, 30], [2025, 1, 1], [2025, 1, 5], [2025, 1, 6],
    [2025, 12, 28], [2025, 12, 29], [2026, 1, 1], [2026, 1, 4], [2026, 1, 5],
    [2026, 12, 27], [2026, 12, 28], [2026, 12, 31], [2027, 1, 1], [2027, 1, 2], [2027, 1, 3], [2027, 1, 4],
    [2027, 1, 10], [2027, 1, 11],
];

/** ISO 8601: weeks start Monday, and week 1 holds the year's first Thursday. */
function isoWeek(y: number, m: number, d: number): number {
    const date = new Date(Date.UTC(y, m - 1, d));
    const day = (date.getUTCDay() + 6) % 7;

    date.setUTCDate(date.getUTCDate() - day + 3);

    const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
    const firstDay = (firstThursday.getUTCDay() + 6) % 7;

    firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDay + 3);

    return 1 + Math.round((date.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

/**
 * .NET's `Calendar.GetWeekOfYear(date, rule, firstDayOfWeek)`: counted within
 * the date's own calendar year, so late December is never week 1.
 */
function dotnetWeek(y: number, m: number, d: number, rule: number, first: number): number {
    const jan1 = new Date(Date.UTC(y, 0, 1));
    const dayOfYear = Math.round((Date.UTC(y, m - 1, d) - jan1.getTime()) / 86_400_000);
    const lead = (jan1.getUTCDay() - first + 7) % 7;

    if (rule === 0) {
        return Math.floor((dayOfYear + lead) / 7) + 1;
    }

    const daysInFirst = 7 - lead;
    const firstWeekCounts = rule === 1 ? lead === 0 : daysInFirst >= 4;
    const offset = firstWeekCounts ? lead : lead - 7;
    const week = Math.floor((dayOfYear + offset) / 7) + 1;

    return week > 0 ? week : dotnetWeek(y - 1, 12, 31, rule, first);
}

function fault(error: unknown): Record<string, unknown> {
    return { threw: true, error: String(error), name: (error as Error)?.name };
}

export function probe(context: ComponentFramework.Context<IInputs>): void {
    try {
        install(context);
    } catch (error) {
        console.log(`[DateRangePicker probe ${VERSION}] failed to install`, error);
    }
}

function install(context: ComponentFramework.Context<IInputs>): void {
    const info = (context.userSettings.dateFormattingInfo ?? {}) as unknown as Record<string, unknown>;
    const formatting = context.formatting as unknown as Record<string, unknown>;
    const page = (context as unknown as { page?: Record<string, unknown> }).page;

    const settings = (): Record<string, unknown> => ({
        version: VERSION,
        getWeekOfYear: typeof formatting.getWeekOfYear,
        calendarWeekRule: info.calendarWeekRule,
        firstDayOfWeek: info.firstDayOfWeek,
        shortestDayNames: info.shortestDayNames,
        dateFormattingInfoKeys: Object.keys(info).sort(),
        languageId: context.userSettings.languageId,
        browserLanguage: navigator.language,
        browserOffsetNow: new Date().getTimezoneOffset(),
        userOffsetNow: safe(() => context.userSettings.getTimeZoneOffsetMinutes(new Date())),
        pageGetClientUrl: typeof page?.getClientUrl,
        clientUrl: typeof page?.getClientUrl === 'function' ? safe(() => (page.getClientUrl as () => string)()) : 'absent',
        formFactor: safe(() => context.client.getFormFactor()),
        client: safe(() => context.client.getClient()),
    });

    /** P1, P2: the platform's week number beside ISO and the user's own rule, for every day in DAYS. */
    const weeks = (): Record<string, unknown> => {
        const call = formatting.getWeekOfYear as ((value: Date) => unknown) | undefined;
        const rule = typeof info.calendarWeekRule === 'number' ? info.calendarWeekRule : -1;
        const first = typeof info.firstDayOfWeek === 'number' ? info.firstDayOfWeek : -1;
        const rows = DAYS.map(([y, m, d]) => {
            const ask = (value: Date): unknown => {
                if (typeof call !== 'function') {
                    return 'absent';
                }

                try {
                    return call.call(context.formatting, value);
                } catch (error) {
                    return fault(error);
                }
            };
            const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

            return {
                day,
                weekday: new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'short' }),
                localMidnight: ask(new Date(y, m - 1, d)),
                localNoon: ask(new Date(y, m - 1, d, 12)),
                localLate: ask(new Date(y, m - 1, d, 23, 30)),
                utcMidnight: ask(new Date(Date.UTC(y, m - 1, d))),
                iso: isoWeek(y, m, d),
                dotnetUser: rule >= 0 && first >= 0 ? dotnetWeek(y, m, d, rule, first) : 'no settings',
                dotnetIsoRule: dotnetWeek(y, m, d, 2, 1),
            };
        });

        const agree = (key: 'iso' | 'dotnetUser' | 'dotnetIsoRule'): number =>
            rows.filter((r) => r.localNoon === r[key]).length;

        return {
            version: VERSION,
            calendarWeekRule: info.calendarWeekRule,
            firstDayOfWeek: info.firstDayOfWeek,
            rows,
            noonAgreesWith: { iso: agree('iso'), dotnetUser: agree('dotnetUser'), dotnetIsoRule: agree('dotnetIsoRule'), of: rows.length },
            midnightEqualsNoon: rows.every((r) => r.localMidnight === r.localNoon),
            lateEqualsNoon: rows.every((r) => r.localLate === r.localNoon),
            utcMidnightEqualsNoon: rows.every((r) => r.utcMidnight === r.localNoon),
            oddValues: rows.filter((r) => typeof r.localNoon !== 'number').map((r) => ({ day: r.day, value: r.localNoon })),
        };
    };

    const target = window as unknown as { __pcfDateRangeProbe: unknown };

    target.__pcfDateRangeProbe = {
        version: VERSION,
        settings: (): Record<string, unknown> => {
            const s = settings();

            console.log(JSON.stringify(s, null, 2));

            return s;
        },
        weeks: (): Record<string, unknown> => {
            const w = weeks();

            console.log(JSON.stringify(w, null, 2));

            return w;
        },
    };

    if (!logged) {
        logged = true;
        console.log(`[DateRangePicker probe ${VERSION}]`, JSON.stringify(settings(), null, 2));
    }
}

function safe<T>(read: () => T): T | Record<string, unknown> {
    try {
        return read();
    } catch (error) {
        return fault(error);
    }
}
