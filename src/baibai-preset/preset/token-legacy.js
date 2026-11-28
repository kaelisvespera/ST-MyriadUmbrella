import * as hostInstruct from '@sillytavern/scripts/instruct-mode';
import * as hostCharacterMacros from '@sillytavern/scripts/macros/definitions/env-macros';
import { getStringHash } from '@sillytavern/scripts/utils';
import * as hostVariables from '@sillytavern/scripts/variables';
import { createPresetTokenCharacterFields } from './token-card.js';

const cardOrder = [
    'charPrompt', 'mesExamplesRaw', 'description', 'personality', 'persona', 'scenario',
    'charInstruction', 'version', 'charDepthPrompt', 'creatorNotes', 'firstMessage', 'alternateGreetings',
];

function replaceNamedMacros(text, values) {
    for (const [name, value] of Object.entries(values)) {
        text = text.replace(new RegExp(`{{${name}}}`, 'gi'), () =>
            typeof value === 'function' ? value() : String(value ?? ''));
    }
    return text;
}

function parseChoices(text) {
    return text.includes('::') ? text.split('::') : text.replace(/\\,/g, '##�COMMA�##').split(',')
        .map(choice => choice.trim().replaceAll('##�COMMA�##', ','));
}

export function createLegacyPresetTokenEvaluator(context, { seedrandom, moment, estimateDice }) {
    const { chat, state, system, settings, now } = context;
    const variables = hostVariables.createMacroVariables(context.variables);
    const variableMacros = hostVariables.getVariableMacros(variables);

    return function evaluate(text, { name1Override, name2Override, replaceCharacterCard = true } = {}) {
        const names = { ...context.names };
        if (name1Override != null) names.user = name1Override;
        if (name2Override != null) names.char = name2Override;
        if (name1Override != null || name2Override != null) {
            if (settings.isGroup) {
                names.notChar = [...settings.groupNames.filter(name => name !== names.char), names.user].join(', ');
            } else {
                names.notChar = names.user;
                names.groupNotMuted = names.group = names.char;
            }
        }

        // The legacy evaluator resolves the card fields eagerly, before applying the text's own macros.
        const character = {};
        if (replaceCharacterCard) {
            const fields = createPresetTokenCharacterFields(context, evaluate);
            for (const key of cardOrder) {
                if (Object.hasOwn(fields, key)) character[key] = fields[key];
            }
        }

        const rawText = text;
        const angleNames = { user: names.user, bot: names.char, char: names.char, charifnotgroup: names.group, group: names.group };
        for (const [name, value] of Object.entries(angleNames)) {
            text = text.replace(new RegExp(`<${name}>`, 'gi'), () => value ?? '');
        }
        text = text.replace(/{{roll[ : ]([^}]+)}}/gi, (_, formula) => estimateDice(formula.trim()));
        const instructMacros = hostInstruct.getInstructMacros?.({ charPrompt: character.charPrompt }, settings) ?? [];
        for (const { regex, replace } of [...instructMacros, ...variableMacros]) text = text.replace(regex, replace);
        text = text.replace(/{{newline}}/gi, '\n')
            .replace(/(?:\r?\n)*{{trim}}(?:\r?\n)*/gi, '')
            .replace(/{{noop}}/gi, '')
            .replace(/{{input}}/gi, () => state.input ?? '');

        if (replaceCharacterCard) {
            text = replaceNamedMacros(text, {
                charPrompt: character.charPrompt,
                charInstruction: character.charInstruction,
                charJailbreak: character.charInstruction,
                description: character.description,
                personality: character.personality,
                scenario: character.scenario,
                persona: character.persona,
                mesExamplesRaw: character.mesExamplesRaw,
                charVersion: character.version,
                char_version: character.version,
                charDepthPrompt: character.charDepthPrompt,
                creatorNotes: character.creatorNotes,
                mesExamples: () => hostCharacterMacros.getMacroMessageExamples?.({
                    character, names, settings, system,
                    functions: { substitute: (text, options) => evaluate(text, { ...options, replaceCharacterCard: false }) },
                }) ?? '',
            });
        }

        text = replaceNamedMacros(text, {
            user: names.user, char: names.char, group: names.group, charIfNotGroup: names.group,
            groupNotMuted: names.groupNotMuted, notChar: names.notChar, model: system.model,
            lastGenerationType: state.lastGenerationType, isMobile: state.isMobile,
            maxPrompt: system.maxPrompt, maxPromptTokens: system.maxPrompt,
            maxContext: system.maxContext, maxContextTokens: system.maxContext,
            maxResponse: system.maxResponse, maxResponseTokens: system.maxResponse,
            lastMessage: chat.lastMessage, lastMessageId: chat.lastMessageId, lastUserMessage: chat.lastUserMessage,
            lastCharMessage: chat.lastCharMessage, firstIncludedMessageId: chat.firstIncludedMessageId,
            firstDisplayedMessageId: chat.firstDisplayedMessageId, lastSwipeId: chat.lastSwipeId,
            currentSwipeId: chat.currentSwipeId, allChatRange: chat.allChatRange,
        });

        return text.replace(/{{reverse:(.+?)}}/gi, (_, value) => Array.from(value).reverse().join(''))
            .replace(/{{\/\/[\s\S]*?}}/g, '')
            .replace(/{{time}}/gi, () => moment(now).format('LT'))
            .replace(/{{date}}/gi, () => moment(now).format('LL'))
            .replace(/{{weekday}}/gi, () => moment(now).format('dddd'))
            .replace(/{{isotime}}/gi, () => moment(now).format('HH:mm'))
            .replace(/{{isodate}}/gi, () => moment(now).format('YYYY-MM-DD'))
            .replace(/{{datetimeformat +([^}]*)}}/gi, (_, format) => moment(now).format(format))
            .replace(/{{idle_duration}}/gi, () => chat.idleDuration ?? '')
            .replace(/{{time_UTC([-+]\d+)}}/gi, (_, offset) => moment(now).utc().utcOffset(Number(offset)).format('LT'))
            .replace(/{{outlet::(.+?)}}/gi, (_, key) => context.extensionPrompts?.[`customWIOutlet_${key.trim()}`]?.value ?? '')
            .replace(/{{timeDiff::(.*?)::(.*?)}}/gi, (_, left, right) => moment.duration(moment(left).diff(moment(right))).humanize(true))
            .replace(/{{banned "(.*)"}}/gi, '')
            .replace(/{{random\s?::?([^}]+)}}/gi, (_, list, offset) => {
                const choices = parseChoices(list);
                return choices[getStringHash(list, offset) % choices.length];
            })
            .replace(/{{pick\s?::?([^}]+)}}/gi, (_, list, offset) => {
                const choices = parseChoices(list);
                const seed = getStringHash(`${chat.idHash}-${getStringHash(rawText)}-${offset}`);
                return choices[Math.floor(seedrandom(seed)() * choices.length)];
            });
    };
}
