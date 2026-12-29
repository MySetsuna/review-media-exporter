import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist');
const ZIP_PATH = resolve(ROOT, 'dist.zip');

// Explicit DAG order for the content-script IIFE bundle.
// Every module listed here runs inside its own function scope to avoid name collisions.
const CONTENT_BUNDLE_MODULES = [
  'src/shared/constants.js',
  'src/shared/media-utils.js',
  'src/adapters/base-adapter.js',
  'src/adapters/amazon-adapter.js',
  'src/adapters/aliexpress-adapter.js',
  'src/adapters/registry.js',
  'src/content/content-script.js',
];

const STATIC_COPY_PATHS = [
  'manifest.json',
  '_locales',
  'assets',
  'src/shared',
  'src/adapters',
  'src/background',
  'src/popup',
];

function normalizePosix(p) {
  return p.split('\\').join('/');
}

function resolveRelativeModule(fromRelPath, specifier) {
  const fromDir = posix.dirname(normalizePosix(fromRelPath));
  return posix.normalize(posix.join(fromDir, specifier));
}

/**
 * Strip JS comments and string/template literals for safe static inspection.
 */
function stripCommentsAndStrings(code) {
  let out = '';
  let i = 0;
  let lastNonWs = '';

  const isRegexStart = (prev) =>
    !prev || '=(,[!&|?:;{}~^+-*/%<>'.includes(prev);

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '/' && isRegexStart(lastNonWs)) {
      let inClass = false;
      out += ' ';
      i += 1;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === '[') {
          inClass = true;
        } else if (code[i] === ']') {
          inClass = false;
        } else if (code[i] === '/' && !inClass) {
          i += 1;
          while (i < code.length && /[a-z]/i.test(code[i])) i += 1;
          break;
        }
        i += 1;
      }
      lastNonWs = ')';
      continue;
    }
    if (ch === '\'' || ch === '"' || ch === '`') {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < code.length) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i += 1;
          break;
        }
        if (code[i] === '\n') out += '\n';
        i += 1;
      }
      lastNonWs = ')';
      continue;
    }
    out += ch;
    if (!/\s/.test(ch)) {
      lastNonWs = ch;
    }
    i += 1;
  }
  return out;
}

/**
 * Convert a constrained ES module into a scoped factory body using __require / __exports.
 * Only supports explicit top-level static imports and named exports used in this repo;
 * throws on unsupported syntax so broken bundles never ship silently.
 */
