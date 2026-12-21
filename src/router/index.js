import { createRouter, createWebHashHistory } from 'vue-router';
import store from "../store";
import { appScrollBehavior, rememberNavigationSource } from "./scrollBehavior.js";
import { handleRouterChunkError, lazyScreen } from "../utils/staleChunkReload.js";
import { nextFrame } from "../utils/nextFrame.js";
import { setAppRouter } from "./appRouter.js";
import { enterRateMovie } from "./rateMovieGuard.js";
import { trackScreen, trackWhenOnline } from "../assets/javascript/usageEvents.js";

const Home = lazyScreen(() => import(/* webpackChunkName: "home" */ "../components/Home.vue"));
const Login = lazyScreen(() => import(/* webpackChunkName: "login" */ "../components/Login.vue"));
const NativeSignIn = lazyScreen(() => import(/* webpackChunkName: "native-signin" */ "../components/NativeSignIn.vue"));
const PickMedia = lazyScreen(() => import(/* webpackChunkName: "pick-media" */ "../components/PickMedia.vue"));
const RateMovie = lazyScreen(() => import(/* webpackChunkName: "rate-movie" */ "../components/RateMovie.vue"));
const ReconcilePlaceholder = lazyScreen(() => import(/* webpackChunkName: "reconcile-placeholder" */ "../components/ReconcilePlaceholder.vue"));
const Insights = lazyScreen(() => import(/* webpackChunkName: "insights" */ "../components/Insights.vue"));
const ShowtimesScreen = lazyScreen(() => import(/* webpackChunkName: "showtimes" */ "../components/ShowtimesScreen.vue"));
const ShowtimesSetup = lazyScreen(() => import(/* webpackChunkName: "showtimes" */ "../components/ShowtimesSetup.vue"));
const WebScreen = lazyScreen(() => import(/* webpackChunkName: "web" */ "../components/WebScreen.vue"));
const NewsletterScreen = lazyScreen(() => import(/* webpackChunkName: "newsletter" */ "../components/NewsletterScreen.vue"));
import { rememberReturn } from '../utils/linkIn.js';
const LinkIn = lazyScreen(() => import(/* webpackChunkName: "link-in" */ "../components/LinkIn.vue"));
const SharedList = lazyScreen(() => import(/* webpackChunkName: "shared-list" */ "../components/SharedList.vue"));
const AskList = lazyScreen(() => import(/* webpackChunkName: "ask-list" */ "../components/AskList.vue"));
const MovieDetail = lazyScreen(() => import(/* webpackChunkName: "movie-detail" */ "../components/MovieDetail.vue"));
const YearInReview = lazyScreen(() => import(/* webpackChunkName: "year-in-review" */ "../components/YearInReview.vue"));
const TrophyCase = lazyScreen(() => import(/* webpackChunkName: "trophy-case" */ "../components/TrophyCase.vue"));
const GamesHub = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/GamesHub.vue"));
const HigherLowerGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/HigherLowerGame.vue"));
const YouOrCrowdGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/YouOrCrowdGame.vue"));
const ReelWordleGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/ReelWordleGame.vue"));
const ConnectionsGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/ConnectionsGame.vue"));
const SixDegreesGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/SixDegreesGame.vue"));
const TimelineGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/TimelineGame.vue"));
const ClueBudgetGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/ClueBudgetGame.vue"));
const TaglineQuizGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/TaglineQuizGame.vue"));
const TriviaGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/TriviaGame.vue"));
const PosterZoomGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/PosterZoomGame.vue"));
const StampGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/StampGame.vue"));
const CineplexityGame = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/CineplexityGame.vue"));
const GameStatsScreen = lazyScreen(() => import(/* webpackChunkName: "games" */ "../components/games/GameStatsScreen.vue"));
const WatchlistScreen = lazyScreen(() => import(/* webpackChunkName: "watchlist" */ "../components/WatchlistScreen.vue"));
const LibraryPoster = lazyScreen(() => import(/* webpackChunkName: "library-poster" */ "../components/LibraryPoster.vue"));
const FilmClubScreen = lazyScreen(() => import(/* webpackChunkName: "film-club" */ "../components/FilmClubScreen.vue"));
const FriendComparison = lazyScreen(() => import(/* webpackChunkName: "film-club" */ "../components/FriendComparison.vue"));

// Router
const loggedIn = () => {
  const databaseTopKeyFromLocalStorage = window.localStorage.getItem('databaseTopKey');

  if (store.getters.databaseTopKey) {
    store.dispatch('initializeDB');
    return true;
  } else if (databaseTopKeyFromLocalStorage) {
    store.commit('setDatabaseTopKey', databaseTopKeyFromLocalStorage);
    // The sanitized key can't be turned back into an address, so the raw
    // email is stored separately purely so the settings panel can show who
    // you're signed in as after a reload.
    const userEmailFromLocalStorage = window.localStorage.getItem('userEmail');
    if (userEmailFromLocalStorage) {
      store.commit('setUserEmail', userEmailFromLocalStorage);
    }
    store.dispatch('initializeDB');
    return true;
  } else {
    return false;
  }
}

