/* =====================================================================
   story.js  -  story.html: read the current scene, choose what to do next,
   search for clues in the scene, and reach one of the endings.
   PROTECTED page (data-auth="required").

   Backend calls (through game-core.js):
     GET  /api/scenes/{id}  +  GET /api/scenes/{id}/choices  +  GET /api/clues
     POST /api/sessions/{id}/choices      { choice_id }   -> updated session
     POST /api/investigations/{id}/discover { clue_id }   -> the clue
     GET  /api/sessions/{id}/ending                       -> the ending
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const root = document.getElementById("story-root");
  let currentUser = null;

  function link(label, href, className) {
    return el("a", { class: "btn " + (className || ""), href: href }, el("span", { class: "btn__label", text: label }));
  }

  function progressStrip(session, scene, allClues) {
    return el("div", { class: "progress-strip", role: "group", "aria-label": "Case progress" },
      el("span", { class: "progress-strip__item", text: "Detective: " + session.player_name }),
      el("span", { class: "progress-strip__item", text: "Decisions: " + session.choices_history.length }),
      el("span", { class: "progress-strip__item", text: "Clues: " + session.discovered_clue_ids.length + " / " + allClues.length }),
      el("span", { class: "progress-strip__item", text: scene.location })
    );
  }

  /* ---------- the ending ---------- */
  async function renderEnding(session, suspectsById, holder) {
    window.Game.showLoading(holder, "Working out your ending\u2026");
    let ending, fresh;
    try {
      ending = await window.Game.getEnding(session);
      fresh = await window.Game.findSession(currentUser);
    } catch (err) {
      holder.replaceChildren();
      window.Game.showLoadError(holder, err, function () { renderEnding(session, suspectsById, holder); });
      return;
    }

    const accused = fresh && fresh.accused_suspect_id ? suspectsById[fresh.accused_suspect_id] : null;
    const good = ending.ending_id === "true_detective" || ending.ending_id === "secret_ending";
    const restart = window.UI.button("Start a new case", "btn--secondary");
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    restart.addEventListener("click", async function () {
      window.UI.setLoading(restart, true, "Starting\u2026");
      try {
        await window.Game.restartCase(currentUser);
        window.location.reload();
      } catch (err) {
        window.UI.setLoading(restart, false);
        window.UI.showAlert(message, "error", err.message);
      }
    });

    const card = el("section", { class: "note ending-card " + (good ? "note--green" : "note--terracotta"), "aria-labelledby": "ending-title" },
      el("span", { class: "stamp " + (good ? "stamp--green" : ""), "aria-hidden": "true", text: good ? "Case closed" : "Case went cold" }),
      el("p", { class: "eyebrow", text: "Your ending" }),
      el("h2", { id: "ending-title", text: ending.title, tabindex: "-1" }),
      el("p", { class: "ending-card__text", text: ending.description }),
      accused ? el("p", { class: "ending-card__accused", text: "You accused: " + accused.name + "." }) : el("p", { class: "ending-card__accused", text: "You did not accuse anyone." }),
      message,
      el("div", { class: "game-actions" },
        link("Back to the case file", cfg.PAGES.game, "btn--paper"),
        restart
      )
    );
    holder.replaceChildren(card);
    card.querySelector("h2").focus();
  }

  /* ---------- one scene ---------- */
  async function render() {
    window.Game.showLoading(root, "Turning the page\u2026");

    let session, scene, choices, clues, suspects;
    try {
      session = await window.Game.ensureSession(currentUser);
      [scene, choices, clues] = await Promise.all([
        window.Game.getScene(session.current_scene_id),
        window.Game.getChoices(session.current_scene_id),
        window.Game.getClues(),
      ]);
      suspects = scene.is_ending || session.accused_suspect_id ? await window.Game.getSuspects() : [];
    } catch (err) {
      const box = el("div", { class: "alert-region" });
      root.replaceChildren(box);
      window.Game.showLoadError(box, err, render);
      return;
    }

    const active = session.status === "active";
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    const sceneClues = clues.filter(function (c) { return c.related_scene_id === scene.id; });
    const found = new Set(session.discovered_clue_ids);
    const choiceButtons = [];

    function setBusy(isBusy) {
      choiceButtons.forEach(function (b) { b.disabled = isBusy; });
      root.querySelectorAll("[data-clue-id].btn").forEach(function (b) { b.disabled = isBusy; });
    }

    /* the scene text */
    const heading = el("h2", { class: "story-scene__title", id: "scene-title", tabindex: "-1", text: scene.title });
    const sceneCard = el("article", { class: "note story-scene", "aria-labelledby": "scene-title" },
      el("p", { class: "eyebrow", text: scene.location }),
      heading,
      el("p", { class: "story-scene__text", text: scene.description })
    );

    /* clues that can be found in this scene */
    let cluePanel = null;
    if (sceneClues.length) {
      const cards = sceneClues.map(function (clue) {
        return window.Game.renderClueCard(clue, {
          discovered: found.has(clue.id),
          canDiscover: active && !found.has(clue.id),
          onDiscover: async function (c, button) {
            window.UI.clearAlert(message);
            setBusy(true);
            window.UI.setLoading(button, true, "Searching\u2026");
            try {
              await window.Game.discoverClue(session, c.id);
              render();
            } catch (err) {
              window.UI.setLoading(button, false);
              setBusy(false);
              window.UI.showAlert(message, "error", err.message);
            }
          },
        });
      });
      cluePanel = el("section", { class: "story-clues", "aria-labelledby": "clues-title" },
        el("h3", { id: "clues-title", text: "Clues in this scene" }),
        el("div", { class: "clue-grid" }, ...cards)
      );
    }

    /* what to do next */
    let nextPanel;
    if (scene.is_ending || !active) {
      const holder = el("div", { class: "ending-holder" });
      nextPanel = holder;
      if (!active) {
        const byId = {};
        suspects.forEach(function (s) { byId[s.id] = s; });
        renderEnding(session, byId, holder);
      } else {
        const byId = {};
        suspects.forEach(function (s) { byId[s.id] = s; });
        const reveal = window.UI.button("Reveal my ending", "btn--lg");
        reveal.addEventListener("click", function () { renderEnding(session, byId, holder); });
        holder.append(
          el("p", { class: "story-choices__hint", text: "This is the final scene. See how your investigation ended." }),
          reveal
        );
      }
    } else {
      const list = el("ul", { class: "choice-list" });
      choices.forEach(function (choice) {
        const button = el("button", { class: "choice-btn", type: "button" },
          el("span", { class: "choice-btn__arrow", "aria-hidden": "true", text: "\u279C" }),
          el("span", { class: "choice-btn__text", text: choice.choice_text })
        );
        button.addEventListener("click", async function () {
          window.UI.clearAlert(message);
          setBusy(true);
          button.classList.add("is-chosen");
          try {
            await window.Game.makeChoice(session, choice.id);
            await render();
            window.scrollTo({ top: 0, behavior: "smooth" });
          } catch (err) {
            button.classList.remove("is-chosen");
            setBusy(false);
            window.UI.showAlert(message, "error", err.message);
          }
        });
        choiceButtons.push(button);
        list.append(el("li", {}, button));
      });
      nextPanel = el("section", { class: "story-choices", "aria-labelledby": "choices-title" },
        el("h3", { id: "choices-title", text: "What will Shrek do?" }),
        choices.length ? list : el("p", { text: "There is nowhere to go from here. This scene has no choices yet." })
      );
    }

    /* a nudge once the player has enough evidence to accuse someone */
    let nudge = null;
    if (active && !session.accused_suspect_id && session.discovered_clue_ids.length >= window.Game.MIN_CLUES_FOR_ACCUSATION) {
      nudge = el("p", { class: "alert alert--info" },
        "You have enough clues to accuse someone. ",
        el("a", { href: cfg.PAGES.investigation + "#accuse", text: "Go to the accusation" }),
        "."
      );
    }

    root.replaceChildren.apply(root, [progressStrip(session, scene, clues), sceneCard, message, cluePanel, nudge, nextPanel].filter(Boolean));
    if (!scene.is_ending && active) heading.focus({ preventScroll: true });
  }

  document.addEventListener("auth:ready", function (event) {
    currentUser = event.detail.user;
    render();
  });
})();