function transformModuleToFactory(relPath, source) {
  const exportsList = [];
  let code = source.replace(/\r\n/g, '\n');

  // Transform static named imports: import { a, b as c } from './x.js';
  code = code.replace(
    /^import\s+\{([\s\S]*?)\}\s+from\s+['"]([^'"]+)['"]\s*;?\s*$/gm,
    (_match, namesRaw, specifier) => {
      const resolved = resolveRelativeModule(relPath, specifier);
      if (!CONTENT_BUNDLE_MODULES.includes(resolved)) {
        throw new Error(
          `[build] Module "${relPath}" imports "${resolved}" which is missing from CONTENT_BUNDLE_MODULES`
        );
      }
      const bindings = namesRaw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const asMatch = part.match(/^(\w+)\s+as\s+(\w+)$/);
          return asMatch ? `${asMatch[1]}: ${asMatch[2]}` : part;
        });
      return `const { ${bindings.join(', ')} } = __require('${resolved}');`;
    }
  );

  // Transform side-effect-only relative imports just in case: import './x.js';
  code = code.replace(
    /^import\s+['"]([^'"]+)['"]\s*;?\s*$/gm,
    (_match, specifier) => {
      const resolved = resolveRelativeModule(relPath, specifier);
      if (!CONTENT_BUNDLE_MODULES.includes(resolved)) {
        throw new Error(
          `[build] Module "${relPath}" imports "${resolved}" which is missing from CONTENT_BUNDLE_MODULES`
        );
      }
      return `__require('${resolved}');`;
    }
  );

  // Transform export const/let/var NAME = ...
  code = code.replace(
    /^export\s+(const|let|var)\s+([A-Za-z_$][\w$]*)\b/gm,
    (_match, keyword, name) => {
      exportsList.push([name, name]);
      return `${keyword} ${name}`;
    }
  );

  // Transform export [async] function NAME(
  code = code.replace(
    /^export\s+(async\s+)?function\s+([A-Za-z_$][\w$]*)\b/gm,
    (_match, asyncKw, name) => {
      exportsList.push([name, name]);
      return `${asyncKw || ''}function ${name}`;
    }
  );

  // Transform export class NAME
  code = code.replace(
    /^export\s+class\s+([A-Za-z_$][\w$]*)\b/gm,
    (_match, name) => {
      exportsList.push([name, name]);
      return `class ${name}`;
    }
  );

  // Transform export { a, b as c };
  code = code.replace(/^export\s+\{([\s\S]*?)\}\s*;?\s*$/gm, (_match, namesRaw) => {
    namesRaw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach((part) => {
        const asMatch = part.match(/^(\w+)\s+as\s+(\w+)$/);
        if (asMatch) {
          exportsList.push([asMatch[1], asMatch[2]]);
        } else {
          exportsList.push([part, part]);
        }
      });
    return '';
  });

  // Verify no unsupported import/export keywords remain in actual code
  const stripped = stripCommentsAndStrings(code);
  if (/(^|[^\w$])export\s/.test(stripped)) {
    throw new Error(`[build] Unsupported "export" syntax remained in "${relPath}"`);
  }
  if (/(^|[^\w$])import(\s|\()/.test(stripped)) {
    throw new Error(`[build] Unsupported "import" syntax remained in "${relPath}"`);
  }

  const exportAssignments = exportsList
    .map(([localName, exportName]) => `  __exports.${exportName} = ${localName};`)
    .join('\n');

  const indented = code
    .split('\n')
    .map((line) => (line.length > 0 ? `  ${line}` : ''))
    .join('\n');

  return [
    `__modules['${relPath}'] = function (__exports, __require) {`,
    indented,
    exportAssignments ? `\n${exportAssignments}` : '',
    `};`,
  ].join('\n');
}

function buildContentBundle() {
  const factories = CONTENT_BUNDLE_MODULES.map((relPath) => {
    const absPath = resolve(ROOT, relPath);
    if (!existsSync(absPath)) {
      throw new Error(`[build] Missing bundle source file: ${relPath}`);
    }
    const source = readFileSync(absPath, 'utf8');
    return transformModuleToFactory(relPath, source);
  });

  const entry = CONTENT_BUNDLE_MODULES[CONTENT_BUNDLE_MODULES.length - 1];
  const bundle = [
    '// Generated by scripts/build.mjs. Do not edit directly.',
    '(() => {',
    '  const __modules = Object.create(null);',
    '  const __cache = Object.create(null);',
    '  function __require(id) {',
    '    if (__cache[id]) return __cache[id].exports;',
    '    const factory = __modules[id];',
    '    if (!factory) throw new Error("Missing bundled module: " + id);',
    '    const mod = { exports: {} };',
    '    __cache[id] = mod;',
    '    factory(mod.exports, __require);',
    '    return mod.exports;',
    '  }',
    '',
    factories.join('\n\n'),
    '',
    `  __require('${entry}');`,
    '})();',
    '',
  ].join('\n');

  const outPath = resolve(DIST, 'content-bundle.js');
  writeFileSync(outPath, bundle, 'utf8');
  return outPath;
}

