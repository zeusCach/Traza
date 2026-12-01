const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function compile(path, require) {
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync(join(__dirname, path), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require });
  return exports;
}

const local = compile('../src/features/auth/localAccount.ts');
const user = { id: 'rider-a', user_metadata: {}, email: 'rider@example.com' };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function mount(cached) {
  let state, callback, effect;
  const storage = new Map();
  const { SessionProvider } = compile('../src/features/auth/SessionProvider.tsx', name => {
    if (name === './localAccount') return local;
    if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }) };
    if (name === 'react') return {
      createContext: () => ({ Provider: 'provider' }),
      useState: initial => { state = initial; return [state, value => { state = typeof value === 'function' ? value(state) : value; }]; },
      useEffect: fn => { effect = fn; },
      useRef: current => ({ current }),
    };
    if (name === 'react-native') return { Platform: { OS: 'web' } };
    if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: {
      setItem: async (key, value) => storage.set(key, value),
      removeItem: async key => storage.delete(key),
    } };
    assert.equal(name, '@/database/supabase');
    return {
      offlineAccountKey: 'offline', storedAccount: Promise.resolve(cached),
      supabase: { auth: {
        onAuthStateChange: fn => { callback = fn; return { data: { subscription: { unsubscribe() {} } } }; },
        signOut: async () => { callback('SIGNED_OUT', null); return { error: null }; },
      } },
    };
  });
  const tree = SessionProvider({ children: null });
  effect();
  return { state: () => state, emit: (event, session) => callback(event, session),
    signOut: tree.props.value, storage };
}

test('expired stored session opens local rides without a successful auth refresh', async () => {
  const app = mount(JSON.stringify({ user, expires_at: 1, access_token: 'expired' }));
  app.emit('INITIAL_SESSION', null);
  await flush();
  assert.equal(app.state().user.id, user.id);
  app.emit('SIGNED_OUT', null);
  assert.equal(app.state().user.id, user.id);
  assert.equal(JSON.parse(app.storage.get('offline')).access_token, undefined);
});

test('explicit sign-out clears local access and does not restore it on next launch', async () => {
  const app = mount(JSON.stringify({ user }));
  await flush();
  await app.signOut();
  assert.equal(app.state(), null);
  assert.equal(app.storage.has('offline'), false);
  const reopened = mount(app.storage.get('offline') ?? null);
  await flush();
  assert.equal(reopened.state(), null);
});

test('fresh sign-in wins over a late cached account', async () => {
  const app = mount(JSON.stringify({ user }));
  app.emit('SIGNED_IN', { user: { ...user, id: 'rider-b' } });
  await flush();
  assert.equal(app.state().user.id, 'rider-b');
  assert.equal(JSON.parse(app.storage.get('offline')).user.id, 'rider-b');
});

test('missing or corrupt local identity does not unlock the app', async () => {
  for (const cached of [null, '{', '{}', '{"user":{"id":""}}']) {
    const app = mount(cached);
    await flush();
    assert.equal(app.state(), null);
  }
});
