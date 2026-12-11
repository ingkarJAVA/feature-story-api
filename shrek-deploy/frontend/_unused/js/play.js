/* =====================================================================
   play.js  -  PLACEHOLDER for the gameplay entry page (play.html)

   This page only proves that login + JWT work and marks the spot where
   the story / investigation pages plug in. It does NOT implement the game.
   It uses:  Shrek.layout.onReady(), Shrek.auth, Shrek.api.get("/auth/me").
   ===================================================================== */
(function (Shrek) {
  "use strict";

  const api = Shrek.api;

  Shrek.layout.onReady(function (info) {
    const user = info.user;
    if (user) {
      document.getElementById("who-name").textContent = user.username;
      document.getElementById("who-email").textContent = user.email;
      document.getElementById("who-role").textContent = user.role;
      document.getElementById("who-id").textContent = String(user.id);
    }

    const button = document.getElementById("check-session");
    const output = document.getElementById("check-output");
    const status = document.getElementById("check-status");

    button.addEventListener("click", async function () {
      status.textContent = "Asking the server...";
      output.hidden = true;
      button.disabled = true;
      try {
        // A protected request: api.js adds "Authorization: Bearer <token>" for us.
        const me = await api.get("/auth/me");
        output.textContent = JSON.stringify(me, null, 2);
        output.hidden = false;
        status.textContent = "The server accepted your token (GET /auth/me answered 200).";
      } catch (err) {
        // A 401 is already handled by api.js (logout + redirect); other errors end up here.
        status.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    });
  });
})(window.Shrek);