function validateBuild(bundlePath) {
  // 1. Node syntax check
  execFileSync(process.execPath, ['--check', bundlePath], { stdio: 'inherit' });

  // 2. Ensure bundle has zero ESM leakage or chrome.runtime.getURL usage
  const bundleText = readFileSync(bundlePath, 'utf8');
  const strippedBundle = stripCommentsAndStrings(bundleText);
  if (/(^|[^\w$])(import|export)(\s|\()/.test(strippedBundle)) {
    throw new Error('[validate] dist/content-bundle.js still contains import/export keywords');
  }
  if (bundleText.includes('chrome.runtime.getURL')) {
    throw new Error('[validate] dist/content-bundle.js must not reference chrome.runtime.getURL');
  }

  // 3. Manifest compliance checks
  const manifestPath = resolve(DIST, 'manifest.json');
  const manifestRaw = readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(manifestRaw);

  if (manifest.manifest_version !== 3) {
    throw new Error('[validate] manifest_version must be 3');
  }
  if (manifestRaw.includes('<all_urls>')) {
    throw new Error('[validate] manifest.json must not contain <all_urls>');
  }
  if (manifest.web_accessible_resources) {
    throw new Error('[validate] manifest.json must not declare web_accessible_resources');
  }
  if (manifest.content_scripts) {
    throw new Error('[validate] manifest.json must not declare static content_scripts');
  }
  if (manifest.host_permissions?.length) {
    throw new Error('[validate] manifest.json must not declare host_permissions in v0.2');
  }

  const allowedPermissions = new Set(['activeTab', 'downloads', 'scripting', 'storage']);
  for (const perm of manifest.permissions || []) {
    if (!allowedPermissions.has(perm)) {
      throw new Error(`[validate] Unexpected permission in manifest.json: ${perm}`);
    }
  }

  const requiredIconSizes = ['16', '32', '48', '128'];
  for (const size of requiredIconSizes) {
    const iconRel = manifest.icons?.[size];
    if (!iconRel) {
      throw new Error(`[validate] Missing icons["${size}"] in manifest.json`);
    }
    if (!existsSync(resolve(DIST, iconRel))) {
      throw new Error(`[validate] Missing icon file in dist/: ${iconRel}`);
    }
  }

  if (manifest.default_locale !== 'en') {
    throw new Error('[validate] default_locale should be "en"');
  }
  for (const locale of ['en', 'zh_CN']) {
    const msgPath = resolve(DIST, '_locales', locale, 'messages.json');
    if (!existsSync(msgPath)) {
      throw new Error(`[validate] Missing locale file: _locales/${locale}/messages.json`);
    }
    JSON.parse(readFileSync(msgPath, 'utf8'));
  }

  // Verify background SW and popup exist
  if (!existsSync(resolve(DIST, manifest.background.service_worker))) {
    throw new Error('[validate] Missing service_worker file in dist/');
  }
  if (!existsSync(resolve(DIST, manifest.action.default_popup))) {
    throw new Error('[validate] Missing default_popup file in dist/');
  }
}

// Pure-Node ZIP writer (DEFLATE with forward-slash paths for CWS compatibility)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, baseDir = dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      files.push(...collectFiles(full, baseDir));
    } else {
      files.push({
        full,
        name: normalizePosix(relative(baseDir, full)),
      });
    }
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
}

function createZip(sourceDir, outFile) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawData = readFileSync(file.full);
    const compressed = deflateRawSync(rawData, { level: 9 });
    const checksum = crc32(rawData);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10); // time
    localHeader.writeUInt16LE(0x5421, 12); // deterministic date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const zipBuf = Buffer.concat([...localParts, centralBuf, eocd]);
  writeFileSync(outFile, zipBuf);
  return { fileCount: files.length, bytes: zipBuf.length };
}

function main() {
  const shouldPack = process.argv.includes('--pack');

  // Ensure icons exist before copying
  const icon128 = resolve(ROOT, 'assets/icons/icon-128.png');
  if (!existsSync(icon128)) {
    execFileSync(process.execPath, [resolve(__dirname, 'generate-icons.mjs')], {
      stdio: 'inherit',
    });
  }

  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  for (const relPath of STATIC_COPY_PATHS) {
    const src = resolve(ROOT, relPath);
    const dest = resolve(DIST, relPath);
    cpSync(src, dest, { recursive: true });
  }

  const bundlePath = buildContentBundle();
  validateBuild(bundlePath);

  const bundleSize = statSync(bundlePath).size;
  console.log(`[build] Success: dist/content-bundle.js (${bundleSize} bytes)`);

  if (shouldPack) {
    const { fileCount, bytes } = createZip(DIST, ZIP_PATH);
    console.log(`[pack] Success: dist.zip (${fileCount} files, ${bytes} bytes)`);
  }
}

main();
