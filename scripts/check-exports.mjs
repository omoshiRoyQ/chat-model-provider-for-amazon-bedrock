// Pre-release check: every value exported from src/ (except extension entry points)
// must be referenced by at least one other file in src/, scripts/, or test/.
// Shared check script copied from a project template; keep copies identical across repos.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SOURCE_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];
const DEFAULT_ENTRY_EXPORTS = new Map([['src/extension.ts', new Set(['activate', 'deactivate'])]]);

function isCodeFile(name) {
    return SOURCE_EXTENSIONS.some((ext) => name.endsWith(ext)) && !/\.d\.(m|c)?ts$/.test(name);
}

function listFiles(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) return listFiles(full);
        return isCodeFile(entry.name) ? [full] : [];
    });
}

/**
 * Replaces comments and non-module string literal contents with spaces while preserving line breaks.
 * String literals immediately following `from`, `import`, `import(`, or `require(` keep their contents
 * so module specifiers remain intact without matching code snippets embedded inside ordinary strings.
 * Regex literals are skipped so quotes inside patterns such as `/doesn't/` or `` /`/g `` do not open strings.
 */
export function stripComments(text) {
    let out = '';
    const isModuleSpecifier = () => /(?:^|[^\w$])(?:from|import|import\s*\(|require\s*\()\s*$/.test(out.slice(-64));
    const canStartRegex = () => {
        const tail = out.slice(-64).trimEnd();
        if (!tail) return true;
        if (/[(\[{,;:!=&|?+\-*%^~<>]$/.test(tail)) return true;
        return /(?:^|[^\w$])(?:return|case|throw|typeof|void|delete|in|of|new|yield|await)$/.test(tail);
    };
    const scan = (i, inExpr) => {
        let depth = 0;
        while (i < text.length) {
            const c = text[i];
            if (c === '/' && text[i + 1] === '/') {
                while (i < text.length && text[i] !== '\n') {
                    out += ' ';
                    i++;
                }
                continue;
            }
            if (c === '/' && text[i + 1] === '*') {
                out += '  ';
                i += 2;
                while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
                    out += text[i] === '\n' ? '\n' : ' ';
                    i++;
                }
                if (i < text.length) {
                    out += '  ';
                    i += 2;
                }
                continue;
            }
            if (c === '/' && canStartRegex()) {
                out += '/';
                i++;
                let inClass = false;
                while (i < text.length && text[i] !== '\n') {
                    if (text[i] === '\\' && i + 1 < text.length) {
                        out += '  ';
                        i += 2;
                        continue;
                    }
                    if (text[i] === '[') inClass = true;
                    else if (text[i] === ']') inClass = false;
                    else if (text[i] === '/' && !inClass) {
                        out += '/';
                        i++;
                        while (i < text.length && /[a-z]/i.test(text[i])) {
                            out += text[i];
                            i++;
                        }
                        break;
                    }
                    out += ' ';
                    i++;
                }
                continue;
            }
            if (inExpr && c === '{') depth++;
            if (inExpr && c === '}') {
                out += c;
                i++;
                if (depth === 0) return i;
                depth--;
                continue;
            }
            if (c === '"' || c === "'" || c === '`') {
                const quote = c;
                const keep = quote !== '`' && isModuleSpecifier();
                out += c;
                i++;
                while (i < text.length && text[i] !== quote) {
                    if (text[i] === '\\' && i + 1 < text.length) {
                        out += keep ? text[i] + text[i + 1] : (text[i + 1] === '\n' ? ' \n' : '  ');
                        i += 2;
                        continue;
                    }
                    if (quote === '`' && text[i] === '$' && text[i + 1] === '{') {
                        out += '${';
                        i = scan(i + 2, true);
                        continue;
                    }
                    if (quote !== '`' && text[i] === '\n') {
                        out += '\n';
                        i++;
                        break;
                    }
                    out += keep || text[i] === '\n' ? text[i] : ' ';
                    i++;
                }
                if (i < text.length && text[i] === quote) {
                    out += text[i];
                    i++;
                }
                continue;
            }
            out += c;
            i++;
        }
        return i;
    };
    scan(0, false);
    return out;
}

function lineOf(text, index) {
    let line = 1;
    for (let i = 0; i < index; i++) {
        if (text[i] === '\n') line++;
    }
    return line;
}

/** Splits a brace list `{ a, b as c, type T }` into non-type `{ local, exported }` entries. */
function parseNamedSpecifiers(body) {
    const items = [];
    for (const raw of body.split(',')) {
        const entry = raw.trim();
        if (!entry || /^type\s+/.test(entry)) continue;
        const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(entry);
        if (m) items.push({ local: m[1], exported: m[2] ?? m[1] });
    }
    return items;
}

/** Resolves a relative module specifier to a known file path inside src/ (excluding self), or undefined if external. */
function resolveModule(fromFile, specifier, knownFiles) {
    if (!specifier.startsWith('.')) return undefined;
    const base = resolve(dirname(fromFile), specifier);
    const accept = (candidate) => (knownFiles.has(candidate) && candidate !== fromFile ? candidate : undefined);
    const exact = accept(base);
    if (exact) return exact;
    const withoutExt = base.replace(/\.(m|c)?[jt]s$/, '');
    for (const ext of SOURCE_EXTENSIONS) {
        const hit = accept(withoutExt + ext);
        if (hit) return hit;
    }
    for (const ext of SOURCE_EXTENSIONS) {
        const hit = accept(join(base, 'index' + ext));
        if (hit) return hit;
    }
    return undefined;
}

/** Extracts value exports (ignoring `export type` and `export interface`) from comment-stripped source. */
export function extractValueExports(stripped) {
    const exports = [];
    const seen = new Set();
    const add = (name, index) => {
        if (seen.has(name)) return;
        seen.add(name);
        exports.push({ name, line: lineOf(stripped, index) });
    };

    // Declaration exports: function, class, const/let/var, enum
    const declRe = /(?:^|[;\n])\s*export\s+(?:declare\s+)?(?:(?:async\s+)?function\s*\*?|(?:abstract\s+)?class|(?:const\s+)?enum|const|let|var)\s+([A-Za-z_$][\w$]*)\b/g;
    for (const m of stripped.matchAll(declRe)) {
        add(m[1], m.index + m[0].indexOf('export'));
    }

    // Default exports
    const defaultRe = /(?:^|[;\n])\s*export\s+default\b/g;
    for (const m of stripped.matchAll(defaultRe)) {
        add('default', m.index + m[0].indexOf('export'));
    }

    // Brace exports: `export { a, b as c }` and `export { a as b } from './mod'` (skip `export type { ... }`)
    const braceRe = /(?:^|[;\n])\s*export\s+(?!type\b)\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/g;
    for (const m of stripped.matchAll(braceRe)) {
        const exportIndex = m.index + m[0].indexOf('export');
        for (const item of parseNamedSpecifiers(m[1])) {
            add(item.exported, exportIndex);
        }
    }

    // Namespace re-export: `export * as ns from './mod'`
    const starAsRe = /(?:^|[;\n])\s*export\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*['"]([^'"]+)['"]/g;
    for (const m of stripped.matchAll(starAsRe)) {
        add(m[1], m.index + m[0].indexOf('export'));
    }

    // CommonJS: `module.exports = { a, b: c }`
    const cjsObjRe = /\bmodule\.exports\s*=\s*\{([^}]*)\}/g;
    for (const m of stripped.matchAll(cjsObjRe)) {
        for (const raw of m[1].split(',')) {
            const prop = /^\s*([A-Za-z_$][\w$]*)\s*(?::|$)/.exec(raw);
            if (prop) add(prop[1], m.index);
        }
    }

    return exports;
}

/** Records exports of target src/ files referenced by a consumer file (import, re-export, dynamic import, or require). */
function collectReferences(stripped, fromFile, knownFiles, usedByFile, wildcardUsedFiles) {
    const mark = (target, name) => {
        if (!usedByFile.has(target)) usedByFile.set(target, new Set());
        usedByFile.get(target).add(name);
    };
    const markNamespaceOrObject = (target, ident) => {
        const propRe = new RegExp(`\\b${ident}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, 'g');
        let matchedSpecific = false;
        for (const m of stripped.matchAll(propRe)) {
            mark(target, m[1]);
            matchedSpecific = true;
        }
        const destructRe = new RegExp(`\\{\\s*([^}]+?)\\s*\\}\\s*=\\s*${ident}\\b`, 'g');
        for (const m of stripped.matchAll(destructRe)) {
            for (const raw of m[1].split(',')) {
                const prop = /^\s*([A-Za-z_$][\w$]*)/.exec(raw);
                if (prop) {
                    mark(target, prop[1]);
                    matchedSpecific = true;
                }
            }
        }
        if (!matchedSpecific) wildcardUsedFiles.add(target);
    };

    // Static ESM imports (skip `import type`; disallow `;` or quotes inside clause to avoid crossing statements)
    const importRe = /(?:^|[;\n])\s*import\s+(?!type\b)([^;'"]+?)from\s*['"]([^'"]+)['"]/g;
    for (const m of stripped.matchAll(importRe)) {
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (!target) continue;
        const clause = m[1].trim();
        const named = /\{([^}]*)\}/.exec(clause);
        if (named) {
            for (const item of parseNamedSpecifiers(named[1])) mark(target, item.local);
        }
        const star = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause);
        if (star) markNamespaceOrObject(target, star[1]);
        const def = /^([A-Za-z_$][\w$]*)(?:\s*,|$)/.exec(clause);
        if (def) {
            mark(target, 'default');
            if (target.endsWith('.cjs')) markNamespaceOrObject(target, def[1]);
        }
    }

    // Re-exports: `export { a as b } from './mod'` and `export * [as ns] from './mod'`
    const reExportNamedRe = /(?:^|[;\n])\s*export\s+(?!type\b)\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
    for (const m of stripped.matchAll(reExportNamedRe)) {
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (!target) continue;
        for (const item of parseNamedSpecifiers(m[1])) mark(target, item.local);
    }
    const reExportStarRe = /(?:^|[;\n])\s*export\s+\*(?:\s+as\s+[A-Za-z_$][\w$]*)?\s+from\s*['"]([^'"]+)['"]/g;
    for (const m of stripped.matchAll(reExportStarRe)) {
        const target = resolveModule(fromFile, m[1], knownFiles);
        if (target) wildcardUsedFiles.add(target);
    }

    // TypeScript `import x = require('./mod')` and CommonJS `const x = require('./mod')` / `const { a } = require('./mod')`
    const tsImportReqRe = /\bimport\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of stripped.matchAll(tsImportReqRe)) {
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (target) markNamespaceOrObject(target, m[1]);
    }
    const cjsDestructReqRe = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of stripped.matchAll(cjsDestructReqRe)) {
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (!target) continue;
        for (const raw of m[1].split(',')) {
            const prop = /^\s*([A-Za-z_$][\w$]*)/.exec(raw);
            if (prop) mark(target, prop[1]);
        }
    }
    const cjsVarReqRe = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const m of stripped.matchAll(cjsVarReqRe)) {
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (target) markNamespaceOrObject(target, m[1]);
    }

    // Dynamic `import('./mod')` (skip TypeScript type queries `typeof import('./mod')`)
    const dynImportRe = /(\btypeof\s+)?\bimport\(\s*['"]([^'"]+)['"]\s*\)(?:\s*\.then\(\s*\(\s*\{([^}]*)\})?/g;
    for (const m of stripped.matchAll(dynImportRe)) {
        if (m[1]) continue;
        const target = resolveModule(fromFile, m[2], knownFiles);
        if (!target) continue;
        if (m[3]) {
            for (const raw of m[3].split(',')) {
                const prop = /^\s*([A-Za-z_$][\w$]*)/.exec(raw);
                if (prop) mark(target, prop[1]);
            }
        } else {
            wildcardUsedFiles.add(target);
        }
    }
}

/**
 * Checks all src/ files under rootDir for value exports that are never referenced by any other file
 * in src/, scripts/, or test/. Returns `{ unused, sourceFileCount, exportCount }`.
 */
export function checkExports(rootDir, options = {}) {
    const absRoot = resolve(rootDir);
    const entryExports = options.entryExports ?? DEFAULT_ENTRY_EXPORTS;
    const srcFiles = listFiles(join(absRoot, 'src'));
    const knownSrc = new Set(srcFiles);
    const consumerFiles = [
        ...srcFiles,
        ...listFiles(join(absRoot, 'scripts')),
        ...listFiles(join(absRoot, 'test')),
    ];

    const exportsByFile = new Map();
    const usedByFile = new Map();
    const wildcardUsedFiles = new Set();
    let exportCount = 0;

    for (const file of consumerFiles) {
        const stripped = stripComments(readFileSync(file, 'utf8'));
        if (knownSrc.has(file)) {
            const list = extractValueExports(stripped);
            exportsByFile.set(file, list);
            exportCount += list.length;
        }
        collectReferences(stripped, file, knownSrc, usedByFile, wildcardUsedFiles);
    }

    const unused = [];
    for (const file of srcFiles) {
        if (wildcardUsedFiles.has(file)) continue;
        const rel = relative(absRoot, file).replace(/\\/g, '/');
        const allowed = entryExports.get(rel);
        const used = usedByFile.get(file);
        for (const item of exportsByFile.get(file) ?? []) {
            if (allowed?.has(item.name) || used?.has(item.name)) continue;
            unused.push({ file: rel, line: item.line, name: item.name });
        }
    }
    unused.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.name.localeCompare(b.name));
    return { unused, sourceFileCount: srcFiles.length, exportCount };
}

function main() {
    const rootDir = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');
    const { unused, sourceFileCount, exportCount } = checkExports(rootDir);
    if (unused.length > 0) {
        console.error('Export check FAILED:');
        for (const item of unused) {
            console.error(`- ${item.file}:${item.line}: unused export "${item.name}"`);
        }
        process.exit(1);
    }
    console.log(`Export check passed (${sourceFileCount} source files, ${exportCount} value exports).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
