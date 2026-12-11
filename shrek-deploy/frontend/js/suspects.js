/* =====================================================================
   suspects.js  -  suspects.html: portraits and files of the suspects.
   PROTECTED page.

   Backend calls: GET /api/suspects   and   GET /api/suspects/{id}
   (the backend never sends who is guilty).  suspects.html?id=<suspect_id>
   opens that suspect's full file at the top.
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const root = document.getElementById("suspects-root");
  const params = new URLSearchParams(window.location.search);
  let currentUser = null;

  const PORTRAITS = ["assets/illustrations/crown-broken.svg", "assets/illustrations/seal.svg", "assets/illustrations/footprints.svg"];

  function fileCard(suspect, index, accusedId, isDetail) {
    const accused = accusedId === suspect.id;
    const card = el("article", { class: "note suspect-card" + (isDetail ? " suspect-card--detail" : ""), id: "suspect-" + suspect.id },
      accused ? el("span", { class: "stamp", "aria-hidden": "true", text: "Accused" }) : null,
      el("img", { class: "suspect-card__portrait", src: PORTRAITS[index % PORTRAITS.length], alt: "", width: "72", height: "72" }),
      el("h2", { class: "suspect-card__name", text: suspect.name }),
      el("p", { class: "suspect-card__desc", text: suspect.description }),
      el("dl", { class: "label-list" },
        el("div", {}, el("dt", { text: "Motive" }), el("dd", { text: suspect.motive })),
        el("div", {}, el("dt", { text: "Alibi" }), el("dd", { text: suspect.alibi }))
      )
    );
    if (accused) card.append(el("p", { class: "suspect-card__note", text: "You accused this suspect." }));
    if (!isDetail) {
      card.append(el("a", { class: "btn btn--sm btn--paper", href: cfg.PAGES.suspects + "?id=" + encodeURIComponent(suspect.id) },
        el("span", { class: "btn__label", text: "Open full file" })));
    }
    return card;
  }

  async function render() {
    window.Game.showLoading(root, "Gathering the suspects\u2026");
    const wantedId = params.get("id");
    let suspects, detail = null, detailError = null, session = null;
    try {
      [suspects, session] = await Promise.all([window.Game.getSuspects(), window.Game.findSession(currentUser)]);
      if (wantedId) {
        try { detail = await window.Game.getSuspect(wantedId); }
        catch (err) { if (err.status === 404) detailError = err; else throw err; }
      }
    } catch (err) {
      const box = el("div", { class: "alert-region" });
      root.replaceChildren(box);
      window.Game.showLoadError(box, err, render);
      return;
    }

    const accusedId = session ? session.accused_suspect_id : null;
    const parts = [];

    if (detailError) {
      const box = el("div", { class: "alert-region" });
      window.UI.showAlert(box, "error", "There is no suspect with that name in the case file.");
      parts.push(box);
    }
    if (detail) {
      const index = Math.max(0, suspects.findIndex(function (s) { return s.id === detail.id; }));
      parts.push(
        el("section", { class: "suspect-detail", "aria-label": "Full file" },
          fileCard(detail, index, accusedId, true),
          el("a", { class: "btn btn--paper", href: cfg.PAGES.suspects }, el("span", { class: "btn__label", text: "Back to all suspects" }))
        )
      );
    }

    const grid = el("div", { class: "suspect-grid" });
    if (!suspects.length) grid.append(el("p", { text: "The case file has no suspects yet." }));
    suspects.forEach(function (s, i) {
      if (detail && detail.id === s.id) return;           // already shown above
      grid.append(fileCard(s, i, accusedId, false));
    });
    parts.push(grid);

    parts.push(el("p", { class: "suspects-foot" },
      "Ready to name the culprit? ",
      el("a", { href: cfg.PAGES.investigation + "#accuse", text: "Go to the accusation board" }),
      "."
    ));

    root.replaceChildren.apply(root, parts);
    if (detail) document.getElementById("suspect-" + detail.id).scrollIntoView({ block: "center" });
  }

  document.addEventListener("auth:ready", function (event) {
    currentUser = event.detail.user;
    render();
  });
})();
