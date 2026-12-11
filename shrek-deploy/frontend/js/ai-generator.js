/* =====================================================================
   ai-generator.js  -  ai-generator.html: order a story from the AI,
   read it, reveal the solution, and open earlier stories.
   PROTECTED page (data-auth="required"); the Gemini key is NEVER here:
   the browser only talks to our own backend.

   Backend calls:
     POST /ai/generate-story           { prompt, difficulty, suspect_count }
     GET  /ai/my-stories               -> list of the user's stories
     GET  /ai/my-stories/{id}[?reveal=true]
   Every piece of text that comes from the API or the AI is put into the
   page with textContent (UI.el), never as HTML.
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;

  const form = document.getElementById("ai-form");
  const promptInput = document.getElementById("prompt");
  const promptCount = document.getElementById("prompt-count");
  const countSelect = document.getElementById("suspect-count");
  const submit = document.getElementById("generate-btn");
  const formAlert = document.getElementById("form-alert");
  const loadingBox = document.getElementById("ai-loading");
  const loadingText = document.getElementById("ai-loading-text");
  const storyView = document.getElementById("story-view");
  const storyEmpty = document.getElementById("story-empty");
  const listBox = document.getElementById("stories-list");

  const LOADING_LINES = [
    "The AI is writing your mystery\u2026",
    "Inventing suspects with secrets\u2026",
    "Hiding the clues\u2026",
    "Checking that the alibis don\u2019t add up\u2026",
  ];
  const DIFFICULTY_LABEL = { easy: "Easy", medium: "Medium", hard: "Hard" };

  let busy = false;
  let loadingTimer = null;
  let currentId = null;

  /* ---------- helpers ---------- */
  function formatDateTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function fieldMap() {
    return {
      prompt: { input: promptInput, error: document.getElementById("prompt-error") },
      suspect_count: { input: countSelect, error: document.getElementById("suspect-count-error") },
    };
  }

  function clearErrors() {
    window.UI.clearAlert(formAlert);
    const f = fieldMap();
    Object.keys(f).forEach(function (k) {
      f[k].error.textContent = "";
      f[k].input.removeAttribute("aria-invalid");
    });
  }

  function setBusy(isBusy) {
    busy = isBusy;
    [promptInput, countSelect].forEach(function (i) { i.disabled = isBusy; });
    form.querySelectorAll('input[name="difficulty"]').forEach(function (i) { i.disabled = isBusy; });
    window.UI.setLoading(submit, isBusy, "Writing the story\u2026");
    loadingBox.hidden = !isBusy;
    window.clearInterval(loadingTimer);
    if (isBusy) {
      storyEmpty.hidden = true;
      let n = 0;
      loadingText.textContent = LOADING_LINES[0];
      loadingTimer = window.setInterval(function () {
        n = (n + 1) % LOADING_LINES.length;
        loadingText.textContent = LOADING_LINES[n];
      }, 3500);
    } else {
      storyEmpty.hidden = storyView.childElementCount > 0;
    }
  }

  /* ---------- the story (drawn by the shared story-view.js) ---------- */
  function renderStory(story) {
    currentId = story.id;
    storyEmpty.hidden = true;
    window.StoryView.render(storyView, story, {
      playHref: cfg.PAGES.aiPlay + "?id=" + encodeURIComponent(story.id),
      onReveal: function () {
        return window.Api.get("/ai/my-stories/" + encodeURIComponent(story.id), { query: { reveal: "true" } });
      },
      onPrivacy: async function (isPrivate) {
        const updated = await window.Api.patch("/ai/my-stories/" + encodeURIComponent(story.id) + "/privacy", { is_private: isPrivate });
        loadList();                                   // the list shows the "private" label
        return updated;
      },
    });
  }

  /* ---------- my stories ---------- */
  async function loadList() {

    listBox.replaceChildren(el("p", { class: "loading-note", role: "status" },
      el("span", { class: "spinner", "aria-hidden": "true" }), " Loading your stories\u2026"));
    try {
      const stories = await window.Api.get("/ai/my-stories", { query: { limit: 20 } });
      renderList(stories);
    } catch (err) {
      const box = el("div", { class: "alert-region" });
      listBox.replaceChildren(box);
      window.UI.showAlert(box, "error", err.message);
      const retry = window.UI.button("Try again", "btn--sm btn--paper", loadList);
      box.querySelector(".alert").append(" ", retry);
    }
  }

  function renderList(stories) {
    if (!stories.length) {
      listBox.replaceChildren(el("p", { class: "ai-list__empty", text: "You have not generated any stories yet." }));
      return;
    }
    const ul = el("ul", { class: "story-list" });
    stories.forEach(function (s) {
      const open = el("button", { class: "story-item", type: "button", "data-story-id": String(s.id) },
        el("span", { class: "story-item__title", text: s.title }),
        el("span", { class: "story-item__meta" },
          el("span", { class: "badge", text: DIFFICULTY_LABEL[s.difficulty] || s.difficulty }),
          document.createTextNode(" " + s.suspect_count + " suspects \u00B7 " + formatDateTime(s.created_at) + (s.playable ? " \u00B7 playable" : " \u00B7 read-only") + (s.is_private ? " \u00B7 private" : ""))
        ),
        el("span", { class: "story-item__prompt", text: s.prompt })
      );
      if (s.id === currentId) open.classList.add("is-current");
      open.addEventListener("click", function () { openStory(s.id, open); });
      ul.append(el("li", {}, open));
    });
    listBox.replaceChildren(ul);
  }

  async function openStory(id, button) {
    if (busy) return;
    window.UI.clearAlert(formAlert);
    if (button) button.disabled = true;
    try {
      const story = await window.Api.get("/ai/my-stories/" + encodeURIComponent(id));
      renderStory(story);
      listBox.querySelectorAll(".story-item").forEach(function (b) {
        b.classList.toggle("is-current", b.dataset.storyId === String(id));
      });
    } catch (err) {
      window.UI.showAlert(formAlert, "error", err.message);
      formAlert.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      if (button) button.disabled = false;
    }
  }

  /* ---------- the form ---------- */
  promptInput.addEventListener("input", function () {
    promptCount.textContent = String(promptInput.value.length);
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (busy) return;
    clearErrors();

    const f = fieldMap();
    const prompt = promptInput.value.trim();
    if (prompt.length < 10) {
      f.prompt.error.textContent = "Describe the story in at least 10 characters.";
      promptInput.setAttribute("aria-invalid", "true");
      promptInput.focus();
      return;
    }
    const body = {
      prompt: prompt,
      difficulty: form.querySelector('input[name="difficulty"]:checked').value,
      suspect_count: Number(countSelect.value),
    };

    setBusy(true);
    try {
      const story = await window.Api.post("/ai/generate-story", body, { timeoutMs: cfg.AI_TIMEOUT_MS || 70000 });
      setBusy(false);
      renderStory(story);
      loadList();
    } catch (err) {
      setBusy(false);
      if (err.status === 422 && err.fieldErrors && Object.keys(err.fieldErrors).length) {
        Object.keys(err.fieldErrors).forEach(function (k) {
          if (f[k]) { f[k].error.textContent = err.fieldErrors[k]; f[k].input.setAttribute("aria-invalid", "true"); }
        });
        window.UI.showAlert(formAlert, "error", err.message);
      } else {
        // 429 quota / hourly limit, 503 not configured, 502/504 Gemini down, network error ...
        window.UI.showAlert(formAlert, "error", err.message);
      }
      formAlert.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });

  document.addEventListener("auth:ready", function () {
    loadList();
  });
})();
