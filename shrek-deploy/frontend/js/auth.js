/* =====================================================================
   auth.js  -  frontend authentication and JWT handling.
   Requires config.js and api.js.

   Where is the token kept?
   - The backend returns the JWT in the JSON body (there is no cookie),
     so the browser has to store it. Two options, chosen on the login form:
       "Keep me signed in" ticked   -> localStorage   (survives closing the browser)
       not ticked (default)         -> sessionStorage (gone when the tab closes)
   - Tokens in web storage can be read by any script running on the page,
     so this project: never puts user text into the page as HTML (textContent
     only), never logs tokens or passwords, and drops the token on 401.

   Public functions (all on window.Auth):
     login(identifier, password, remember)  -> user     (identifier = email OR username)
     register({ email, username, password })-> new user
     logout()                               clears the session, goes to the home page
     isAuthenticated()                      token present and not past its expiry time
     getToken(), getUser(), isAdmin(), hasRole("admin"), roleLabel(role)
     fetchCurrentUser()                     GET /auth/me (validates the token on the server)
     requireAuth({ role })                  for protected pages (see page.js)
     goToLogin({ next, reason })
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const PAGES = cfg.PAGES;
  const KEYS = {
    token: cfg.STORAGE_PREFIX + "token",
    expiresAt: cfg.STORAGE_PREFIX + "expiresAt",
    user: cfg.STORAGE_PREFIX + "user",
  };

  /* ---------- storage (with an in-memory fallback if the browser blocks it) ---------- */
  const memory = {};

  function getStore(kind) {
    try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch (e) { return null; }
  }

  function read(key) {
    const kinds = ["session", "local"];
    for (let i = 0; i < kinds.length; i++) {
      const store = getStore(kinds[i]);
      try {
        const value = store ? store.getItem(key) : null;
        if (value !== null && value !== undefined) return value;
      } catch (e) { /* storage blocked: try the next place */ }
    }
    return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : null;
  }

  function clearSession() {
    ["session", "local"].forEach(function (kind) {
      const store = getStore(kind);
      Object.keys(KEYS).forEach(function (name) {
        try { if (store) store.removeItem(KEYS[name]); } catch (e) { /* ignore */ }
      });
    });
    Object.keys(KEYS).forEach(function (name) { delete memory[KEYS[name]]; });
  }

  function write(values, remember) {
    clearSession();
    const store = getStore(remember ? "local" : "session");
    Object.keys(values).forEach(function (key) {
      try {
        if (!store) throw new Error("no storage");
        store.setItem(key, values[key]);
      } catch (e) {
        memory[key] = values[key];     // lasts only until the page is reloaded
      }
    });
  }

  function storeWhereToken() {
    // keep the user cache in the same place as the token
    const kinds = ["session", "local"];
    for (let i = 0; i < kinds.length; i++) {
      const store = getStore(kinds[i]);
      try { if (store && store.getItem(KEYS.token) !== null) return kinds[i]; } catch (e) { /* next */ }
    }
    return "memory";
  }

  /* ---------- change listeners (the navigation redraws when you sign in / out) ---------- */
  const listeners = [];
  function onChange(callback) { if (typeof callback === "function") listeners.push(callback); }
  function notify() {
    listeners.forEach(function (callback) {
      try { callback(); } catch (e) { /* a broken listener must not break sign-in */ }
    });
  }

  /* ---------- reading the session ---------- */
  function getToken() { return read(KEYS.token); }

  function getExpiresAt() {
    const raw = Number(read(KEYS.expiresAt));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  function hasExpired() {
    const at = getExpiresAt();
    return at > 0 && Date.now() >= at;
  }

  function isAuthenticated() {
    return Boolean(getToken()) && !hasExpired();
  }

  function getUser() {
    try {
      const raw = read(KEYS.user);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function hasRole(role) {
    const user = getUser();
    return Boolean(user) && user.role === role;
  }
  function isAdmin() { return hasRole("admin"); }

  function roleLabel(role) {
    return (cfg.ROLE_LABELS && cfg.ROLE_LABELS[role]) || role || "Detective";
  }

  function saveUser(user) {
    const where = storeWhereToken();
    const store = where === "memory" ? null : getStore(where);
    const text = JSON.stringify(user);
    try {
      if (!store) throw new Error("no storage");
      store.setItem(KEYS.user, text);
    } catch (e) {
      memory[KEYS.user] = text;
    }
  }

  /* ---------- redirects ---------- */
  // Only plain page names of THIS site are accepted as a "next" target
  // (stops "?next=https://evil.example" open redirects).
  function safeNext(next, fallback) {
    if (typeof next === "string" && /^[A-Za-z0-9_-]+\.html(\?[A-Za-z0-9_=&%.-]*)?$/.test(next)) return next;
    return fallback;
  }

  function currentPage() {
    const file = window.location.pathname.split("/").pop() || PAGES.home;
    return file + window.location.search;
  }

  function goToLogin(options) {
    const o = options || {};
    const params = new URLSearchParams();
    if (o.next) params.set("next", o.next);
    if (o.reason) params.set("reason", o.reason);
    const qs = params.toString();
    window.location.replace(PAGES.login + (qs ? "?" + qs : ""));
  }

  function goHome(reason) {
    window.location.replace(PAGES.home + (reason ? "?reason=" + encodeURIComponent(reason) : ""));
  }

  /* ---------- talking to the backend ---------- */
  async function fetchCurrentUser(options) {
    const silent = Boolean(options && options.silent);
    try {
      const user = await window.Api.get("/auth/me", { silent401: silent });
      saveUser(user);
      return user;
    } catch (err) {
      if (silent && (err.status === 401 || err.status === 403)) {
        clearSession();
        notify();
      }
      throw err;
    }
  }

  async function login(identifier, password, remember) {
    const token = await window.Api.postForm(
      "/auth/login",
      { username: String(identifier).trim(), password: password },
      { auth: false }
    );
    write(
      {
        [KEYS.token]: token.access_token,
        [KEYS.expiresAt]: String(Date.now() + Number(token.expires_in || 0) * 1000),
      },
      Boolean(remember)
    );
    try {
      const user = await fetchCurrentUser({ silent: true });
      notify();
      return user;
    } catch (err) {
      clearSession();
      notify();
      throw err;
    }
  }

  function register(data) {
    return window.Api.post(
      "/auth/register",
      {
        email: String(data.email).trim(),
        username: String(data.username).trim(),
        password: data.password,
      },
      { auth: false }
    );
  }

  function logout() {
    clearSession();
    notify();
    goHome("logout");
  }

  /* ---------- protecting pages ---------- */
  function setLoadingOverlay(state, message) {
    const overlay = document.getElementById("page-loading");
    if (!overlay) return;
    if (state === "done") { overlay.remove(); return; }
    overlay.replaceChildren();
    const box = document.createElement("div");
    box.className = "page-loading__box";
    const text = document.createElement("p");
    text.textContent = message;
    box.appendChild(text);
    if (state === "error") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.className = "btn btn--sm";
      retry.textContent = "Try again";
      retry.addEventListener("click", function () { window.location.reload(); });
      box.appendChild(retry);
    }
    overlay.appendChild(box);
  }

  async function requireAuth(options) {
    const wantedRole = options && options.role;

    if (!isAuthenticated()) {
      const hadToken = Boolean(getToken());
      clearSession();
      notify();
      goToLogin({ next: currentPage(), reason: hadToken ? "expired" : "auth" });
      return null;
    }

    let user;
    try {
      user = await fetchCurrentUser();
    } catch (err) {
      if (err.status === 401) return null;            // unauthorized handler is already redirecting
      if (err.status === 403) {
        clearSession();
        notify();
        goToLogin({ reason: "inactive" });
        return null;
      }
      setLoadingOverlay("error", err.message);        // server down: say so, offer a retry
      return null;
    }

    if (wantedRole && user.role !== wantedRole) {
      goHome("forbidden");
      return null;
    }
    setLoadingOverlay("done");
    return user;
  }

  function redirectIfAuthenticated() {
    if (isAuthenticated()) {
      window.location.replace(PAGES.afterLogin);
      return true;
    }
    return false;
  }

  /* ---------- a 401 on a request that carried a token: the session is over ---------- */
  window.Api.setTokenProvider(function () { return isAuthenticated() ? getToken() : null; });
  window.Api.setUnauthorizedHandler(function () {
    const protectedPage = document.body && document.body.dataset.auth === "required";
    clearSession();
    notify();
    if (protectedPage) goToLogin({ next: currentPage(), reason: "expired" });
  });

  window.Auth = Object.freeze({
    login: login,
    register: register,
    logout: logout,
    isAuthenticated: isAuthenticated,
    getToken: getToken,
    getUser: getUser,
    isAdmin: isAdmin,
    hasRole: hasRole,
    roleLabel: roleLabel,
    fetchCurrentUser: fetchCurrentUser,
    requireAuth: requireAuth,
    redirectIfAuthenticated: redirectIfAuthenticated,
    goToLogin: goToLogin,
    safeNext: safeNext,
    onChange: onChange,
  });
})();
