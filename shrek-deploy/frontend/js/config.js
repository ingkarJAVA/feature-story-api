/* =====================================================================
   config.js  -  the ONE place to configure the frontend.
   Loaded first on every page. Nothing else needs editing to point the
   frontend at a different backend or to add pages to the navigation.
   ===================================================================== */
window.APP_CONFIG = Object.freeze({
  /* Where the FastAPI backend runs (no trailing slash).
     Local development:  uvicorn app.main:app --reload   ->  http://127.0.0.1:8000 */
  API_BASE_URL: "http://127.0.0.1:8000",

  /* A request that takes longer than this is cancelled (milliseconds). */
  REQUEST_TIMEOUT_MS: 70000, // free hosting may need ~1 minute to wake up

  /* Writing a story with the AI is slower than a normal request. */
  AI_TIMEOUT_MS: 70000,

  /* Prefix for everything this app stores in the browser. */
  STORAGE_PREFIX: "shrek.",

  /* Page file names. Change `game` when the gameplay page has a different
     name: the landing-page button and the after-login redirect follow it. */
  PAGES: Object.freeze({
    home: "index.html",
    login: "login.html",
    register: "register.html",
    game: "game.html",
    story: "story.html",
    investigation: "investigation.html",
    suspects: "suspects.html",
    aiGenerator: "ai-generator.html",
    aiPlay: "ai-play.html",
    friends: "friends.html",
    friendStories: "friend-stories.html",
    afterLogin: "game.html",
  }),

  /* Links shown in the top navigation.
     show: "always" | "guest" (only when signed out) | "auth" (signed in) | "admin"
     Add a page to the navigation by adding a line here.                    */
  NAV_LINKS: [
    { label: "Home", href: "index.html", show: "always" },
    { label: "The Case", href: "game.html", show: "auth" },
    { label: "Story", href: "story.html", show: "auth" },
    { label: "Investigation", href: "investigation.html", show: "auth" },
    { label: "Suspects", href: "suspects.html", show: "auth" },
    { label: "AI Stories", href: "ai-generator.html", show: "auth" },
    { label: "Friends", href: "friends.html", show: "auth" },
  ],

  /* Friendly names for the roles the backend returns ("user", "admin"). */
  ROLE_LABELS: Object.freeze({
    user: "Detective",
    admin: "Royal Inspector",
  }),
});