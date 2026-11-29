/* =====================================================================
   investigation.js  -  investigation.html: the detective's notebook
   (clues) and the accusation board. PROTECTED page.

   Backend calls (through game-core.js):
     GET  /api/clues[?importance=]      all clues; the session says which are found
     GET  /api/suspects                 the people you can accuse
     POST /api/investigations/{id}/discover { clue_id }
     POST /api/investigations/{id}/accuse   { suspect_id }
   Rules enforced by the BACKEND (the page only mirrors them to explain them):
     - a clue can only be found while the story is in the clue's own scene
     - at least 3 different clues are needed before accusing
     - one accusation per case
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const root = document.getElementById("investigation-root");
  const MIN = window.Game.MIN_CLUES_FOR_ACCUSATION;

  let currentUser = null;
  let importanceFilter = "";          // "" | "high" | "medium" | "low"
  let lastAccusation = null;          // result of an accusation made on this page

  async function render() {
    window.Game.showLoading(root, "Opening the notebook\u2026");

    let session, visibleClues, allClues, suspects, scene;
    try {
      session = await window.Game.ensureSession(currentUser);
      const filters = importanceFilter ? { importance: importanceFilter } : undefined;
      [visibleClues, allClues, suspects, scene] = await Promise.all([
        window.Game.getClues(filters),
        importanceFilter ? window.Game.getClues() : null,
        window.Game.getSuspects(),
        window.Game.getScene(session.current_scene_id),
      ]);
      if (!allClues) allClues = visibleClues;
    } catch (err) {
      const box = el("div", { class: "alert-region" });
      root.replaceChildren(box);
      window.Game.showLoadError(box, err, render);
      return;
    }

    const active = session.status === "active";
    const found = new Set(session.discovered_clue_ids);
    const count = session.discovered_clue_ids.length;
    const message = el("div", { class: "alert-region", "aria-live": "polite" });

    function setBusy(isBusy) {
      root.querySelectorAll("button").forEach(function (b) { b.disabled = isBusy; });
    }

    /* ----- progress ----- */
    const pct = Math.min(100, Math.round((count / Math.max(allClues.length, 1)) * 100));
    const meter = el("div", { class: "meter", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(allClues.length), "aria-valuenow": String(count), "aria-label": "Clues found" },
      el("div", { class: "meter__fill", style: "width:" + pct + "%" })
    );
    const summary = el("section", { class: "note note--lavender notebook-summary", "aria-labelledby": "summary-title" },
      el("h2", { id: "summary-title", text: "Your notebook" }),
      el("p", { class: "notebook-summary__count", text: count + " of " + allClues.length + " clues found" }),
      meter,
      el("p", { class: "notebook-summary__where" },
        el("strong", { text: "You are now at: " }),
        document.createTextNode(scene.location + " \u2014 " + scene.title + ". "),
        el("a", { href: cfg.PAGES.story, text: active ? "Go back to the story to search or move on." : "Read your ending." })
      )
    );

    /* ----- filter ----- */
    const select = el("select", { class: "input input--select", id: "importance-filter" },
      el("option", { value: "", text: "All clues" }),
      el("option", { value: "high", text: "Key evidence" }),
      el("option", { value: "medium", text: "Useful" }),
      el("option", { value: "low", text: "Minor details" })
    );
    select.value = importanceFilter;
    select.addEventListener("change", function () { importanceFilter = select.value; render(); });
    const filter = el("div", { class: "filter-row" },
      el("label", { for: "importance-filter", text: "Show" }), select
    );

    /* ----- clue cards ----- */
    const grid = el("div", { class: "clue-grid" });
    if (!visibleClues.length) grid.append(el("p", { text: "No clues match this filter." }));
    visibleClues.forEach(function (clue) {
      const isFound = found.has(clue.id);
      const here = clue.related_scene_id === session.current_scene_id;
      grid.append(window.Game.renderClueCard(clue, {
        discovered: isFound,
        canDiscover: active && !isFound && here,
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
      }));
    });

    const notebook = el("section", { class: "notebook", "aria-labelledby": "clues-title" },
      el("div", { class: "notebook__head" }, el("h2", { id: "clues-title", text: "Clues" }), filter),
      el("p", { class: "notebook__hint", text: "A clue can only be searched for while the story is in the place where it hides. Follow the story to reach new places." }),
      grid
    );

    root.replaceChildren(summary, message, notebook, accusationBoard(session, suspects, count, active, message, setBusy));
    if (window.location.hash === "#accuse") {
      const target = document.getElementById("accuse");
      if (target) target.scrollIntoView();
    }
  }

  /* ---------- the accusation board ---------- */
  function accusationBoard(session, suspects, count, active, message, setBusy) {
    const board = el("section", { class: "note accuse-board", id: "accuse", "aria-labelledby": "accuse-title", tabindex: "-1" },
      el("h2", { id: "accuse-title", text: "Accuse a suspect" })
    );

    if (lastAccusation) {
      const ok = lastAccusation.correct;
      board.append(
        el("div", { class: "alert " + (ok ? "alert--success" : "alert--error"), role: "status" }, lastAccusation.message),
        el("p", { text: "Keep reading the story to the final scene to see how your investigation ends." }),
        el("a", { class: "btn", href: cfg.PAGES.story }, el("span", { class: "btn__label", text: "Back to the story" }))
      );
      return board;
    }

    if (session.accused_suspect_id) {
      const who = suspects.filter(function (s) { return s.id === session.accused_suspect_id; })[0];
      board.append(
        el("p", { text: "You have accused " + (who ? who.name : "a suspect") + ". An accusation can only be made once per case." }),
        el("a", { class: "btn", href: cfg.PAGES.story }, el("span", { class: "btn__label", text: active ? "Back to the story" : "Read your ending" }))
      );
      return board;
    }

    if (!active) {
      board.append(el("p", { text: "This case is closed." }));
      return board;
    }

    const enough = count >= MIN;
    board.append(el("p", {
      class: enough ? "" : "accuse-board__locked",
      text: enough
        ? "Choose the person you think killed King Harold. You can only accuse once, so be sure."
        : "You need at least " + MIN + " different clues before you can accuse anyone. You have " + count + ".",
    }));

    const form = el("form", { class: "accuse-form", novalidate: true });
    const fieldset = el("fieldset", { class: "suspect-picker" },
      el("legend", { class: "visually-hidden", text: "Suspects" })
    );
    suspects.forEach(function (s) {
      const input = el("input", { type: "radio", name: "suspect", value: s.id, id: "pick-" + s.id });
      if (!enough) input.disabled = true;
      fieldset.append(
        el("label", { class: "suspect-pick", for: "pick-" + s.id },
          input,
          el("span", { class: "suspect-pick__name", text: s.name }),
          el("span", { class: "suspect-pick__desc", text: s.description })
        )
      );
    });
    const error = el("p", { class: "field__error", "aria-live": "polite" });
    const submit = window.UI.button("Accuse", "btn--danger");
    submit.type = "submit";
    if (!enough) submit.disabled = true;
    form.append(fieldset, error, submit);

    const confirmBox = el("div", { class: "alert-region", "aria-live": "polite" });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      error.textContent = "";
      const chosen = form.querySelector('input[name="suspect"]:checked');
      if (!chosen) { error.textContent = "Choose a suspect first."; return; }
      const suspect = suspects.filter(function (s) { return s.id === chosen.value; })[0];

      const yes = window.UI.button("Yes, accuse " + suspect.name, "btn--sm btn--danger");
      const no = window.UI.button("Not yet", "btn--sm btn--paper");
      confirmBox.replaceChildren(
        el("div", { class: "alert alert--warning", role: "alert" },
          el("span", { text: "Accuse " + suspect.name + "? This cannot be undone. " }), yes, " ", no)
      );
      no.addEventListener("click", function () { window.UI.clearAlert(confirmBox); submit.focus(); });
      yes.addEventListener("click", async function () {
        window.UI.clearAlert(message);
        setBusy(true);
        window.UI.setLoading(yes, true, "Accusing\u2026");
        try {
          lastAccusation = await window.Game.accuse(session, suspect.id);
          render();
        } catch (err) {
          setBusy(false);
          window.UI.clearAlert(confirmBox);
          window.UI.showAlert(message, "error", err.message);
        }
      });
      yes.focus();
    });

    board.append(form, confirmBox);
    return board;
  }

  document.addEventListener("auth:ready", function (event) {
    currentUser = event.detail.user;
    render();
  });
})();
