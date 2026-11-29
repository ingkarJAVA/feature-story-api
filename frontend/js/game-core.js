/* =====================================================================
   game-core.js  -  shared game logic for story.html, investigation.html,
   suspects.html and game.html. Requires config.js, api.js, auth.js, ui.js.

   Real backend endpoints used (see feature-story-api/app/routers/):
     GET    /api/story
     GET    /api/scenes/{scene_id}
     GET    /api/scenes/{scene_id}/choices
     GET    /api/clues                         (?importance=low|medium|high, ?location=)
     GET    /api/suspects        GET /api/suspects/{suspect_id}
     POST   /api/sessions                      { player_name }            -> session
     GET    /api/sessions/{id}                                            -> session
     PATCH  /api/sessions/{id}                 { player_name }            -> session
     DELETE /api/sessions/{id}                                            -> 204
     POST   /api/sessions/{id}/choices         { choice_id }              -> session
     GET    /api/sessions/{id}/ending                                     -> ending
     POST   /api/investigations/{id}/discover  { clue_id }                -> clue
     POST   /api/investigations/{id}/accuse    { suspect_id }             -> accusation result

   The backend has NO "list my sessions" endpoint, so the id of the current
   session is remembered in the browser (one per user account).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const MIN_CLUES_FOR_ACCUSATION = 3;     // mirrors MINIMUM_CLUES_FOR_ACCUSATION in the backend

  /* ---------- remembering the current session id ---------- */
  const memory = {};
  function storageKey(user) { return cfg.STORAGE_PREFIX + "session." + user.id; }

  function rememberedId(user) {
    try {
      const value = window.localStorage.getItem(storageKey(user));
      if (value) return value;
    } catch (e) { /* storage blocked */ }
    return memory[storageKey(user)] || null;
  }

  function remember(user, id) {
    try { window.localStorage.setItem(storageKey(user), id); }
    catch (e) { memory[storageKey(user)] = id; }
  }

  function forget(user) {
    try { window.localStorage.removeItem(storageKey(user)); } catch (e) { /* ignore */ }
    delete memory[storageKey(user)];
  }

  /* ---------- sessions ---------- */
  function sessionPath(id, suffix) {
    return "/api/sessions/" + encodeURIComponent(id) + (suffix || "");
  }

  function playerNameFor(user) {
    // backend: player_name is 1..30 characters; usernames are 3..30, so this always fits
    return String(user.username).slice(0, 30);
  }

  async function createSession(user, playerName) {
    const session = await window.Api.post("/api/sessions", { player_name: playerName || playerNameFor(user) });
    remember(user, session.id);
    return session;
  }

  /* Returns the user's current session or null (never creates one). */
  async function findSession(user) {
    const id = rememberedId(user);
    if (!id) return null;
    try {
      return await window.Api.get(sessionPath(id));
    } catch (err) {
      // 404: the session was deleted, 403: it belongs to somebody else -> start fresh
      if (err.status === 404 || err.status === 403) {
        forget(user);
        return null;
      }
      throw err;
    }
  }

  /* Returns the current session, creating one if the player has none yet. */
  async function ensureSession(user) {
    return (await findSession(user)) || createSession(user);
  }

  /* "Start a new case": removes the old session from the database, then creates a new one. */
  async function restartCase(user) {
    const id = rememberedId(user);
    if (id) {
      try { await window.Api.delete(sessionPath(id)); }
      catch (err) { if (err.status !== 404 && err.status !== 403) throw err; }
      forget(user);
    }
    return createSession(user);
  }

  function renameSession(session, playerName) {
    return window.Api.patch(sessionPath(session.id), { player_name: playerName });
  }

  /* ---------- story ---------- */
  function getStory() { return window.Api.get("/api/story"); }
  function getScene(sceneId) { return window.Api.get("/api/scenes/" + encodeURIComponent(sceneId)); }
  function getChoices(sceneId) { return window.Api.get("/api/scenes/" + encodeURIComponent(sceneId) + "/choices"); }
  function makeChoice(session, choiceId) { return window.Api.post(sessionPath(session.id, "/choices"), { choice_id: choiceId }); }
  function getEnding(session) { return window.Api.get(sessionPath(session.id, "/ending")); }

  /* ---------- investigation ---------- */
  function getClues(filters) { return window.Api.get("/api/clues", { query: filters }); }
  function getSuspects() { return window.Api.get("/api/suspects"); }
  function getSuspect(id) { return window.Api.get("/api/suspects/" + encodeURIComponent(id)); }
  function discoverClue(session, clueId) {
    return window.Api.post("/api/investigations/" + encodeURIComponent(session.id) + "/discover", { clue_id: clueId });
  }
  function accuse(session, suspectId) {
    return window.Api.post("/api/investigations/" + encodeURIComponent(session.id) + "/accuse", { suspect_id: suspectId });
  }

  /* ---------- small shared UI pieces ---------- */
  const IMPORTANCE_LABEL = { high: "Key evidence", medium: "Useful", low: "Minor detail" };

  /* One clue card. options: { discovered, canDiscover, busy, onDiscover(clue) } */
  function renderClueCard(clue, options) {
    const o = options || {};
    const el = window.UI.el;
    const card = el("article", {
      class: "clue-card " + (o.discovered ? "clue-card--found" : "clue-card--locked"),
      "data-clue-id": clue.id,
    });

    const top = el("div", { class: "clue-card__top" },
      el("img", {
        class: "clue-card__icon",
        src: o.discovered ? "assets/illustrations/magnifier.svg" : "assets/illustrations/key.svg",
        alt: "",
        width: "40",
        height: "40",
      }),
      el("span", { class: "badge badge--" + clue.importance, text: IMPORTANCE_LABEL[clue.importance] || clue.importance })
    );
    card.append(top);

    if (o.discovered) {
      card.append(
        el("h3", { class: "clue-card__title", text: clue.name }),
        el("p", { class: "clue-card__text", text: clue.description }),
        el("p", { class: "clue-card__place", text: "Found in: " + clue.location })
      );
    } else {
      card.append(
        el("h3", { class: "clue-card__title", text: "An undiscovered clue" }),
        el("p", { class: "clue-card__text", text: "Somewhere around \u201C" + clue.location + "\u201D there is something worth finding." })
      );
      if (o.canDiscover) {
        const search = window.UI.button("Search here", "btn--sm btn--secondary", function () { o.onDiscover(clue, search); });
        search.dataset.clueId = clue.id;
        if (o.busy) search.disabled = true;
        card.append(search);
      }
    }
    return card;
  }

  /* Replace the content of a container with a short "loading" note. */
  function showLoading(container, text) {
    const el = window.UI.el;
    container.replaceChildren(
      el("p", { class: "loading-note", role: "status" },
        el("span", { class: "spinner", "aria-hidden": "true" }), " " + (text || "Loading\u2026"))
    );
  }

  /* An error box with a "Try again" button that runs `retry`. */
  function showLoadError(container, err, retry) {
    window.UI.showAlert(container, "error", err.message);
    if (retry) {
      const box = container.querySelector(".alert");
      if (box) box.append(" ", window.UI.button("Try again", "btn--sm btn--paper", retry));
    }
  }

  window.Game = Object.freeze({
    MIN_CLUES_FOR_ACCUSATION: MIN_CLUES_FOR_ACCUSATION,
    findSession: findSession,
    ensureSession: ensureSession,
    createSession: createSession,
    restartCase: restartCase,
    renameSession: renameSession,
    getStory: getStory,
    getScene: getScene,
    getChoices: getChoices,
    makeChoice: makeChoice,
    getEnding: getEnding,
    getClues: getClues,
    getSuspects: getSuspects,
    getSuspect: getSuspect,
    discoverClue: discoverClue,
    accuse: accuse,
    renderClueCard: renderClueCard,
    showLoading: showLoading,
    showLoadError: showLoadError,
  });
})();
