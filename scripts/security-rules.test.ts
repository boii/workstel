import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// Guards the source-code side of docs/rules/security.md. The server side is checked in
// supabase/tests/security-rules.test.ts.

const textFile = /\.(ts|mjs|js|vue|css|html|json|sql|sh|py|md|yml|yaml|example|txt)$|\/_\w+$/;

function filesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = folder + '/' + entry.name;
    if (entry.isDirectory()) return entry.name === '__pycache__' ? [] : filesIn(path);
    return entry.isFile() && textFile.test(path) ? [path] : [];
  });
}

const read = (path: string) => readFileSync(path, 'utf8');
/** App code that reaches the browser; tests are not part of the build. */
const appFiles = filesIn('src').filter((path) => !path.endsWith('.test.ts'));

/** Kinds of secret found in a text. Returns the kind only, so a failure never prints a secret. */
function secretKinds(text: string): string[] {
  const patterns: [string, RegExp][] = [
    ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*[A-Za-z0-9+/]/],
    ['Supabase secret key', /\bsb_secret_[A-Za-z0-9_-]{16,}/],
    ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
    ['Google API key', /\bAIza[A-Za-z0-9_-]{35}/],
    ['Google client secret', /\bGOCSPX-[A-Za-z0-9_-]{20,}/],
    ['AWS access key', /\bAKIA[A-Z0-9]{16}\b/],
    ['database password', /\bpostgres(?:ql)?:\/\/[^\s:/@]+:[^\s@${}<>]+@/],
    ['signed token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/],
  ];
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
}

test('SEC-06: the secret scan recognises each kind of secret', () => {
  const long = 'a1B2'.repeat(10);
  for (const [kind, sample] of [
    ['private key', '-----BEGIN RSA ' + 'PRIVATE KEY-----\n' + long],
    ['Supabase secret key', 'sb_' + 'secret_' + long],
    ['GitHub token', 'ghp' + '_' + long],
    ['Google API key', 'AI' + 'za' + long.slice(0, 35)],
    ['Google client secret', 'GOC' + 'SPX-' + long],
    ['AWS access key', 'AK' + 'IA' + 'ABCD1234'.repeat(2)],
    ['database password', 'postgres' + '://admin:' + long + '@db.example.com/postgres'],
    ['signed token', ['eyJ' + long, 'eyJ' + long, long].join('.')],
  ])
    assert.deepEqual(secretKinds('value = "' + sample + '"'), [kind]);
  assert.deepEqual(secretKinds('VITE_SUPABASE_ANON_KEY=replace-with-public-anon-key'), []);
});

test('SEC-06: no known kind of secret is stored in the repository files', () => {
  const folders = ['src', 'backend', 'functions', 'supabase', 'scripts', 'infra', 'docs'];
  const rootFiles = readdirSync('.', { withFileTypes: true })
    // Local settings such as .env are never committed; only the example is.
    .filter(
      (entry) => entry.isFile() && (entry.name === '.env.example' || !entry.name.startsWith('.')),
    )
    .map((entry) => entry.name)
    .filter((name) => textFile.test(name));
  const files = [
    ...folders.flatMap(filesIn),
    ...['public', '.github', '.agents'].filter((folder) => existsSync(folder)).flatMap(filesIn),
    ...rootFiles,
  ];
  assert.ok(files.includes('.env.example') && files.includes('public/_headers'));
  assert.deepEqual(
    files.flatMap((path) => secretKinds(read(path)).map((kind) => path + ': ' + kind)),
    [],
  );
});

test('SEC-06: only the listed files use browser storage', () => {
  const users = appFiles.filter((path) =>
    /\b(?:localStorage|sessionStorage|indexedDB|caches\.open)\b|document\.cookie/.test(read(path)),
  );
  // Language, interface preferences, the short-lived sign-in verifier (never a token), and
  // whether a sign-out still has to be finished (`started` or `failed`, without an account).
  // Add a file only when what it stores is neither a secret nor operational data.
  assert.deepEqual(users.sort(), [
    'src/auth/client.ts',
    'src/auth/sign-out-mark.ts',
    'src/core/use-persisted-ref.ts',
    'src/i18n/index.ts',
  ]);
  assert.match(read('src/auth/client.ts'), /createAuthStorage\(window\.sessionStorage\)/);
});

test('SEC-06: only the listed preferences are remembered in the browser', () => {
  const remembered = appFiles
    .filter((path) => path !== 'src/core/use-persisted-ref.ts')
    .flatMap((path) =>
      // A key that is not a plain text shows up as 'unknown' and fails the comparison.
      [...read(path).matchAll(/\busePersistedRef\s*(?:<[\s\S]*?>\s*)?\(\s*(?:'([^']*)')?/g)].map(
        (match) => path + ': ' + (match[1] ?? 'unknown'),
      ),
    );
  // Add a key only when its value is neither a secret nor operational data.
  assert.deepEqual(remembered.sort(), [
    'src/App.vue: workstel.favorites',
    'src/modules/room-turnaround/pages/ModuleListPage.vue: workstel.room-turnaround.view',
    'src/shared/command-palette.vue: workstel.palette.recent',
  ]);
});

test('SEC-06: the app writes no log, and server logs stay on the reviewed lines', () => {
  const logs = (path: string) =>
    [...read(path).matchAll(/\bconsole\s*\.\s*\w+\([^\n]*/g)].map(
      (match) => path + ': ' + match[0],
    );
  assert.deepEqual(appFiles.flatMap(logs), []);
  const serverFiles = ['backend', 'functions']
    .flatMap(filesIn)
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'));
  // A status number and an error class name. Never log a message, a body, a header or a token.
  assert.deepEqual(serverFiles.flatMap(logs), [
    "backend/auth/session.ts: console.warn('Session Auth upstream status', result.status);",
    "backend/auth/session.ts: console.warn('Session bridge failure', error instanceof Error ? error.name : 'UnknownError');",
  ]);
});

test('SEC-07: the frontend build only knows the public settings', () => {
  const allowed = [
    'VITE_APP_VERSION',
    'VITE_BUILD_COMMIT',
    'VITE_ENABLE_DEMO',
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_URL',
  ];
  // Vite copies every VITE_* value into the public files, also when no code reads it.
  const configuration = [
    '.env.example',
    'vite.config.ts',
    'package.json',
    ...filesIn('.github'),
    ...appFiles,
  ];
  const used = new Set(configuration.flatMap((path) => read(path).match(/\bVITE_\w+/g) ?? []));
  assert.deepEqual([...used].sort(), allowed);
  assert.doesNotMatch(read('vite.config.ts'), /envPrefix/, 'the VITE_ prefix keeps the rest out');
  for (const path of appFiles)
    assert.doesNotMatch(read(path), /process\.env|service_role/, path + ' reads no server setting');
});

test('SEC-14, SEC-16: each area calls only its own audit reader', () => {
  const readers = appFiles.flatMap((path) =>
    [...read(path).matchAll(/'(\w*audit\w*)'/g)]
      .map((match) => match[1])
      .filter((name) => /^(?:workstel|vault)_|_list_audit$/.test(name))
      .map(
        (name) =>
          path
            .split('/')
            .slice(0, path.startsWith('src/modules/') ? 3 : 2)
            .join('/') +
          ': ' +
          name,
      ),
  );
  assert.deepEqual([...new Set(readers)].sort(), [
    'src/admin: workstel_admin_list_audit',
    'src/modules/vault: vault_list_audit',
  ]);
});
