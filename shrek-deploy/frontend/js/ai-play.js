/* =====================================================================
   ai-play.js  -  ai-play.html?id=<story id>: PLAY a story written by the AI,
   like the main game: visit locations, search for clues, study suspects,
   accuse the killer, get an ending.   PROTECTED page.

   Backend calls (all under /ai/my-stories/{id}/play, all owner-only):
     POST   /play            start or resume       -> state
     POST   /play/search     search this location  -> state
     POST   /play/move       { scene }             -> state
     POST   /play/accuse     { suspect }           -> state (closes the case)
     DELETE /play            start over
   The SERVER runs the game and keeps the secrets: the killer, the explanation,
   the ending and each clue's relevance only arrive once the case is closed.
   All text is inserted with textContent (UI.el), never as HTML.
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const root = document.getElementById("play-root");
  const heading = document.getElementById("play-heading");
  const storyId = new URLSearchParams(window.location.search).get("id");
  const base = "/ai/my-stories/" + encodeURIComponent(storyId || "") + "/play";

  function link(label, href, className) {
    return el("a", { class: "btn " + (className || ""), href: href }, el("span", { class: "btn__label", text: label }));
  }

  function fail(err) {
    const box = el("div", { class: "alert-region" });
    root.replaceChildren(box, link("Back to my stories", cfg.PAGES.aiGenerator, "btn--paper"));
    window.UI.showAlert(box, "error", err.message);
  }

  async function load() {
    if (!/^\d+$/.test(storyId || "")) {
      fail({ message: "No story was chosen. Open one from your list of stories." });
      return;
    }
    root.replaceChildren(el("p", { class: "loading-note", role: "status" },
      el("span", { class: "spinner", "aria-hidden": "true" }), " Opening the case file\u2026"));
    try {
      render(await window.Api.post(base, {}));
    } catch (err) {
      fail(err);
    }
  }

  /* send an action, then draw the new state. `message` box shows errors. */
  async function act(path, body, message, busyButton, busyText) {
    window.UI.clearAlert(message);
    setBusy(true);
    if (busyButton) window.UI.setLoading(busyButton, true, busyText);
    try {
      render(await window.Api.post(base + path, body === undefined ? {} : body));
    } catch (err) {
      if (busyButton) window.UI.setLoading(busyButton, false);
      setBusy(false);
      window.UI.showAlert(message, "error", err.message);
    }
  }

  function setBusy(isBusy) {
    root.querySelectorAll("button, input").forEach(function (n) { n.disabled = isBusy ? true : n.dataset.locked === "1"; });
  }

  /* ---------- pieces ---------- */
  function progress(state) {
    return el("div", { class: "progress-strip", role: "group", "aria-label": "Case progress" },
      el("span", { class: "progress-strip__item", text: "Clues: " + state.clues.length + " / " + state.total_clues }),
      el("span", { class: "progress-strip__item", text: "Moves: " + state.moves_count }),
      el("span", { class: "progress-strip__item", text: state.scene.title }),
      el("span", { class: "progress-strip__item", text: state.status === "active" ? "Case open" : "Case closed" })
    );
  }

  function caseNote(state) {
    const fresh = state.moves_count === 0 && state.clues.length === 0;
    const d = el("details", { class: "note ai-case" },
      el("summary", { text: "The case: " + state.title }),
      el("p", { class: "eyebrow", text: state.setting }),
      el("p", { text: state.introduction }),
      el("p", {}, el("strong", { text: "Victim: " + state.victim.name + ". " }), document.createTextNode(state.victim.description))
    );
    if (fresh) d.setAttribute("open", "");
    return d;
  }

  function scenePanel(state, message) {
    const sc = state.scene;
    const card = el("article", { class: "note story-scene", "aria-labelledby": "scene-title" },
      el("p", { class: "eyebrow", text: "You are at" }),
      el("h2", { class: "story-scene__title", id: "scene-title", tabindex: "-1", text: sc.title }),
      el("p", { class: "story-scene__text", text: sc.description })
    );
    return card;
  }

  function actions(state, message) {
    if (state.status !== "active") return null;
    const list = el("ul", { class: "choice-list" });
    const sc = state.scene;

    const searchBtn = el("button", { class: "choice-btn choice-btn--search", type: "button", id: "search-btn" },
      el("span", { class: "choice-btn__arrow", "aria-hidden": "true", text: "\uD83D\uDD0D" }),
      el("span", { class: "choice-btn__text", text: sc.clues_left > 0 ? "Search this place for clues" : "Nothing more to find here" })
    );
    if (sc.clues_left === 0) { searchBtn.disabled = true; searchBtn.dataset.locked = "1"; }
    searchBtn.addEventListener("click", function () { act("/search", undefined, message, null); });
    list.append(el("li", {}, searchBtn));

    state.moves.forEach(function (m) {
      const b = el("button", { class: "choice-btn", type: "button", "data-scene": String(m.index) },
        el("span", { class: "choice-btn__arrow", "aria-hidden": "true", text: "\u279C" }),
        el("span", { class: "choice-btn__text", text: "Go to " + m.title + (m.visited ? " (visited)" : "") })
      );
      b.addEventListener("click", function () { b.classList.add("is-chosen"); act("/move", { scene: m.index }, message, null); });
      list.append(el("li", {}, b));
    });

    return el("section", { class: "story-choices", "aria-labelledby": "choices-title" },
      el("h3", { id: "choices-title", text: "What will you do?" }), list);
  }

  function notebook(state) {
    const grid = el("div", { class: "clue-grid" });
    state.clues.forEach(function (c) {
      const card = el("article", { class: "clue-card clue-card--found" },
        el("div", { class: "clue-card__top" },
          el("img", { class: "clue-card__icon", src: "assets/illustrations/magnifier.svg", alt: "", width: "40", height: "40" }),
          el("span", { class: "badge", text: "Clue " + c.number })
        ),
        el("p", { class: "clue-card__text", text: c.description }),
        el("p", { class: "clue-card__place", text: "Found in: " + c.scene })
      );
      if (c.relevance) card.append(el("p", { class: "clue-card__text" }, el("strong", { text: "Why it matters: " }), document.createTextNode(c.relevance)));
      grid.append(card);
    });
    const hidden = state.total_clues - state.clues.length;
    if (hidden > 0) {
      grid.append(el("article", { class: "clue-card clue-card--locked" },
        el("div", { class: "clue-card__top" }, el("img", { class: "clue-card__icon", src: "assets/illustrations/key.svg", alt: "", width: "40", height: "40" })),
        el("p", { class: "clue-card__text", text: hidden + (hidden === 1 ? " clue is" : " clues are") + " still hidden. Explore the other locations." })
      ));
    }
    return el("section", { class: "notebook", "aria-labelledby": "notebook-title" },
      el("h2", { id: "notebook-title", text: "Your notebook" }), grid);
  }

  function suspectsPanel(state) {
    const grid = el("div", { class: "suspect-grid" });
    state.suspects.forEach(function (s) {
      grid.append(el("article", { class: "note suspect-card" },
        el("h3", { class: "suspect-card__name", text: s.name }),
        el("p", { class: "suspect-card__desc", text: s.description }),
        el("dl", { class: "label-list" },
          el("div", {}, el("dt", { text: "Motive" }), el("dd", { text: s.motive })),
          el("div", {}, el("dt", { text: "Alibi" }), el("dd", { text: s.alibi }))
        )
      ));
    });
    return el("section", { "aria-labelledby": "suspects-title" }, el("h2", { id: "suspects-title", text: "Suspects" }), grid);
  }

  function accusationBoard(state, message) {
    if (state.status !== "active") return null;
    const board = el("section", { class: "note accuse-board", id: "accuse", "aria-labelledby": "accuse-title" },
      el("h2", { id: "accuse-title", text: "Accuse a suspect" }));
    const enough = state.can_accuse;
    board.append(el("p", {
      class: enough ? "" : "accuse-board__locked",
      text: enough
        ? "Name the person you think is the killer. You can only accuse once."
        : "You need at least " + state.min_clues_to_accuse + " clues before you can accuse anyone. You have " + state.clues.length + ".",
    }));

    const form = el("form", { class: "accuse-form", novalidate: true });
    const fieldset = el("fieldset", { class: "suspect-picker" }, el("legend", { class: "visually-hidden", text: "Suspects" }));
    state.suspects.forEach(function (s) {
      const input = el("input", { type: "radio", name: "suspect", value: String(s.index), id: "pick-" + s.index });
      if (!enough) { input.disabled = true; input.dataset.locked = "1"; }
      fieldset.append(el("label", { class: "suspect-pick", for: "pick-" + s.index },
        input, el("span", { class: "suspect-pick__name", text: s.name }), el("span", { class: "suspect-pick__desc", text: s.description })));
    });
    const error = el("p", { class: "field__error", "aria-live": "polite" });
    const submit = window.UI.button("Accuse", "btn--danger");
    submit.type = "submit";
    if (!enough) { submit.disabled = true; submit.dataset.locked = "1"; }
    const confirmBox = el("div", { class: "alert-region", "aria-live": "polite" });
    form.append(fieldset, error, submit);

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      error.textContent = "";
      const chosen = form.querySelector('input[name="suspect"]:checked');
      if (!chosen) { error.textContent = "Choose a suspect first."; return; }
      const suspect = state.suspects[Number(chosen.value)];
      const yes = window.UI.button("Yes, accuse " + suspect.name, "btn--sm btn--danger");
      const no = window.UI.button("Not yet", "btn--sm btn--paper");
      confirmBox.replaceChildren(el("div", { class: "alert alert--warning", role: "alert" },
        el("span", { text: "Accuse " + suspect.name + "? This closes the case and cannot be undone. " }), yes, " ", no));
      no.addEventListener("click", function () { window.UI.clearAlert(confirmBox); submit.focus(); });
      yes.addEventListener("click", function () { act("/accuse", { suspect: suspect.index }, message, yes, "Accusing\u2026"); });
      yes.focus();
    });

    board.append(form, confirmBox);
    return board;
  }

  function resultPanel(state) {
    if (state.status !== "completed" || !state.result) return null;
    const r = state.result;
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    const again = window.UI.button("Play again", "btn--secondary");
    again.addEventListener("click", async function () {
      window.UI.setLoading(again, true, "Resetting\u2026");
      try {
        await window.Api.delete(base);
        await load();
      } catch (err) {
        window.UI.setLoading(again, false);
        window.UI.showAlert(message, "error", err.message);
      }
    });
    return el("section", { class: "note ending-card " + (r.correct ? "note--green" : "note--terracotta"), "aria-labelledby": "ending-title" },
      el("span", { class: "stamp " + (r.correct ? "stamp--green" : ""), "aria-hidden": "true", text: r.correct ? "Case closed" : "Case went cold" }),
      el("p", { class: "eyebrow", text: r.correct ? "You solved it!" : "Wrong suspect" }),
      el("h2", { id: "ending-title", tabindex: "-1", text: "The killer: " + r.killer }),
      el("p", { class: "ending-card__accused", text: "You accused: " + r.accused + "." }),
      el("p", {}, el("strong", { text: "How it happened: " }), document.createTextNode(r.explanation)),
      el("p", { class: "ending-card__text", text: r.ending }),
      message,
      el("div", { class: "game-actions" }, again, link("Back to my stories", cfg.PAGES.aiGenerator, "btn--paper"))
    );
  }

  /* ---------- the whole screen ---------- */
  function render(state) {
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    if (state.message) {
      window.UI.showAlert(message, state.status === "completed" && state.result && !state.result.correct ? "error" : "success", state.message);
    }
    heading.textContent = state.title;

    const parts = [
      progress(state),
      caseNote(state),
      state.status === "active" ? scenePanel(state, message) : null,
      message,
      actions(state, message),
      resultPanel(state),
      notebook(state),
      suspectsPanel(state),
      accusationBoard(state, message),
    ].filter(Boolean);
    root.replaceChildren.apply(root, parts);

    const focusTarget = document.getElementById(state.status === "active" ? "scene-title" : "ending-title");
    if (focusTarget) focusTarget.focus({ preventScroll: state.status === "active" });
    if (state.status === "completed") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  document.addEventListener("auth:ready", load);
})();
