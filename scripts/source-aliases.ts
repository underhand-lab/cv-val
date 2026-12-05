import path from 'node:path';
import config from '../tsconfig.json';

export function sourceAliases(root: string, target: 'renderer' | 'main') {
  const aliases = Object.entries(config.compilerOptions.paths)
    .filter(([name]) => name.endsWith('/*'))
    .map(([name, [directory]]) => [name.slice(0, -2), path.resolve(root, directory.slice(0, -2))]);
  return Object.fromEntries(aliases.filter(([name]) =>
    target === 'renderer' || name.startsWith('@backend/') || name === '@shared'));
}
