/* =====================================================================
   friend-stories.js  -  friend-stories.html?id=<friend's user id>:
   READ the stories a friend lets you read.  PROTECTED page, read-only.

   Backend calls:
     GET /friends/{id}/stories                 -> { friend, all_hidden, stories }
     GET /friends/{id}/stories/{sid}[?reveal=true]
   Private stories are not in the list (the server filters them).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const alertBox = document.getElementById("fs-alert");
  const listBox = document.getElementById("fs-list");
  const storyBox = document.getElementById("fs-story");
  const heading = document.getElementById("fs-heading");
  const friendId = new URLSearchParams(window.location.search).get("id");
  let friendName = "your friend";

  function backLink() {
    return el("a", { class: "btn btn--paper", href: cfg.PAGES.friends }, el("span", { class: "btn__label", text: "Back to friends" }));
  }

  function fail(err) {
    window.UI.showAlert(alertBox, "error", err.message);
    listBox.replaceChildren(backLink());
  }

  async function open(story, button) {
    window.UI.clearAlert(alertBox);
    if (button) button.disabled = true;
    const path = "/friends/" + encodeURIComponent(friendId) + "/stories/" + encodeURIComponent(story.id);
    try {
      const full = await window.Api.get(path);
      window.StoryView.render(storyBox, full, {
        note: "You are reading " + friendName + "\u2019s story. It is read-only.",
        onReveal: function () { return window.Api.get(path, { query: { reveal: "true" } }); },
      });
      listBox.querySelectorAll(".story-item").forEach(function (b) {
        b.classList.toggle("is-current", b.dataset.storyId === String(story.id));
      });
    } catch (err) {
      window.UI.showAlert(alertBox, "error", err.message);
      if (err.status === 404) load();                    // it was made private meanwhile: refresh the list
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function load() {
    if (!/^\d+$/.test(friendId || "")) { fail({ message: "No friend was chosen. Open a friend from your friends list." }); return; }
    listBox.replaceChildren(el("p", { class: "loading-note", role: "status" },
      el("span", { class: "spinner", "aria-hidden": "true" }), " Loading stories\u2026"));
    try {
      const data = await window.Api.get("/friends/" + encodeURIComponent(friendId) + "/stories", { query: { limit: 30 } });
      friendName = data.friend.username;
      heading.textContent = friendName + "\u2019s stories";
      document.title = friendName + "\u2019s stories | Shrek: Who Killed the King?";

      if (data.all_hidden) {
        listBox.replaceChildren(el("p", { class: "alert alert--info", text: friendName + " keeps all their stories private." }));
        return;
      }
      if (!data.stories.length) {
        listBox.replaceChildren(el("p", { class: "ai-list__empty", text: friendName + " has no stories you can read yet." }));
        return;
      }
      const ul = el("ul", { class: "story-list" });
      data.stories.forEach(function (s) {
        const b = el("button", { class: "story-item", type: "button", "data-story-id": String(s.id) },
          el("span", { class: "story-item__title", text: s.title }),
          el("span", { class: "story-item__meta" },
            el("span", { class: "badge", text: window.StoryView.DIFFICULTY_LABEL[s.difficulty] || s.difficulty }),
            document.createTextNode(" " + s.suspect_count + " suspects \u00B7 " + window.StoryView.formatDateTime(s.created_at))),
          el("span", { class: "story-item__prompt", text: s.prompt }));
        b.addEventListener("click", function () { open(s, b); });
        ul.append(el("li", {}, b));
      });
      listBox.replaceChildren(ul);
    } catch (err) {
      fail(err);
    }
  }

  document.addEventListener("auth:ready", load);
})();
