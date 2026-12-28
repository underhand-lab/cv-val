export const definitions = {
    'Setting.Open': ['[appearance|package|plugins|module|overlays]', 'settings.title'],
    'Setting.Font': ['<font>', 'settings.font'],
    'Setting.Theme': ['<light|dark>', 'settings.themeMode'],
    'Setting.Language': ['<ko|en>', 'settings.language'],
    'Analysis.Open': ['[<target> <model>]', 'navigation.newAnalysis'],
    Save: ['', 'navigation.save'],
    'Save.Pipeline': ['', 'pipeline.save'],
    Load: ['[<path>]', 'navigation.load'],
    'Wedge.Add': ['[<frame> [<memo>]]', 'playback.addEvent'],
    'Wedge.Memo': ['<frame> <memo>', 'playback.saveMemo'],
    'Wedge.Remove': ['<frame>', 'common.remove'],
    'Module.Add': ['<module>', 'common.addTool'],
    'Module.Import': ['', 'settings.registerModule'],
    'Module.Restore': ['<module>', 'settings.restoreModule'],
    'Module.Remove': ['<module>', 'common.remove'],
} as const;

export type Command = {
    'Setting.Open': [section?: string];
    'Setting.Font': [font: string];
    'Setting.Theme': [mode: string];
    'Setting.Language': [language: string];
    'Analysis.Open': [target?: string, model?: string];
    Save: [];
    'Save.Pipeline': [];
    Load: [path?: string, file?: File];
    'Wedge.Add': [frame?: number, memo?: string];
    'Wedge.Memo': [frame: number, memo: string];
    'Wedge.Remove': [frame: number];
    'Module.Add': [id: string, placement?: 'default' | 'last'];
    'Module.Import': [];
    'Module.Restore': [id: string];
    'Module.Remove': [id: string];
};

export type CommandRequest = { [K in keyof Command]: [K, ...Command[K]] }[keyof Command];

export class CommandError extends Error {
    constructor(readonly code: string, readonly detail?: string) {
        super(code);
    }
}

const names = Object.keys(definitions) as (keyof Command)[];
const arities: Record<keyof Command, readonly number[]> = {
    'Setting.Open': [0, 1], 'Setting.Font': [1], 'Setting.Theme': [1], 'Setting.Language': [1],
    'Analysis.Open': [0, 2], Save: [0], 'Save.Pipeline': [0], Load: [0, 1],
    'Wedge.Add': [0, 1, 2], 'Wedge.Memo': [2], 'Wedge.Remove': [1],
    'Module.Add': [1], 'Module.Import': [0], 'Module.Restore': [1], 'Module.Remove': [1],
};

function tokenize(input: string): string[] {
    const args: string[] = [];
    const token = /"((?:[^"\\]|\\["\\]|\\(?!["\\]))*)"|([^\s"]+)/gy;
    while (input.trimStart()) {
        input = input.trimStart();
        token.lastIndex = 0;
        const match = token.exec(input);
        if (!match || (input[token.lastIndex] && !/\s/.test(input[token.lastIndex]))) {
            throw new CommandError('syntax');
        }
        args.push(match[1]?.replace(/\\(["\\])/g, '$1') ?? match[2]);
        input = input.slice(token.lastIndex);
    }
    return args;
}

export function looksLikeCommand(query: string): boolean {
    const head = /^[^\s=]+/.exec(query.trim())?.[0] ?? '';
    return names.some(name => name.toLowerCase() === head.toLowerCase())
        || /^[a-z]+\.[a-z]/i.test(head) || query.includes('=');
}

export function parseCommand(input: string): CommandRequest {
    const value = input.trim();
    const quick = value.startsWith('>');
    const match = /^([^\s=]+)([\s\S]*)$/.exec(value);
    const name = quick ? 'Module.Add' : names.find(id => id.toLowerCase() === match?.[1].toLowerCase());
    if (!name) throw new CommandError('unknown', match?.[1]);
    let tail = quick ? value.slice(1).trim() : (match?.[2] ?? '').trim();
    if (tail.startsWith('=')) {
        if (name !== 'Setting.Font' && name !== 'Load') throw new CommandError('syntax');
        tail = tail.slice(1).trim();
        if (!tail) throw new CommandError('syntax');
    }
    let args = tokenize(tail);
    if (quick && args.length > 1 && !tail.startsWith('"')) args = [tail];
    if (!arities[name].includes(args.length) || args.some(arg => !arg.trim())) {
        throw new CommandError('usage', [name, definitions[name][0]].filter(Boolean).join(' '));
    }
    switch (name) {
        case 'Wedge.Add':
        case 'Wedge.Memo':
        case 'Wedge.Remove': {
            if (!args.length) return ['Wedge.Add'];
            const frame = Number(args[0]);
            if (!/^\d+$/.test(args[0]) || !Number.isSafeInteger(frame) || frame < 1) throw new CommandError('frame');
            if (name === 'Wedge.Memo') return [name, frame, args[1]];
            if (name === 'Wedge.Remove') return [name, frame];
            return [name, frame, args[1]];
        }
        case 'Module.Add': return [name, args[0], quick ? 'last' : 'default'];
        case 'Setting.Open':
        case 'Load': return [name, args[0]];
        case 'Analysis.Open': return [name, args[0], args[1]];
        case 'Setting.Font':
        case 'Setting.Theme':
        case 'Setting.Language':
        case 'Module.Restore':
        case 'Module.Remove': return [name, args[0]];
        default: return [name];
    }
}

export function resolveModule(id: string, options: readonly { id: string; name: string }[]): string {
    const term = id.trim().toLowerCase();
    const exact = options.find(option => option.id.toLowerCase() === term);
    if (exact) return exact.id;
    const matches = options.filter(option =>
        [option.id, option.name].some(value => value.toLowerCase().includes(term)));
    if (matches.length === 1) return matches[0].id;
    throw new CommandError(matches.length ? 'moduleChoices' : 'moduleMissing',
        matches.length ? matches.map(option => option.id).join(', ') : id);
}
