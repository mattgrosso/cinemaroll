<template>
  <div class="native-signin">
    <h1 class="native-signin-title">Cinema Roll</h1>
    <p class="native-signin-line">{{ message }}</p>
    <button
      v-if="showButton"
      type="button"
      class="native-signin-button"
      :disabled="busy"
      @click="signIn"
    >
      <i class="bi bi-google"></i>
      Continue with Google
    </button>
    <a v-if="returnUrl" class="native-signin-button" :href="returnUrl">Back to Cinema Roll</a>
  </div>
</template>

<script>
// The sign-in page the iOS shell opens in the system sign-in sheet (real
// Safari), because Google refuses to sign in inside an app's own web view
// (utils/nativeShell.js). It signs in with Google, then hands Google's tokens
// back to the shell through cinemaroll://auth, and the shell's page signs in
// to Firebase with them.
//
// It uses its OWN Firebase app, kept for this tab only, so opening this page
// in a browser never touches a Cinema Roll session that browser already has.
//
// Nobody reaches this page from the website. It still exists at a public
// address, so it hands tokens back only for the shell's owner (OWNERS, by
// hash so no address is in the bundle): if someone were sent here and signed
// in, nothing about their account leaves the page.
import { initializeApp, getApp, getApps } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  browserSessionPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  getRedirectResult
} from 'firebase/auth';

import { MOVIE_HAT_CONFIG } from '../assets/javascript/movieHatAuth.js';

const APP_NAME = 'nativeHandoff';
const HAT_APP_NAME = 'nativeHandoffHat';
const TRIED = 'cinemaroll.nativeSignin.tried';
const OWNERS = ['d9392ba2c3157de5f79180ae378a7564f4fe6d9c15de66383ce95bad21b7cadc'];

export async function emailHash (email) {
  const bytes = new TextEncoder().encode(String(email || '').trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function isOwner (email, owners = OWNERS) {
  return !!email && owners.includes(await emailHash(email));
}

/** cinemaroll://auth#idToken=…&accessToken=… (or #error=…). */
export function handBackUrl ({ idToken, accessToken, error }) {
  const params = new URLSearchParams();
  if (error) params.set('error', error);
  if (idToken) params.set('idToken', idToken);
  if (accessToken) params.set('accessToken', accessToken);
  return `cinemaroll://auth#${params.toString()}`;
}

// Movie Hat is another Firebase project, and Firebase takes a Google token
// only from a sign-in done for that same project. So the hat's sign-in runs
// on an app set up as Movie Hat, and its token is the one handed back.
function handoffAuth (forHat = false) {
  const name = forHat ? HAT_APP_NAME : APP_NAME;
  const existing = getApps().find((app) => app.name === name);
  if (existing) return getAuth(existing);
  const app = initializeApp(forHat ? MOVIE_HAT_CONFIG : getApp().options, name);
  return initializeAuth(app, {
    persistence: browserSessionPersistence,
    popupRedirectResolver: browserPopupRedirectResolver
  });
}

export default {
  name: 'NativeSignIn',
  data () {
    return {
      message: 'Signing in…',
      showButton: false,
      busy: false,
      returnUrl: ''
    };
  },
  computed: {
    forHat () {
      return this.$route.query.account === 'hat';
    }
  },
  mounted () {
    this.$store.commit('setShowHeader', false);
    this.start();
  },
  beforeUnmount () {
    this.$store.commit('setShowHeader', true);
  },
  methods: {
    provider () {
      const provider = new GoogleAuthProvider();
      // Movie Hat's account may not be the Cinema Roll one: always offer the chooser.
      if (this.forHat) provider.setCustomParameters({ prompt: 'select_account' });
      return provider;
    },
    async start () {
      // Movie Hat signs in through its own project's page on another domain.
      // A redirect there loses its place on iOS; a pop-up from a tap doesn't.
      if (this.forHat) return this.offerButton('Sign in with the Google account that owns your hats.');
      let auth;
      try {
        auth = handoffAuth();
        const result = await getRedirectResult(auth);
        if (result) return this.finish(result);
      } catch (error) {
        return this.offerButton(`Google sign-in didn't finish (${error?.code || 'unknown'}). Try again.`);
      }
      // Straight to Google the first time; if that comes back with nothing
      // (it shouldn't), offer a button rather than looping.
      let tried = false;
      try { tried = sessionStorage.getItem(TRIED) === '1'; sessionStorage.setItem(TRIED, '1'); } catch { /* private mode */ }
      if (tried) return this.offerButton('Sign in with the Google account you use for Cinema Roll.');
      try {
        await signInWithRedirect(auth, this.provider());
      } catch (error) {
        this.offerButton(`Couldn't open Google sign-in (${error?.code || 'unknown'}).`);
      }
    },
    offerButton (message) {
      this.message = message;
      this.showButton = true;
      this.busy = false;
    },
    async signIn () {
      this.busy = true;
      const auth = handoffAuth(this.forHat);
      try {
        this.finish(await signInWithPopup(auth, this.provider()));
      } catch (error) {
        if (this.forHat) {
          this.offerButton(`Google sign-in didn't finish (${error?.code || 'unknown'}). Try again.`);
        } else if (error?.code === 'auth/popup-blocked' || error?.code === 'auth/operation-not-supported-in-this-environment') {
          try { await signInWithRedirect(auth, this.provider()); } catch (again) { this.offerButton(`Couldn't open Google sign-in (${again?.code || 'unknown'}).`); }
        } else {
          this.offerButton(`Google sign-in didn't finish (${error?.code || 'unknown'}). Try again.`);
        }
      }
    },
    async finish (result) {
      try { sessionStorage.removeItem(TRIED); } catch { /* private mode */ }
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const email = result?.user?.email;
      // This tab's own session has done its job.
      handoffAuth(this.forHat).signOut().catch(() => {});
      if (!(await isOwner(email))) {
        this.showButton = false;
        this.message = 'The Cinema Roll iPhone app is private. Use cinemaroll.org in your browser instead.';
        return;
      }
      if (!credential?.accessToken && !credential?.idToken) {
        return this.offerButton('Google signed in but sent nothing back. Try again.');
      }
      this.showButton = false;
      this.message = 'Signed in. Going back to Cinema Roll…';
      // Movie Hat is another Firebase project: only the access token means anything to it.
      this.returnUrl = handBackUrl(this.forHat
        ? { accessToken: credential.accessToken }
        : { idToken: credential.idToken, accessToken: credential.accessToken });
      window.location.href = this.returnUrl;
    }
  }
};
</script>

<style lang="scss" scoped>
.native-signin {
  align-items: center;
  background: #212529;
  color: #f8f9fa;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  inset: 0;
  justify-content: center;
  padding: 2rem;
  position: fixed;
  text-align: center;
  z-index: 3000;
}

.native-signin-title {
  font-family: "Lobster", cursive;
  font-size: 2.4rem;
  margin: 0;
}

.native-signin-line {
  color: #dee2e6;
  margin: 0;
  max-width: 22rem;
}

.native-signin-button {
  align-items: center;
  background: #f8f9fa;
  border: 0;
  border-radius: 999px;
  color: #212529;
  display: inline-flex;
  font-weight: 600;
  gap: 0.5rem;
  min-height: 44px;
  padding: 0.6rem 1.4rem;
  text-decoration: none;

  &:active {
    background: #ced4da;
  }
}
</style>
