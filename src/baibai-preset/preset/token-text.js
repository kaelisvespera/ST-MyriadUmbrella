import { getStringHash } from '@sillytavern/scripts/utils';
import * as hostVariables from '@sillytavern/scripts/variables';
import { getHost } from '../../host.js';

const variableMacros = new Set([
    'setvar', 'addvar', 'incvar', 'decvar', 'getvar', 'hasvar', 'deletevar', 'setvarkey', 'getvarkey',
    'setglobalvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'getglobalvar', 'hasglobalvar',
    'deleteglobalvar', 'setglobalvarkey', 'getglobalvarkey',
]);
const nameAndWhitespaceMacros = new Set(['user', 'char', 'group', 'charifnotgroup', 'newline', 'space', 'trim', 'noop', '//']);
const trimMacro = /(?:\r?\n)*{{trim}}(?:\r?\n)*/gi;

export function createPresetTokenTextEvaluator() {
    let evaluate;
    return text => {
        if (!text.includes('{{')) return text;
        evaluate ??= createMacroEvaluator();
        return evaluate(text);
    };
}

function createMacroEvaluator() {
    const { macros } = getHost();
    if (!macros?.captureContext) return text => text;

    const context = macros.captureContext();
    if (context.engine === 'legacy') {
        const variables = hostVariables.createMacroVariables(context.variables);
        const operations = hostVariables.getVariableMacros(variables);
        const { user, char, group } = context.names;
        const names = { user, char, group, charifnotgroup: group };
        return text => {
            for (const { regex, replace } of operations) text = text.replace(regex, replace);
            return text.replace(/{{(user|char|group|charifnotgroup)}}/gi, (_, name) => names[name.toLowerCase()] ?? '')
                .replace(/{{\/\/[\s\S]*?}}/g, '')
                .replace(/{{newline}}/gi, '\n')
                .replace(trimMacro, '')
                .replace(/{{noop}}/gi, '')
                .replace(/{{random\s?::?([^}]+)}}/gi, (_, list, offset) => {
                    const choices = list.includes('::')
                        ? list.split('::')
                        : list.replace(/\\,/g, '##�COMMA�##').split(',')
                            .map(choice => choice.trim().replaceAll('##�COMMA�##', ','));
                    return choices[getStringHash(list, offset) % choices.length];
                });
        };
    }

    const { parser, cstWalker, registry, engine, envBuilder } = macros;
    const trimContent = engine.trimScopedContent.bind(engine);

    return function evaluate(text) {
        if (!text.includes('{{')) return text;
        const env = envBuilder.buildFromContext({ content: text, replaceCharacterCard: false }, context);
        function evaluateDocument(input) {
            if (!input.includes('{{')) return input;
            const { cst } = parser.parseDocument(input);
            return cst?.children
                ? cstWalker.evaluateDocument({ text: input, contextOffset: 0, cst, env, trimContent, resolveMacro })
                : input;
        }
        function resolveMacro(call) {
            const { definition } = call;
            const name = call.name.toLowerCase();
            const literal = '{{' + call.rawInner + '}}';
            if (!definition || definition.source?.isExtension) return literal;
            try {
                if (name === 'if') {
                    // Keep recursion on this resolver even inside the native conditional handler.
                    return definition.handler({ unnamedArgs: call.args, flags: call.flags, resolve: evaluateDocument, trimContent });
                }
                const primaryName = definition.aliasOf ?? name;
                if (primaryName === 'random') {
                    // The native pick handler uses the same candidate parsing with a stable sample.
                    const pick = registry.getMacro('pick');
                    return pick && !pick.source?.isExtension
                        ? registry.executeMacro({ ...call, name: 'pick' }, { defOverride: pick })
                        : literal;
                }
                if (variableMacros.has(primaryName) || nameAndWhitespaceMacros.has(primaryName)) {
                    return registry.executeMacro(call, { defOverride: definition });
                }
            } catch {
                // Like the host, leave malformed macro calls in the text.
            }
            return literal;
        }
        return evaluateDocument(text).replace(trimMacro, '');
    };
}

export function evaluatePresetTokenFields(value, evaluate) {
    if (typeof value === 'string') return evaluate(value);
    if (Array.isArray(value)) return value.map(item => evaluatePresetTokenFields(item, evaluate));
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [
            evaluate(key), evaluatePresetTokenFields(item, evaluate),
        ]));
    }
    return value;
}
