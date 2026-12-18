#!/usr/bin/env bun
/**
 * Verificação de i18n (roda no CI):
 *  1. todos os idiomas têm exatamente as mesmas chaves e os mesmos {placeholders};
 *  2. toda chave usada em t('...') existe;
 *  3. nenhuma chave fica sem uso;
 *  4. nenhum texto literal visível em JSX (texto entre tags e atributos placeholder/title/aria-label/alt).
 * Escape consciente: comentário `i18n-ignore` na linha.
 */
import { Glob } from 'bun';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dir, '../web/src');
const LOCALE_DIR = join(ROOT, 'i18n');
const BASE = 'pt-BR';
const errors: string[] = [];

const locales: Record<string, Record<string, string>> = {};
for await (const f of new Glob('*.json').scan(LOCALE_DIR)) locales[f.replace('.json', '')] = await Bun.file(join(LOCALE_DIR, f)).json();
const base = locales[BASE];
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

for (const [loc, dict] of Object.entries(locales)) {
  if (loc === BASE) continue;
  for (const k of Object.keys(base)) {
    if (!(k in dict)) errors.push(`[${loc}] chave faltando: ${k}`);
    else if (placeholders(base[k]) !== placeholders(dict[k])) errors.push(`[${loc}] placeholders diferentes em ${k}`);
    else if (!dict[k].trim()) errors.push(`[${loc}] tradução vazia: ${k}`);
  }
  for (const k of Object.keys(dict)) if (!(k in base)) errors.push(`[${loc}] chave sobrando: ${k}`);
}

const used = new Set<string>();
const usedPrefixes = new Set<string>();
const JSX_TEXT = />\s*([^<>{}`]*\p{L}[^<>{}`]*?)\s*</gu;
const ATTR = /\b(placeholder|title|aria-label|alt|label)="([^"]*\p{L}[^"]*)"/gu;

for await (const f of new Glob('**/*.{ts,tsx}').scan(ROOT)) {
  if (f.includes('.spec.') || f.startsWith('i18n/')) continue;
  const src = await Bun.file(join(ROOT, f)).text();
  for (const m of src.matchAll(/\bt\(\s*'([\w.-]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/\bt\(\s*`([\w.-]+)\.\$\{/g)) usedPrefixes.add(m[1] + '.');
  // Literal que bate exatamente com uma chave conta como uso (chaves tipadas como MessageKey em constantes).
  for (const m of src.matchAll(/'([a-z]+(?:\.[\w-]+)+)'/g)) if (m[1] in base) used.add(m[1]);
  if (!f.endsWith('.tsx')) continue;
  src.split('\n').forEach((line, i) => {
    if (line.includes('i18n-ignore') || /^\s*(\/\/|\*|import )/.test(line)) return;
    const where = `${relative(process.cwd(), join(ROOT, f))}:${i + 1}`;
    // Remove expressões {…} para enxergar texto antes/depois delas; ignora genéricos de TS (useState<…>(…)).
    let jsx = line;
    for (let k = 0; k < 3; k++) jsx = jsx.replace(/\{[^{}]*\}/g, ' ');
    jsx = jsx.replace(/\b[A-Za-z_]\w*<[^<>]*>\s*\(/g, ' ');
    // "=>" de arrow function não abre texto de JSX (ex.: () => Promise<void>).
    jsx = jsx.replace(/=>/g, ' ⇒ ');
    for (const m of jsx.matchAll(JSX_TEXT)) {
      const text = m[1].trim();
      if (/[=;&|]|=>|\)\s*$/.test(text) || /^[\p{P}\s\d·]+$/u.test(text)) continue; // código TS, não texto de UI
      errors.push(`${where} texto literal em JSX: "${text}"`);
    }
    for (const m of line.matchAll(ATTR)) errors.push(`${where} atributo ${m[1]} literal: "${m[2]}"`);
  });
}

for (const k of used) if (!(k in base)) errors.push(`chave usada mas inexistente em ${BASE}: ${k}`);
for (const p of usedPrefixes) if (!Object.keys(base).some((k) => k.startsWith(p))) errors.push(`prefixo dinâmico sem chaves: ${p}*`);
for (const k of Object.keys(base)) {
  if (!used.has(k) && ![...usedPrefixes].some((p) => k.startsWith(p))) errors.push(`chave sem uso: ${k}`);
}

const n = Object.keys(base).length;
if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  console.error(`\ni18n: ${errors.length} problema(s) em ${Object.keys(locales).length} idioma(s), ${n} chaves.`);
  process.exit(1);
}
console.log(`i18n ok: ${Object.keys(locales).length} idiomas, ${n} chaves, nenhum texto literal.`);
