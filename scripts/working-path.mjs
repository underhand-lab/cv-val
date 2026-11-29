import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const branch = git('branch', '--show-current');

if (!branch) {
  console.log(`working/detached-${git('rev-parse', 'HEAD')}.md`);
} else {
  // Keep branch paths distinct on case-insensitive filesystems.
  const encoded = Array.from(Buffer.from(branch), byte => {
    const character = String.fromCharCode(byte);
    return /[a-z0-9._-]/.test(character)
      ? character
      : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');
  const filename = encoded.length <= 220
    ? `branch-${encoded}`
    : `long-${createHash('sha256').update(branch).digest('hex')}`;
  console.log(`working/${filename}.md`);
}
