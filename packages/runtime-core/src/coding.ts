import { isCodingFile, type Bundle, type CodingFile, type CodingItem, type CodingResult, type Judgments, type ManualQuestion, type ResponseSet, type VariableCode } from '@answerfield/bundle';
import { EvalError, Rational, evaluate, evaluateCondition, fromJson, type Env, type Value } from '@answerfield/expr';
import { message } from './instance.js';

/** Coding functions over response variables (`meta` expressions), by name. */
const META: Readonly<Record<string, (vars: string[], responses: ResponseSet, result: CodingResult) => Value>> = {
    changed: ([name], responses) => responses.variables[name]?.changed ?? false,
    displayed: ([name], responses) => responses.variables[name]?.displayed ?? false,
    sum_score: (vars, _, result) => vars.reduce((sum, v) => sum.add(Rational.of(result.variables[v]?.score ?? 0)), Rational.of(0))
};

/** Names of the coding functions over response variables, as they appear in `meta` expressions of a bundle. */
export const META_FUNCTIONS: readonly string[] = Object.keys(META);

/**
 * Coding of an item from a bundle or a separate coding file; undefined if the item has no coding. Throws for a bundle
 * whose coding is separate, and if the responses belong to another version of the item than the coding.
 */
function codingOf(source: Bundle | CodingFile, responses: ResponseSet): CodingItem | undefined {
    let coding: CodingItem | undefined;
    if (isCodingFile(source)) {
        coding = source.items.find(i => i.name === responses.item);
    } else {
        if (source.coding === 'separate') {
            throw new Error('Die Kodierung dieses Bundles liegt in einer eigenen Kodierdatei; mit ihr kodieren.');
        }
        const item = source.items.find(i => i.name === responses.item);
        const def = source.codings.find(c => c.item === responses.item);
        coding = item && def && {
            name: item.name, hash: item.hash ?? '', variables: item.variables, rules: def.rules, scores: def.scores,
            ...(item.params ? { params: item.params } : {})
        };
    }
    if (coding?.hash && responses.hash && coding.hash !== responses.hash) {
        throw new Error(`Antworten und Kodierung von '${responses.item}' gehören zu verschiedenen Fassungen der Aufgabe.`);
    }
    return coding;
}

/**
 * Built-in coder: applies the coding of a bundle or of a separate coding file to an item's responses.
 * Codes apply only to changed responses (first matching case, otherwise code 0); unchanged ones get a missing code,
 * `omitted` if displayed, otherwise `not_reached`. If the result depends on `manual(…)` questions without a
 * judgment, the rule stays open (`pending`). Evaluation errors are reported per rule (`error`).
 */
export function codeResponses(source: Bundle | CodingFile, responses: ResponseSet, judgments: Judgments = {}): CodingResult {
    const coding = codingOf(source, responses);
    const result: CodingResult = { item: responses.item, variables: {}, scores: {} };
    if (!coding) return result;

    const types = new Map(coding.variables.map(v => [v.id, v.type]));
    // Version parameters: coding computes with the same numbers the item showed
    const params = new Map((coding.params ?? []).map(p => [p.name, fromJson(responses.params?.[p.name] ?? p.default, p.type)]));
    const value = (name: string): Value => {
        if (params.has(name)) return params.get(name)!;
        const response = responses.variables[name];
        const type = types.get(name);
        if (!type) throw new EvalError(`'${name}' ist keine Antwort`);
        return response ? fromJson(response.value, type) : null;
    };
    const derived = new Map<string, Value>();
    const env: Env = {
        lookup: name => derived.has(name) ? derived.get(name)! : value(name),
        meta: (fn, vars) => {
            if (!Object.hasOwn(META, fn)) throw new EvalError(`Unbekannte Kodierfunktion '${fn}'`);
            return META[fn](vars, responses, result);
        },
        judge: q => judgments[q.id]
    };

    for (const rule of coding.rules) {
        const sources = (rule.answers ?? [rule.variable]).map(v => responses.variables[v]);
        const changed = sources.some(r => r?.changed);
        const displayed = sources.some(r => r?.displayed);
        let code: VariableCode = changed ? { code: 0, label: 'falsch', score: 0 } : { missing: displayed ? 'omitted' : 'not_reached' };
        if (changed) {
            try {
                // Open cases (manual questions without judgment) take precedence: a later match counts only once they are judged.
                const pending = new Map<string, ManualQuestion>();
                for (const c of rule.cases) {
                    const truth = evaluateCondition(c.when, env, q => pending.set(q.id, q));
                    if (truth === false || truth === 'open') continue;
                    code = { code: c.code, ...(c.label !== undefined ? { label: c.label } : {}), score: c.score ?? 0 };
                    break;
                }
                if (pending.size > 0) code = { pending: [...pending.values()] };
            } catch (e) {
                code = { error: message(e) };
            }
        }
        result.variables[rule.variable] = code;
    }
    for (const score of coding.scores) {
        try {
            const v = evaluate(score.value, env);
            derived.set(score.name, v);
            result.scores[score.name] = v instanceof Rational ? v.toNumber() : 0;
        } catch {
            result.scores[score.name] = 0;
        }
    }
    return result;
}