const routes = [
  {
    path: '/',
    name: 'Home', // Added name for programmatic navigation
    component: Home,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Home',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      store.commit('setGoHome', false);

      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/login',
    component: Login,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Sign in',
      requiresLogin: false
    },
  },
  {
    // Opened only by the iOS shell, in the system sign-in sheet (utils/nativeShell.js).
    path: '/native-signin',
    component: NativeSignIn,
    meta: {
      title: 'Sign in',
      requiresLogin: false
    },
  },
  {
    path: '/rate-movie',
    component: RateMovie,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Rate a movie',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      const redirect = enterRateMovie({
        loggedIn: loggedIn(),
        store,
        onRestore: () => trackWhenOnline('rate-draft-restored')
      });
      if (redirect) {
        next(redirect);
      } else {
        next();
      }
    }
  },
  {
    path: '/reconcile/:dbKey',
    component: ReconcilePlaceholder,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Reconcile',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/insights',
    component: Insights,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Insights',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    // The Web: the library as one picture (Matt, 2026-09-08). `?movie=` or
    // `?person=` is the web around one node; bare, the whole library.
    path: '/web',
    component: WebScreen,
    meta: {
      title: 'Web',
      parent: '/insights',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    // The weekly newsletter (Matt, 2026-09-20). Its own screen rather than a
    // card on Home: it is a thing you sit down and read, and the push
    // notification lands you straight here.
    path: '/newsletter',
    component: NewsletterScreen,
    meta: {
      title: 'Newsletter',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/pick-media/:newEntrySearchResults',
    component: PickMedia,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Pick a movie',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  // Links in from other sites and apps (utils/linkIn.js, public/developers.html).
  ...['film', 'log'].flatMap((mode) => [
    { path: `/${mode}/imdb/:id`, component: LinkIn, meta: { title: 'Cinema Roll', parent: '/', requiresLogin: true, linkMode: mode, linkSource: 'imdb' }, beforeEnter: () => (loggedIn() ? true : '/login') },
    { path: `/${mode}/:id(\\d+)`, component: LinkIn, meta: { title: 'Cinema Roll', parent: '/', requiresLogin: true, linkMode: mode, linkSource: 'tmdb' }, beforeEnter: () => (loggedIn() ? true : '/login') }
  ]),
  // "Ask Claude for a list" (report 2026-12-21), opened from the quiet link
  // under Home's search box, and the page a shared list's link opens. The
  // list page is for anyone: no sign-in, and it reads no database. The old
  // /share/<account>/<key> page (ShareDBResults) is gone; its links said
  // whose account they came from.
  {
    path: '/ask-list',
    name: 'AskList',
    component: AskList,
    meta: { title: 'Ask for a list', parent: '/', requiresLogin: true },
    beforeEnter: () => (loggedIn() ? true : '/login')
  },
  {
    path: '/list/:id',
    name: 'SharedList',
    component: SharedList,
    meta: { title: 'Shared list', parent: '/', requiresLogin: false }
  },
  {
    path: '/movie/:tmdbId',
    name: 'MovieDetail',
    component: MovieDetail,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Movie',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/year-in-review',
    name: 'YearInReview',
    component: YearInReview,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Wrapped',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/trophy-case',
    name: 'TrophyCase',
    component: TrophyCase,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Trophy Case',
      parent: '/insights?tab=awards',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games',
    name: 'GamesHub',
    component: GamesHub,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Games',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/higher-lower',
    name: 'HigherLowerGame',
    component: HigherLowerGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Higher or Lower',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/wordle',
    name: 'ReelWordleGame',
    component: ReelWordleGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Reel Wordle',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/connections',
    name: 'ConnectionsGame',
    component: ConnectionsGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Connections',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/six-degrees',
    name: 'SixDegreesGame',
    component: SixDegreesGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Six Degrees',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/timeline',
    name: 'TimelineGame',
    component: TimelineGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Timeline',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/clue-budget',
    name: 'ClueBudgetGame',
    component: ClueBudgetGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Clue Budget',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/tagline',
    name: 'TaglineQuizGame',
    component: TaglineQuizGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Tagline Quiz',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    // Awards is a tab of Insights (2026-10-25). Every old link — a movie's
    // award rows, Home's "a year is ready" card — still says /awards, and
    // lands on the tab with its year and ceremony intact.
    path: '/awards',
    redirect: (to) => ({ path: '/insights', query: { ...to.query, tab: 'awards' } })
  },
  {
    path: '/library-poster',
    name: 'LibraryPoster',
    component: LibraryPoster,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Library Poster',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/watchlist',
    name: 'WatchlistScreen',
    component: WatchlistScreen,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Watchlist',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/film-club',
    name: 'FilmClubScreen',
    component: FilmClubScreen,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Film Club',
      parent: '/',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    // Club Charts was its own screen until 2026-10-07; it is the Film Club's
    // Charts tab now. Keep the address working.
    path: '/club-charts',
    redirect: { path: '/film-club', query: { tab: 'charts' } }
  },
  {
    // The Venn lived here for a few hours on 2026-08-21 before moving into
    // Club Charts; keep the address working.
    path: '/club-venn',
    redirect: '/club-charts'
  },
  {
    path: '/film-club/:friendKey',
    name: 'FriendComparison',
    component: FriendComparison,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Friend',
      parent: '/film-club',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/showtimes/theaters',
    name: 'ShowtimesSetup',
    component: ShowtimesSetup,
    meta: {
      title: 'Your theaters',
      parent: '/showtimes',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/showtimes',
    name: 'ShowtimesScreen',
    component: ShowtimesScreen,
    meta: {
      title: 'Showtimes',
      parent: '/watchlist',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    // Deep Stats was folded into the Insights tabs (2026-09-29). An old
    // bookmark or history entry lands on Eras, where the Crown and the
    // Decade Championship now live.
    path: '/stats',
    redirect: { path: '/insights', query: { tab: 'eras' } }
  },
  {
    path: '/games/stats',
    name: 'GameStatsScreen',
    component: GameStatsScreen,
    meta: {
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Game Stats',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/stamp',
    name: 'StampGame',
    component: StampGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Stamp',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/you-or-crowd',
    name: 'YouOrCrowdGame',
    component: YouOrCrowdGame,
    meta: {
      exitToParent: true,
      title: 'You or the Crowd?',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/cineplexity',
    name: 'CineplexityGame',
    component: CineplexityGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Cineplexity',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/trivia',
    name: 'TriviaGame',
    component: TriviaGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Trivia',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  {
    path: '/games/poster-zoom',
    name: 'PosterZoomGame',
    component: PosterZoomGame,
    meta: {
      // A game is entered from the hub, so the way out is the hub —
      // history-based back stranded you when you'd been elsewhere between.
      exitToParent: true,
      // Back-link identity: what this screen is called, and where back
      // goes when there is no history to go back to.
      title: 'Poster Zoom',
      parent: '/games',
      requiresLogin: true
    },
    beforeEnter: (to, from, next) => {
      if (!loggedIn()) {
        next('/login');
      } else {
        next();
      }
    }
  },
  // Catch-all. Without this, an unmatched path renders NOTHING — no error, no
  // redirect, just the header over a blank page (confirmed live against a
  // route that had been removed). Games that no longer exist are the way this
  // actually bit: /games/rate-off and /games/quiz were both deleted, and
  // anything still pointing at them led straight here.
  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  // Blanket scroll-to-top on every navigation, with one exception for Home
  // returning from a movie detail page — see scrollBehavior.js.
  scrollBehavior: appScrollBehavior
})
setAppRouter(router)

// scrollBehavior runs AFTER the target component mounts, so it can't tell
// Home whether this was the one navigation that restores a scroll position.
// This guard runs before, and records it.
router.beforeEach(async (to, from) => {
  rememberNavigationSource(to, from);
  // Signed out and following a link in: remember it so sign-in finishes the trip.
  if (to.meta?.requiresLogin && !store.getters.databaseTopKey && !window.localStorage.getItem('databaseTopKey')) {
    rememberReturn(to.fullPath);
  }
  // Acknowledge the tap before the work: flag the pending route (the
  // progress bar) and yield one frame so that, the pressed state on
  // whatever was tapped, and any tab highlight get painted BEFORE the
  // lazy chunk loads and the new screen's (often 0.2-0.7s) render begins.
  // Without the yield Vue folds all of it into the same render and the
  // screen sits unchanged until the new one is ready.
  store.commit('setRoutePending', true);
  await nextFrame();
  return true;
})

router.afterEach((to, from) => {
  store.commit('setRoutePending', false);
  trackScreen(to, from);
})

// Safety net for scroll-lock leaks. Modals/overlays across the app lock body
// scrolling via `body.no-scroll` (overflow:hidden) or `body.style.overflow`, and
// rely on their own close handler to undo it. When a route change happens while
// one is still open (e.g. tapping "Rate" from Home's movie-info modal), the close
// handler never runs and the lock sticks to <body> on every subsequent screen
// until a reload. Clearing it on each navigation guarantees no overlay can leave
// the page permanently unscrollable.
router.afterEach(() => {
  document.body.classList.remove('no-scroll');
  document.body.style.overflow = '';
})

// Mixed-version self-heal: after a deploy, the old app's lazy route chunks
// can vanish (new worker purges the old precache) and navigation dead-ends
// in a blank router-view. One guarded reload recovers onto the new build.
// See staleChunkReload.js for the full story.
router.onError((error, to) => {
  store.commit('setRoutePending', false);
  handleRouterChunkError(error, to);
})

export default router;