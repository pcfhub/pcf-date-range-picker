/**
 * Ranges of your own: quick ranges a maker names, beside the built-in tokens.
 *
 * The `ranges` property holds a JSON list — inline, or in a web resource it
 * names (`lib/config-source`: a model-driven form refuses a static value over
 * 100 characters, so a list of any length lives in a web resource there). Each
 * entry is one of three shapes:
 *
 *   { "label": "Year-end freeze", "from": "2026-12-14", "to": "2027-01-04" }
 *   { "label": "This sprint", "from": "2026-01-05", "every": 14 }
 *   { "label": "Fortnight", "preset": "last14" }
 *
 * A **fixed** range is two days. A **repeating** one is a run of periods,
 * `every` days long, the first starting on `from`: it resolves to the period
 * holding today, or the one `offset` periods away (`-1` is the last sprint).
 * A **relabelled** one is a built-in token under the maker's own words.
 *
 * `label` is text, or an object of texts keyed by language code (`"1033"`,
 * `"1031"`) — the user's language where it is there, English (`1033`) where
 * that is, and otherwise the lowest code. Not "the first written": a JSON
 * object's integer-like keys come back in numeric order, whatever order the
 * maker wrote them in.
 *
 * Like the built-in tokens, a bad entry costs that entry and not the list: it
 * is left out and counted, and the control says how many were.
 */

import { addDays, CalendarLocale, isFiscal, parsePresets, Preset, resolvePreset } from './calendar';
import { dayNumber, fromInputValue } from './range';
import { SourceLoad } from './lib/config-source/load';

/** At most this many: a rail is a column of buttons, and twenty is already a long one. */
export const MAX_OWN_RANGES = 20;

/** A period of at most two years, which catches a typo of a few zeros. */
export const MAX_EVERY_DAYS = 731;

export type Label = string | Record<string, string>;

export type OwnRange =
    | { kind: 'fixed'; key: string; label: Label; start: Date; end: Date }
    | { kind: 'every'; key: string; label: Label; from: Date; every: number; offset: number }
    | { kind: 'preset'; key: string; label: Label; preset: Preset };

export interface OwnRanges {
    ranges: OwnRange[];
    /** Entries left out — malformed, or past `MAX_OWN_RANGES`. */
    skipped: number;
    /** The text was not a JSON list at all. */
    unreadable: boolean;
}

export const NO_OWN_RANGES: OwnRanges = { ranges: [], skipped: 0, unreadable: false };

/** Whether the property holds the list itself rather than a web resource's name. */
export function isInlineRanges(text: string): boolean {
    return text.startsWith('[') || text.startsWith('{');
}

function labelOf(value: unknown): Label | null {
    if (typeof value === 'string') {
        return value.trim() === '' ? null : value.trim();
    }

    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        const texts: Record<string, string> = {};

        for (const [language, text] of Object.entries(value as Record<string, unknown>)) {
            if (typeof text === 'string' && text.trim() !== '') {
                texts[language.trim()] = text.trim();
            }
        }

        return Object.keys(texts).length > 0 ? texts : null;
    }

    return null;
}

/** A `yyyy-mm-dd` day, built from local components — never `new Date(text)`, which reads it as UTC. */
function dayOf(value: unknown): Date | null {
    return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? fromInputValue(value.trim()) : null;
}

function entryOf(value: unknown, index: number): OwnRange | null {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }

    const entry = value as Record<string, unknown>;
    const label = labelOf(entry.label);
    const key = `own${index}`;

    if (label === null) {
        return null;
    }

    if ('preset' in entry) {
        const presets = typeof entry.preset === 'string' ? parsePresets(entry.preset) : [];

        return presets.length === 1 && !('from' in entry) && !('every' in entry)
            ? { kind: 'preset', key, label, preset: presets[0] }
            : null;
    }

    const from = dayOf(entry.from);

    if (from === null) {
        return null;
    }

    if ('every' in entry) {
        const every = entry.every;
        const offset = entry.offset ?? 0;

        if (
            'to' in entry
            || typeof every !== 'number' || !Number.isInteger(every) || every < 1 || every > MAX_EVERY_DAYS
            || typeof offset !== 'number' || !Number.isInteger(offset) || Math.abs(offset) > 1000
        ) {
            return null;
        }

        return { kind: 'every', key, label, from, every, offset };
    }

    const to = dayOf(entry.to);

    if (to === null || dayNumber(to) < dayNumber(from)) {
        return null;
    }

    return { kind: 'fixed', key, label, start: from, end: to };
}

/**
 * The maker's list, read. Never throws: text that is not JSON, or JSON that is
 * not a list (one object alone is taken as a list of one), is `unreadable`; an
 * entry that is not one of the three shapes is skipped and counted.
 */
export function parseOwnRanges(text: string | null): OwnRanges {
    if (text === null || text.trim() === '') {
        return NO_OWN_RANGES;
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(text);
    } catch {
        return { ranges: [], skipped: 0, unreadable: true };
    }

    const list = Array.isArray(parsed) ? parsed : parsed !== null && typeof parsed === 'object' ? [parsed] : null;

    if (list === null) {
        return { ranges: [], skipped: 0, unreadable: true };
    }

    const ranges: OwnRange[] = [];
    let skipped = 0;

    list.forEach((value, index) => {
        const range = entryOf(value, index);

        if (range === null || ranges.length >= MAX_OWN_RANGES) {
            skipped += 1;
        } else {
            ranges.push(range);
        }
    });

    return { ranges, skipped, unreadable: false };
}

/** The label in the user's language, else English, else the lowest language code — see the header. */
export function labelFor(label: Label, languageId: number | string | undefined): string {
    if (typeof label === 'string') {
        return label;
    }

    const own = languageId === undefined ? undefined : label[String(languageId)];

    return own ?? label['1033'] ?? Object.values(label)[0];
}

/** Whether a range waits on the organisation's fiscal start, as a fiscal token does. */
export function ownIsFiscal(range: OwnRange): boolean {
    return range.kind === 'preset' && isFiscal(range.preset);
}

/**
 * The pair a range means, relative to `today`.
 *
 * A repeating range counts whole periods from `from` — forwards or back, so a
 * `from` in the future still has a period holding today — and takes the one
 * holding today, moved by `offset`. Inclusive of both ends, as every quick
 * range is: a fourteen-day sprint is the start day and the thirteen after it.
 */
export function resolveOwnRange(
    range: OwnRange,
    today: Date,
    locale: CalendarLocale,
    fiscalMonth = 0,
): { start: Date; end: Date } {
    if (range.kind === 'fixed') {
        return { start: range.start, end: range.end };
    }

    if (range.kind === 'preset') {
        return resolvePreset(range.preset, today, locale, fiscalMonth);
    }

    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const elapsed = dayNumber(day) - dayNumber(range.from);
    const period = Math.floor(elapsed / range.every) + range.offset;
    const start = addDays(range.from, period * range.every);

    return { start, end: addDays(start, range.every - 1) };
}

/**
 * What a web resource's ranges came to: the list, or the name that could not
 * be loaded — not found, refused, offline, or a host with no organisation to
 * ask (canvas, the hub's demo), each of which leaves the built-in rail as it
 * is and says so once.
 */
export interface OwnRangesLoad {
    ranges: OwnRanges;
    notLoaded: string | null;
}

export function toOwnRangesLoad(load: SourceLoad): OwnRangesLoad {
    if (load.state === 'ready') {
        return { ranges: parseOwnRanges(load.text), notLoaded: null };
    }

    return { ranges: NO_OWN_RANGES, notLoaded: load.state === 'none' ? null : load.name };
}
