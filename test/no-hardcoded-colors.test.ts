import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Garde-fou des thèmes : aucun composant ne fixe sa couleur en `#rrggbb` ou `#rgb`,
 * tout passe par les variables CSS ou `useTheme()`. Exception : `web/src/theme/` (palette, fournisseur).
 */
const ROOT = join(__dirname, '..', 'web', 'src');
// #rgb et #rrggbb, plus leurs formes avec alpha (#rgba, #rrggbbaa), qui sont aussi des couleurs en dur.
const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_])/;

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return name === 'theme' && dir === ROOT ? [] : walk(full);
    return full.endsWith('.tsx') ? [full] : [];
  });
}

function stripComments(src: string): string {
  // Les sauts de ligne des blocs de commentaire sont gardés : les numéros de ligne restent exacts.
  return src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, '')).replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

describe('aucune couleur codée en dur', () => {
  it('les composants web/src/**/*.tsx ne contiennent ni #rrggbb ni #rgb (hors web/src/theme/)', () => {
    const offenders = walk(ROOT).flatMap((f) =>
      stripComments(readFileSync(f, 'utf8'))
        .split('\n')
        .flatMap((line, i) => {
          const m = HEX.exec(line);
          return m ? [`${relative(ROOT, f).split(sep).join('/')}:${i + 1} ${m[0]}`] : [];
        }),
    );
    expect(offenders, `couleurs codées en dur : ${offenders.join(', ')}`).toEqual([]);
  });

  it('le motif reconnaît les deux formes et ignore les identifiants', () => {
    expect(HEX.test("color: '#4fd8ff'")).toBe(true);
    expect(HEX.test('fill="#fff"')).toBe(true);
    expect(HEX.test('stroke="#4fd8ff22"')).toBe(true);
    expect(HEX.test('href="#section"')).toBe(false);
    expect(HEX.test('#abcdefg')).toBe(false);
  });
});
