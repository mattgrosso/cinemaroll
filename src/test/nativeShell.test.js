import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { nativeShellVersion, isNativeShell, nativeGoogleSignIn, markNativeShell } from '../utils/nativeShell.js';
import { nativeColumnWidth, NATIVE_COLUMN } from '../utils/duo.js';
import { emailHash, isOwner, handBackUrl } from '../components/NativeSignIn.vue';

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';
const SHELL = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 CinemaRollNative/1';

afterEach(() => {
  delete window.webkit;
  delete window.__cinemarollAuthResult;
});

describe('knowing the iOS shell', () => {
  it('only the shell\'s own mark counts; every browser is 0', () => {
    expect(nativeShellVersion(SHELL)).toBe(1);
    expect(isNativeShell(SHELL)).toBe(true);
    expect(isNativeShell(SAFARI)).toBe(false);
    expect(isNativeShell('')).toBe(false);
    // The test browser is an ordinary browser.
    expect(isNativeShell()).toBe(false);
  });

  it('puts no class on the page in an ordinary browser', () => {
    const root = document.createElement('html');
    expect(markNativeShell(root)).toBe(false);
    expect(root.className).toBe('');
  });
});

describe('Google sign-in through the shell', () => {
  function shell () {
    const postMessage = vi.fn();
    window.webkit = { messageHandlers: { cinemarollAuth: { postMessage } } };
    return postMessage;
  }

  it('asks the shell and resolves with the tokens it hands back', async () => {
    const postMessage = shell();
    const waiting = nativeGoogleSignIn('hat');
    expect(postMessage).toHaveBeenCalledWith({ account: 'hat' });
    window.__cinemarollAuthResult({ accessToken: 'a', idToken: 'i' });
    await expect(waiting).resolves.toEqual({ accessToken: 'a', idToken: 'i' });
  });

  it('a dismissed sheet reads as a closed popup, so nothing is shouted', async () => {
    shell();
    const waiting = nativeGoogleSignIn();
    window.__cinemarollAuthResult({ error: 'cancelled' });
    await expect(waiting).rejects.toMatchObject({ code: 'auth/popup-closed-by-user' });
  });

  it('a real failure carries its words', async () => {
    shell();
    const waiting = nativeGoogleSignIn();
    window.__cinemarollAuthResult({ error: 'No network' });
    await expect(waiting).rejects.toThrow('No network');
  });

  it('with no shell to ask, it fails instead of hanging', async () => {
    await expect(nativeGoogleSignIn()).rejects.toThrow(/not available/);
  });
});

describe('the sign-in page the shell opens', () => {
  it('hands tokens back only for the owner', async () => {
    const owners = [await emailHash('Owner@Example.com ')];
    expect(await isOwner('owner@example.com', owners)).toBe(true);
    expect(await isOwner('someone@else.com', owners)).toBe(false);
    expect(await isOwner('', owners)).toBe(false);
    expect(await isOwner(undefined, owners)).toBe(false);
  });

  it('builds the hand-back link the shell reads', () => {
    expect(handBackUrl({ idToken: 'a b', accessToken: 'c' })).toBe('cinemaroll://auth#idToken=a+b&accessToken=c');
    expect(handBackUrl({ error: 'nope' })).toBe('cinemaroll://auth#error=nope');
  });

  it('no address is written in the page', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/NativeSignIn.vue'), 'utf8');
    expect(source).not.toMatch(/[\w.]+@[\w-]+\.(com|org|net)/);
  });
});

describe('the Duo\'s column inside the shell', () => {
  it('takes the measured strip, and the known width when the measurement is missing or odd', () => {
    expect(nativeColumnWidth(84)).toBe(84);
    expect(nativeColumnWidth(0)).toBe(NATIVE_COLUMN);
    expect(nativeColumnWidth(400)).toBe(NATIVE_COLUMN);
  });

  it('every shell rule is behind html.duo-native, so no browser is touched', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/assets/scss/duo.scss'), 'utf8');
    const block = css.slice(css.indexOf('/* ---- Inside the iOS shell')).replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = block.split('}').map((rule) => rule.split('{')[0].trim()).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(8);
    for (const selector of selectors) {
      for (const part of selector.split(/,\n/)) expect(part.trim(), part).toMatch(/^html\.duo-native/);
    }
  });
});
