/* =====================================================================
   game.js  -  the "case file" dashboard (game.html): a PROTECTED page.

   page.js has already verified the sign-in (GET /auth/me) before the
   "auth:ready" event fires, so `user` is always a real, active account here.
   This page shows the detective badge, the story summary and the progress of
   the player's current session, and links to Story / Investigation / Suspects.
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const root = document.getElementById("game-root");

  function fillBadge(user) {
    document.getElementById("player-name").textContent = user.username;
    document.getElementById("badge-username").textContent = user.username;
    document.getElementById("badge-email").textContent = user.email;
    document.getElementById("badge-since").textContent = window.UI.formatDate(user.created_at);

    const role = document.getElementById("badge-role");
    role.textContent = window.Auth.roleLabel(user.role);
    if (user.role !== "user") {
      const tag = document.createElement("span");
      tag.className = "badge badge--admin";
      tag.textContent = user.role;
      role.append(" ", tag);
    }
    document.getElementById("logout-btn").addEventListener("click", function () {
      window.Auth.logout();
    });
  }

  function stat(label, value) {
    return el("div", { class: "stat" },
      el("dt", { text: label }),
      el("dd", { text: value })
    );
  }

  function link(label, href, className) {
    return el("a", { class: "btn " + (className || ""), href: href }, el("span", { class: "btn__label", text: label }));
  }

  async function render(user) {
    window.Game.showLoading(root, "Opening your case file\u2026");
    let session, story, scene, clues;
    try {
      session = await window.Game.ensureSession(user);
      [story, scene, clues] = await Promise.all([
        window.Game.getStory(),
        window.Game.getScene(session.current_scene_id),
        window.Game.getClues(),
      ]);
    } catch (err) {
      const box = el("div", { class: "alert-region" });
      root.replaceChildren(box);
      window.Game.showLoadError(box, err, function () { render(user); });
      return;
    }

    const finished = session.status === "completed";
    const started = session.choices_history.length > 0;
    const message = el("div", { class: "alert-region", "aria-live": "polite" });

    const stats = el("dl", { class: "stats" },
      stat("Detective", session.player_name),
      stat("Now at", scene.title + " (" + scene.location + ")"),
      stat("Decisions made", String(session.choices_history.length)),
      stat("Clues found", session.discovered_clue_ids.length + " of " + clues.length),
      stat("Case status", finished ? "Closed" : session.accused_suspect_id ? "Accusation made" : "Open")
    );

    const actions = el("div", { class: "game-actions" },
      link(finished ? "Read your ending" : started ? "Continue the story" : "Begin the story", cfg.PAGES.story, "btn--lg"),
      link("Open the notebook", cfg.PAGES.investigation, "btn--secondary"),
      link("Meet the suspects", cfg.PAGES.suspects, "btn--paper")
    );

    /* rename the detective (PATCH /api/sessions/{id}); the backend refuses it once the case is closed */
    const nameInput = el("input", {
      class: "input", id: "rename-input", type: "text", maxlength: "30", value: session.player_name,
      autocomplete: "off", "aria-describedby": "rename-input-error",
    });
    const nameError = el("p", { class: "field__error", id: "rename-input-error", "aria-live": "polite" });
    const renameBtn = window.UI.button("Save name", "btn--sm btn--paper");
    renameBtn.type = "submit";
    const renameForm = el("form", { class: "inline-form", novalidate: true },
      el("label", { for: "rename-input", class: "inline-form__label", text: "Detective name" }),
      el("div", { class: "inline-form__row" }, nameInput, renameBtn),
      nameError
    );
    if (finished) { nameInput.disabled = true; renameBtn.disabled = true; }
    renameForm.addEventListener("submit", async function (event) {
      event.preventDefault();
      window.UI.clearFieldError(nameInput);
      window.UI.clearAlert(message);
      const value = nameInput.value.trim();
      if (!value) { window.UI.setFieldError(nameInput, "Enter a name (1 to 30 characters)."); return; }
      if (value.length > 30) { window.UI.setFieldError(nameInput, "The name can be at most 30 characters."); return; }
      window.UI.setLoading(renameBtn, true, "Saving\u2026");
      try {
        await window.Game.renameSession(session, value);
        window.UI.setLoading(renameBtn, false);
        render(user);
      } catch (err) {
        window.UI.setLoading(renameBtn, false);
        if (err.fieldErrors && err.fieldErrors.player_name) window.UI.setFieldError(nameInput, err.fieldErrors.player_name);
        else window.UI.showAlert(message, "error", err.message);
      }
    });

    /* start over: asks first, because it deletes the old session */
    const restart = window.UI.button("Start a new case", "btn--sm btn--danger");
    restart.addEventListener("click", function () {
      const yes = window.UI.button("Yes, delete my progress", "btn--sm btn--danger");
      const no = window.UI.button("Keep playing", "btn--sm btn--paper");
      const ask = el("div", { class: "alert alert--warning", role: "alert" },
        el("span", { text: "This deletes your current progress (decisions, clues and accusation) and starts the story again. " }),
        yes, " ", no
      );
      message.replaceChildren(ask);
      no.addEventListener("click", function () { window.UI.clearAlert(message); restart.focus(); });
      yes.addEventListener("click", async function () {
        window.UI.setLoading(yes, true, "Starting\u2026");
        try {
          await window.Game.restartCase(user);
          render(user);
        } catch (err) {
          window.UI.showAlert(message, "error", err.message);
        }
      });
      yes.focus();
    });

    root.replaceChildren(
      el("p", { class: "game-story" },
        el("strong", { text: story.title + " " }),
        document.createTextNode("\u2014 " + story.description)
      ),
      message, stats, actions,
      el("div", { class: "game-manage" }, renameForm, el("div", { class: "game-manage__restart" }, restart))
    );
  }

  document.addEventListener("auth:ready", function (event) {
    const user = event.detail.user;
    fillBadge(user);
    render(user);
  });
})();
