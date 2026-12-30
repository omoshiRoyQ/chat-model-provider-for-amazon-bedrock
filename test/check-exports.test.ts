import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error Pure JS check script without a separate declaration file.
import { checkExports } from '../scripts/check-exports.mjs';

const tempDirs: string[] = [];

function createFixture(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'check-exports-'));
    tempDirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
        const full = join(dir, rel);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, content, 'utf8');
    }
    return dir;
}

afterEach(() => {
    while (tempDirs.length > 0) {
        rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
});

describe('check-exports', () => {
    it('reports unused value exports while allowing entry points, types, and cross-file references', () => {
        const root = createFixture({
            'src/extension.ts': `
                import { usedFn, usedConst as aliased, type UnusedType } from './lib';
                import * as ns from './ns';
                import cjs = require('./helper.cjs');
                export function activate() {
                    const t: UnusedType = usedFn() + aliased + ns.kept + cjs.ok;
                    return t;
                }
                export function deactivate() {}
            `,
            'src/lib.ts': `
                export type UnusedType = string;
                export interface UnusedInterface { id: string; }
                export function usedFn() { return internalOnly(); }
                export const usedConst = 'ok';
                export function internalOnly() { return 'x'; }
                export const deadConst = 1;
            `,
            'src/ns.ts': `
                export const kept = 'a';
                export const dropped = 'b';
            `,
            'src/helper.cjs': `
                function ok() { return 'ok'; }
                function orphan() { return 'no'; }
                module.exports = { ok, orphan };
            `,
            'src/dyn.mjs': `
                export async function loaded() { return 1; }
                export const unusedDyn = 2;
            `,
            'scripts/tool.mts': `
                export async function run() {
                    return import('../src/dyn.mjs').then(({ loaded }) => loaded());
                }
            `,
        });

        const result = checkExports(root);
        expect(result.unused).toEqual([
            { file: 'src/dyn.mjs', line: 3, name: 'unusedDyn' },
            { file: 'src/helper.cjs', line: 4, name: 'orphan' },
            { file: 'src/lib.ts', line: 6, name: 'internalOnly' },
            { file: 'src/lib.ts', line: 7, name: 'deadConst' },
            { file: 'src/ns.ts', line: 3, name: 'dropped' },
        ]);
    });

    it('handles regex literals containing quotes, comments, strings, and typeof import queries without hiding unused exports', () => {
        const root = createFixture({
            'src/patterns.ts': `
                // export const commentedOut = 1;
                const s = "export const insideString = 2;";
                const r1 = /doesn't match/i;
                const r2 = text => text.replace(/\`/g, '').replace(/[&<>"']/g, '');
                export function stillChecked() { return s + String(r1) + r2(''); }
                export function actuallyUsed() { return 1; }
            `,
            'test/patterns.test.ts': `
                import { actuallyUsed } from '../src/patterns';
                type Mod = typeof import('../src/patterns');
                const fake = "import('../src/patterns')";
                export const x: Mod | number = actuallyUsed() + fake.length;
            `,
        });

        const result = checkExports(root);
        expect(result.unused).toEqual([
            { file: 'src/patterns.ts', line: 6, name: 'stillChecked' },
        ]);
    });

    it('counts re-exports and rejects unused re-exported aliases', () => {
        const root = createFixture({
            'src/origin.ts': `
                export const a = 1;
                export const b = 2;
            `,
            'src/reexport.ts': `
                export { a as renamedA, b } from './origin';
            `,
            'test/reexport.test.ts': `
                import { renamedA } from '../src/reexport';
                console.log(renamedA);
            `,
        });

        const result = checkExports(root);
        expect(result.unused).toEqual([
            { file: 'src/reexport.ts', line: 2, name: 'b' },
        ]);
    });
});
