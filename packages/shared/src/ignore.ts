export const HARD_IGNORE_DIRS = new Set<string>([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  'coverage',
  'vendor',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.zerogravity',
  '.turbo',
  '.cache',
]);

export const HARD_IGNORE_FILES = new Set<string>([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'composer.lock',
]);

export const HARD_IGNORE_EXTENSIONS = new Set<string>([
  '.min.js',
  '.min.css',
  '.map',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svg',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.db',
  '.sqlite',
  '.tsbuildinfo',
]);

export function shouldIgnorePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (HARD_IGNORE_DIRS.has(seg)) return true;
  }
  const fileName = segments[segments.length - 1] ?? '';
  if (HARD_IGNORE_FILES.has(fileName)) return true;

  const lower = fileName.toLowerCase();
  for (const ext of HARD_IGNORE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

export function getRipgrepIgnoreGlobs(): string[] {
  const globs: string[] = [];
  for (const dir of HARD_IGNORE_DIRS) {
    globs.push(`!${dir}/**`);
  }
  for (const file of HARD_IGNORE_FILES) {
    globs.push(`!${file}`);
  }
  for (const ext of HARD_IGNORE_EXTENSIONS) {
    globs.push(`!*${ext}`);
  }
  return globs;
}
