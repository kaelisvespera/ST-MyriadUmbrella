import * as host from '@sillytavern/script';

const cardFields = {
    charPrompt: 'system',
    charInstruction: 'jailbreak',
    description: 'description',
    personality: 'personality',
    scenario: 'scenario',
    persona: 'persona',
    mesExamplesRaw: 'mesExamples',
    version: 'version',
    charDepthPrompt: 'charDepthPrompt',
    creatorNotes: 'creatorNotes',
    firstMessage: 'firstMessage',
    alternateGreetings: 'alternateGreetings',
};

export function createPresetTokenCharacterFields(context, evaluate) {
    if (!context.character || typeof host.createCharacterCardFields !== 'function') return {};

    const source = { groupCards: context.character.groupCards ?? null };
    for (const [macroName, fieldName] of Object.entries(cardFields)) {
        source[fieldName] = context.character[macroName] ?? (fieldName === 'alternateGreetings' ? [] : '');
    }

    // Supplying both captured group data and a replacer keeps the native helpers out of the live macro path.
    const fields = host.createCharacterCardFields(source, (text, name1Override, name2Override) => {
        if (typeof text !== 'string' || !text) return text;
        let result = evaluate(text, { name1Override, name2Override, replaceCharacterCard: false });
        if (context.settings?.collapse_newlines) result = result.replace(/\n+/g, '\n');
        return result.replace(/\r/g, '');
    });

    const character = {};
    for (const [macroName, fieldName] of Object.entries(cardFields)) {
        Object.defineProperty(character, macroName, { enumerable: true, get: () => fields[fieldName] });
    }
    return character;
}
