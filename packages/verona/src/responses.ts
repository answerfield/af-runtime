import type { JsonValue, ResponseSet, ResponseValue } from '@answerfield/bundle';

/** Response in the IQB format (`@iqbspecs/response`, schema 2.0); coding fields stay unset, coding is ours. */
export interface IqbResponse {
    id: string;
    status: 'UNSET' | 'DISPLAYED' | 'VALUE_CHANGED';
    value: IqbValue;
}

export type IqbValue = string | number | boolean | null | (string | null)[] | (number | null)[] | (boolean | null)[];

/** How far the unit was seen or answered (Verona `presentationProgress` / `responseProgress`). */
export type Progress = 'none' | 'some' | 'complete';

/** Responses of an item as IQB responses, one per response variable. */
export function toIqbResponses(set: ResponseSet): IqbResponse[] {
    return Object.entries(set.variables).map(([id, r]) => ({ id: iqbId(id), status: status(r), value: toIqbValue(r.value) }));
}

function status(r: ResponseValue): IqbResponse['status'] {
    return r.changed ? 'VALUE_CHANGED' : r.displayed ? 'DISPLAYED' : 'UNSET';
}

/** IQB ids allow `[0-9a-zA-Z_]` only; AF names are identifiers, anything else is replaced. */
export function iqbId(name: string): string {
    return name.replace(/[^0-9a-zA-Z_]/g, '_');
}

/**
 * IQB values are scalars or homogeneous lists of scalars. Lists of numbers and fractions ("1/3") become lists of
 * text; everything structured (points, intervals, nested lists, content values) becomes JSON text.
 */
export function toIqbValue(value: JsonValue): IqbValue {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value) && value.every(v => v === null || typeof v !== 'object')) {
        const kinds = new Set(value.filter(v => v !== null).map(v => typeof v));
        if (kinds.size <= 1) return value as IqbValue;
        if (!kinds.has('boolean')) return value.map(v => (v === null ? null : String(v)));
    }
    return JSON.stringify(value);
}

/** Response progress: none, some or all variables changed; complete without variables (instruction pages). */
export function responseProgress(set: ResponseSet): Progress {
    const all = Object.values(set.variables);
    const changed = all.filter(r => r.changed).length;
    return changed === all.length ? 'complete' : changed === 0 ? 'none' : 'some';
}

/** Presentation progress from the pages seen so far. */
export function presentationProgress(seen: number, pageCount: number): Progress {
    return seen === 0 ? 'none' : seen >= pageCount ? 'complete' : 'some';
}
