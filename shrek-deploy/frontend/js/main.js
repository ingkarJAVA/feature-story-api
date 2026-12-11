/* =====================================================================
   main.js  -  landing page (index.html)
   Adjusts the hero buttons to the sign-in state and shows one-time
   messages (signed out, no permission).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const PAGES = cfg.PAGES;

  const startButton = document.getElementById("start-btn");
  const startLabel = startButton.querySelector(".btn__label");
  const secondary = document.getElementById("secondary-cta");
  const note = document.getElementById("hero-note");
  const ctaButton = document.getElementById("cta-btn");
  const ctaLabel = ctaButton.querySelector(".btn__label");
  const flash = document.getElementById("flash");

  window.UI.flashFromQuery(flash, {
    logout: { type: "success", text: "You have been signed out. Come back soon, detective!" },
    forbidden: { type: "error", text: "You don't have permission to open that page." },
  });

  function showGuest() {
    const target = PAGES.login + "?next=" + encodeURIComponent(PAGES.game) + "&reason=auth";
    startButton.href = target;
    ctaButton.href = target;
    startLabel.textContent = "Start the Mystery";
    ctaLabel.textContent = "Start the Mystery";
    secondary.hidden = false;
    note.textContent = "Sign in to open your own case file.";
  }

  function showPlayer(user) {
    startButton.href = PAGES.game;
    ctaButton.href = PAGES.game;
    startLabel.textContent = "Continue the Mystery";
    ctaLabel.textContent = "Continue the Mystery";
    secondary.hidden = true;
    note.textContent = user && user.username
      ? "Welcome back, " + user.username + ". Your case file is waiting."
      : "Welcome back. Your case file is waiting.";
  }

  function render() {
    if (window.Auth.isAuthenticated()) showPlayer(window.Auth.getUser());
    else showGuest();
  }

  render();

  // If a token is stored, quietly check it with the server so a stale session
  // does not make the page claim you are signed in. (No redirect on this public page.)
  if (window.Auth.isAuthenticated()) {
    window.Auth.fetchCurrentUser({ silent: true }).then(function () {
      render();
      window.Nav.refresh();
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403) {
        render();
        window.Nav.refresh();
      }
      // network error: keep the cached state, the server may just be starting up
    });
  }
})();