import { droll, moment, seedrandom } from '@sillytavern/lib';
import { getHost } from '../../host.js';
import { createPresetTokenCharacterFields } from './token-card.js';
import { createLegacyPresetTokenEvaluator } from './token-legacy.js';

const supportedMacros = new Set([
    'setvar', 'addvar', 'incvar', 'decvar', 'getvar', 'hasvar', 'deletevar', 'setvarkey', 'getvarkey',
    'setglobalvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'getglobalvar', 'hasglobalvar',
    'deleteglobalvar', 'setglobalvarkey', 'getglobalvarkey',
    'user', 'char', 'group', 'charifnotgroup', 'groupnotmuted', 'notchar',
    'space', 'newline', 'trim', 'noop', '//', 'reverse', 'pick', 'original',
    'input', 'model', 'ismobile', 'hasextension', 'lastgenerationtype', 'maxprompt', 'maxcontext', 'maxresponse',
    'time', 'date', 'weekday', 'isotime', 'isodate', 'datetimeformat', 'idleduration', 'timediff',
    'lastmessage', 'lastmessageid', 'lastusermessage', 'lastcharmessage', 'firstincludedmessageid',
    'firstdisplayedmessageid', 'lastswipeid', 'currentswipeid', 'allchatrange', 'outlet',
    'chardescription', 'charpersonality', 'charscenario', 'persona', 'charprompt', 'charinstruction',
    'charcreatornotes', 'chardepthprompt', 'charfirstmessage', 'charversion', 'mesexamples', 'mesexamplesraw',
    'systemprompt', 'defaultsystemprompt', 'exampleseparator', 'chatstart',
    'instructstorystringprefix', 'instructstorystringsuffix', 'instructuserprefix', 'instructusersuffix',
    'instructassistantprefix', 'instructassistantsuffix', 'instructsystemprefix', 'instructsystemsuffix',
    'instructfirstassistantprefix', 'instructlastassistantprefix', 'instructfirstuserprefix', 'instructlastuserprefix',
    'instructstop', 'instructuserfiller', 'instructsysteminstructionprefix',
]);
const legacyNames = { user: 'user', bot: 'char', char: 'char', group: 'group', charifnotgroup: 'charIfNotGroup' };
const legacyNamePattern = /<(USER|BOT|CHAR|GROUP|CHARIFNOTGROUP)>/gi;
const macroTextPattern = /{{|\\[{}]|<(?:USER|BOT|CHAR|GROUP|CHARIFNOTGROUP)>/i;
const trimMacro = /(?:\r?\n)*{{trim}}(?:\r?\n)*/gi;

export function createPresetTokenTextEvaluator() {
    let evaluate;
    return text => {
        if (!macroTextPattern.test(text)) return text;
        evaluate ??= createMacroEvaluator();
        return evaluate(text);
    };
}

function estimateDice(formula = '') {
    const notation = /^\d+$/.test(formula) ? '1d' + formula : formula;
    // Use a representative result without rolling live dice or running per-die work.
    const result = droll.parse(notation);
    return result && Number.isFinite(result.avgResult) ? String(Math.round(result.avgResult)) : '';
}

function createMacroEvaluator() {
    const { macros } = getHost();
    if (!macros?.captureContext) return text => text;

    const context = macros.captureContext();
    if (context.engine === 'legacy') {
        return createLegacyPresetTokenEvaluator(context, { seedrandom, moment, estimateDice });
    }

    const { parser, cstWalker, registry, engine, envBuilder } = macros;
    const trimContent = engine.trimScopedContent.bind(engine);

    return function evaluate(text, options = {}) {
        if (!macroTextPattern.test(text)) return text;
        const env = envBuilder.buildFromContext({ ...options, content: text, replaceCharacterCard: false }, context);
        // Native snapshot getters that expand card templates must stay on this resolver.
        env.functions.substitute = evaluate;
        if (options.replaceCharacterCard !== false) {
            env.character = createPresetTokenCharacterFields(context, evaluate);
        }

        function evaluateDocument(input, contextOffset = 0) {
            const prepared = input
                .replace(/{{time_(UTC[+-]\d+)}}/gi, '{{time::$1}}')
                .replace(legacyNamePattern, (_, name) => '{{' + legacyNames[name.toLowerCase()] + '}}');
            const cst = prepared.includes('{{') ? parser.parseDocument(prepared).cst : null;
            const resolved = cst?.children
                ? cstWalker.evaluateDocument({ text: prepared, contextOffset, cst, env, trimContent, resolveMacro })
                : prepared;
            return resolved.replace(/\\([{}])/g, '$1').replace(trimMacro, '');
        }

        function resolveMacro(call) {
            const { definition } = call;
            const literal = '{{' + call.rawInner + '}}';
            if (!definition || definition.source?.isExtension) return literal;
            const name = (definition.aliasOf ?? call.name).toLowerCase();

            try {
                if (name === 'if') {
                    return definition.handler({
                        unnamedArgs: call.args,
                        flags: call.flags,
                        resolve: (nested, { offsetDelta = 0 } = {}) => evaluateDocument(nested, call.globalOffset + offsetDelta),
                        trimContent,
                    });
                }
                if (name === 'random') {
                    // The native pick handler uses the same candidate parsing with a stable sample.
                    const pick = registry.getMacro('pick');
                    return pick && !pick.source?.isExtension
                        ? registry.executeMacro({ ...call, name: 'pick' }, { defOverride: pick })
                        : literal;
                }
                if (name === 'roll') return estimateDice(call.args[0]);
                if (name === 'else' || (name === 'banned' && call.args.length)) return '';
                if (name === 'original' && !env.functions.original) return literal;
                if (supportedMacros.has(name)) {
                    return registry.executeMacro(call, { defOverride: definition });
                }
            } catch {
                // Leave malformed macro calls in the text, matching the host's recovery.
            }
            return literal;
        }

        return evaluateDocument(text);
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
