/* =====================================================================
   story-view.js  -  one shared way to show an AI story (title, intro,
   victim, suspects, clues, reveal/solution). Used by ai-generator.html
   (my own stories) and friend-stories.html (a friend's stories).

     StoryView.render(container, story, {
       playHref:   "ai-play.html?id=5" | null   // owner only; null = no play bar
       onReveal:   async (story) => fullStory    // loads the version WITH the solution
       onPrivacy:  async (isPrivate) => story    // owner only; omit = no privacy switch
       note:       "text"                        // optional info line (e.g. "You are reading ...")
     })

   Text always goes in with textContent (UI.el): never as HTML.
   ===================================================================== */
(function () {
  "use strict";

  const el = window.UI.el;
  const DIFFICULTY_LABEL = { easy: "Easy", medium: "Medium", hard: "Hard" };

  function formatDateTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function section(title, id) {
    return el("section", { class: "ai-section", "aria-labelledby": id }, el("h3", { id: id, text: title }));
  }

  function privacySwitch(story, opts) {
    const box = el("div", { class: "ai-privacy" });
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    const input = el("input", { type: "checkbox", id: "story-private" });
    input.checked = Boolean(story.is_private);
    input.addEventListener("change", async function () {
      const wanted = input.checked;
      window.UI.clearAlert(message);
      input.disabled = true;
      try {
        const updated = await opts.onPrivacy(wanted);
        story.is_private = updated.is_private;
        input.checked = Boolean(updated.is_private);
        hint.textContent = hintText(updated.is_private);
      } catch (err) {
        input.checked = !wanted;                         // the server said no: show the truth
        window.UI.showAlert(message, "error", err.message);
      } finally {
        input.disabled = false;
      }
    });
    const hint = el("span", { class: "ai-privacy__hint", text: hintText(story.is_private) });
    box.append(el("label", { class: "checkbox", for: "story-private" }, input, el("span", { text: "Private story" })), hint, message);
    return box;
  }

  function hintText(isPrivate) {
    return isPrivate ? "Friends cannot read this story." : "Your friends can read this story.";
  }

  function revealPanel(story, container, opts) {
    const message = el("div", { class: "alert-region", "aria-live": "polite" });
    const reveal = window.UI.button("Reveal the solution", "btn--danger");
    reveal.addEventListener("click", async function () {
      window.UI.clearAlert(message);
      window.UI.setLoading(reveal, true, "Opening the envelope\u2026");
      try {
        render(container, await opts.onReveal(story), opts, { keepScroll: true });
      } catch (err) {
        window.UI.setLoading(reveal, false);
        window.UI.showAlert(message, "error", err.message);
      }
    });
    return el("section", { class: "note note--dashed ai-reveal", "aria-labelledby": "reveal-title" },
      el("h3", { id: "reveal-title", text: "Ready to solve it?" }),
      el("p", { text: "Think about who had the motive and the opportunity, and which clue points to them. When you are ready, open the sealed envelope. This shows the killer, the explanation and the ending." }),
      message, reveal
    );
  }

  function solutionPanel(story) {
    return el("section", { class: "ai-solution", "aria-labelledby": "solution-title" },
      el("div", { class: "note note--green ai-solution__card" },
        el("span", { class: "stamp stamp--green", "aria-hidden": "true", text: "Case closed" }),
        el("p", { class: "eyebrow", text: "The solution" }),
        el("h3", { id: "solution-title", text: "The killer: " + story.solution.killer }),
        el("p", { text: story.solution.explanation })
      ),
      el("div", { class: "note ai-ending" },
        el("p", { class: "eyebrow", text: "The ending" }),
        el("p", { text: story.ending })
      )
    );
  }

  function render(container, story, opts, flags) {
    opts = opts || {};
    const parts = [];

    const heading = el("h2", { class: "ai-story__title", id: "story-title", tabindex: "-1", text: story.title });
    parts.push(el("header", { class: "ai-story__head" },
      el("p", { class: "eyebrow", text: story.setting }),
      heading,
      el("div", { class: "ai-story__meta" },
        el("span", { class: "badge", text: DIFFICULTY_LABEL[story.difficulty] || story.difficulty }),
        el("span", { class: "badge badge--medium", text: story.suspect_count + " suspects" }),
        el("span", { class: "ai-story__date", text: formatDateTime(story.created_at) })
      )
    ));

    if (opts.note) parts.push(el("p", { class: "alert alert--info", text: opts.note }));
    if (opts.onPrivacy) parts.push(privacySwitch(story, opts));

    parts.push(el("p", { class: "ai-story__intro", text: story.introduction }));

    if (opts.playHref !== undefined) {
      parts.push(story.playable && opts.playHref
        ? el("div", { class: "note note--lavender ai-playbar" },
            el("div", {},
              el("h3", { text: "Play this case" }),
              el("p", { text: "Visit the locations, search for clues, question the suspects and accuse the killer, just like in the main game." })
            ),
            el("a", { class: "btn btn--lg", id: "play-link", href: opts.playHref }, el("span", { class: "btn__label", text: "Play" }))
          )
        : el("p", { class: "alert alert--info", text: "This story was made before play mode existed, so it can only be read. Generate a new story to play it." }));
    }

    parts.push(el("div", { class: "note note--lavender ai-victim" },
      el("p", { class: "eyebrow", text: "The victim" }),
      el("h3", { text: story.victim.name }),
      el("p", { text: story.victim.description })
    ));

    const suspects = section("Suspects", "suspects-title");
    const sGrid = el("div", { class: "suspect-grid" });
    story.suspects.forEach(function (s) {
      sGrid.append(el("article", { class: "note suspect-card" },
        el("h4", { class: "suspect-card__name", text: s.name }),
        el("p", { class: "suspect-card__desc", text: s.description }),
        el("dl", { class: "label-list" },
          el("div", {}, el("dt", { text: "Motive" }), el("dd", { text: s.motive })),
          el("div", {}, el("dt", { text: "Alibi" }), el("dd", { text: s.alibi }))
        )
      ));
    });
    suspects.append(sGrid);
    parts.push(suspects);

    const clues = section("Clues", "clues-title");
    const cGrid = el("div", { class: "clue-grid" });
    story.clues.forEach(function (c, i) {
      const card = el("article", { class: "clue-card clue-card--found" },
        el("div", { class: "clue-card__top" },
          el("img", { class: "clue-card__icon", src: "assets/illustrations/magnifier.svg", alt: "", width: "40", height: "40" }),
          el("span", { class: "badge", text: "Clue " + (i + 1) })
        ),
        el("p", { class: "clue-card__text", text: c.description })
      );
      if (c.relevance) card.append(el("p", { class: "clue-card__place", text: "Why it matters: " + c.relevance }));
      cGrid.append(card);
    });
    clues.append(cGrid);
    parts.push(clues);

    parts.push(story.solution_revealed ? solutionPanel(story) : revealPanel(story, container, opts));

    container.replaceChildren.apply(container, parts);
    heading.focus({ preventScroll: true });
    if (!(flags && flags.keepScroll)) container.scrollIntoView({ behavior: "smooth", block: "start" });
    if (typeof opts.afterRender === "function") opts.afterRender(story);
  }

  window.StoryView = Object.freeze({ render: render, DIFFICULTY_LABEL: DIFFICULTY_LABEL, formatDateTime: formatDateTime });
})();
