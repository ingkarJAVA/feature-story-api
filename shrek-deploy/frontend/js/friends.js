/* =====================================================================
   friends.js  -  friends.html: search people, friend requests, friend list
   and the "hide all my stories" switch.  PROTECTED page.

   Backend calls:
     GET    /friends/search?q=          POST /friends/requests {username}
     GET    /friends/requests           POST /friends/requests/{id}/accept
     DELETE /friends/requests/{id}      GET  /friends     DELETE /friends/{user_id}
     GET/PATCH /friends/privacy
   Only usernames are ever shown (the API never sends e-mail addresses).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const el = window.UI.el;
  const searchForm = document.getElementById("search-form");
  const searchInput = document.getElementById("search-q");
  const searchBtn = document.getElementById("search-btn");
  const searchError = document.getElementById("search-error");
  const searchAlert = document.getElementById("search-alert");
  const searchResults = document.getElementById("search-results");
  const requestsAlert = document.getElementById("requests-alert");
  const requestsBox = document.getElementById("requests-box");
  const friendsAlert = document.getElementById("friends-alert");
  const friendsBox = document.getElementById("friends-box");
  const privacyAlert = document.getElementById("privacy-alert");
  const hideAll = document.getElementById("hide-all");

  let lastQuery = "";

  function loading(box, text) {
    box.replaceChildren(el("p", { class: "loading-note", role: "status" },
      el("span", { class: "spinner", "aria-hidden": "true" }), " " + text));
  }
  function empty(text) { return el("p", { class: "friends-empty", text: text }); }

  /* ---------- search ---------- */
  function relationButton(person) {
    if (person.relationship === "friend") return el("span", { class: "badge", text: "Friends" });
    if (person.relationship === "request_sent") return el("span", { class: "badge badge--medium", text: "Request sent" });
    if (person.relationship === "request_received") {
      return el("span", { class: "badge badge--medium", text: "Wants to be your friend: see requests" });
    }
    const add = window.UI.button("Add friend", "btn--sm", null);
    add.addEventListener("click", async function () {
      window.UI.clearAlert(searchAlert);
      window.UI.setLoading(add, true, "Sending\u2026");
      try {
        await window.Api.post("/friends/requests", { username: person.username });
        await Promise.all([runSearch(lastQuery, true), loadRequests(), loadFriends()]);
      } catch (err) {
        window.UI.setLoading(add, false);
        window.UI.showAlert(searchAlert, "error", err.message);
      }
    });
    return add;
  }

  async function runSearch(q, quiet) {
    if (!quiet) { window.UI.clearAlert(searchAlert); loading(searchResults, "Searching\u2026"); }
    try {
      const people = await window.Api.get("/friends/search", { query: { q: q } });
      if (!people.length) { searchResults.replaceChildren(empty("Nobody found with \u201C" + q + "\u201D in their username.")); return; }
      const ul = el("ul", { class: "people-list" });
      people.forEach(function (p) {
        ul.append(el("li", { class: "person" },
          el("span", { class: "person__name", text: p.username }),
          relationButton(p)));
      });
      searchResults.replaceChildren(ul);
    } catch (err) {
      searchResults.replaceChildren();
      window.UI.showAlert(searchAlert, "error", err.message);
    }
  }

  searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    searchError.textContent = "";
    searchInput.removeAttribute("aria-invalid");
    const q = searchInput.value.trim();
    if (q.length < 2) {
      searchError.textContent = "Type at least 2 characters.";
      searchInput.setAttribute("aria-invalid", "true");
      searchInput.focus();
      return;
    }
    lastQuery = q;
    runSearch(q, false);
  });

  /* ---------- requests ---------- */
  async function loadRequests() {
    try {
      const data = await window.Api.get("/friends/requests");
      const parts = [];
      if (!data.incoming.length && !data.outgoing.length) parts.push(empty("No pending requests."));
      if (data.incoming.length) {
        parts.push(el("h3", { text: "Wants to be your friend" }));
        const ul = el("ul", { class: "people-list" });
        data.incoming.forEach(function (r) {
          const accept = window.UI.button("Accept", "btn--sm", null);
          const decline = window.UI.button("Decline", "btn--sm btn--paper", null);
          accept.addEventListener("click", function () { answer(r.id, "accept", accept); });
          decline.addEventListener("click", function () { answer(r.id, "decline", decline); });
          ul.append(el("li", { class: "person" }, el("span", { class: "person__name", text: r.user.username }),
            el("span", { class: "person__actions" }, accept, decline)));
        });
        parts.push(ul);
      }
      if (data.outgoing.length) {
        parts.push(el("h3", { text: "Requests you sent" }));
        const ul = el("ul", { class: "people-list" });
        data.outgoing.forEach(function (r) {
          const cancel = window.UI.button("Cancel", "btn--sm btn--paper", null);
          cancel.addEventListener("click", function () { answer(r.id, "cancel", cancel); });
          ul.append(el("li", { class: "person" }, el("span", { class: "person__name", text: r.user.username }), cancel));
        });
        parts.push(ul);
      }
      requestsBox.replaceChildren.apply(requestsBox, parts);
    } catch (err) {
      requestsBox.replaceChildren();
      window.UI.showAlert(requestsAlert, "error", err.message);
    }
  }

  async function answer(id, what, button) {
    window.UI.clearAlert(requestsAlert);
    window.UI.setLoading(button, true, "\u2026");
    try {
      if (what === "accept") await window.Api.post("/friends/requests/" + id + "/accept", {});
      else await window.Api.delete("/friends/requests/" + id);
      await Promise.all([loadRequests(), loadFriends(), lastQuery ? runSearch(lastQuery, true) : null]);
    } catch (err) {
      window.UI.setLoading(button, false);
      window.UI.showAlert(requestsAlert, "error", err.message);
    }
  }

  /* ---------- friends ---------- */
  async function loadFriends() {
    try {
      const friends = await window.Api.get("/friends");
      if (!friends.length) { friendsBox.replaceChildren(empty("You have no friends yet. Search for a username to add one.")); return; }
      const ul = el("ul", { class: "people-list" });
      friends.forEach(function (f) {
        const read = el("a", { class: "btn btn--sm", href: cfg.PAGES.friendStories + "?id=" + encodeURIComponent(f.id) },
          el("span", { class: "btn__label", text: "Read stories" }));
        const remove = window.UI.button("Remove", "btn--sm btn--paper", null);
        const confirmBox = el("div", { class: "alert-region" });
        remove.addEventListener("click", function () {
          const yes = window.UI.button("Yes, remove " + f.username, "btn--sm btn--danger", null);
          const no = window.UI.button("Keep", "btn--sm btn--paper", null);
          confirmBox.replaceChildren(el("div", { class: "alert alert--warning", role: "alert" },
            el("span", { text: "Remove " + f.username + " from your friends? They will no longer be able to read your stories. " }), yes, " ", no));
          no.addEventListener("click", function () { window.UI.clearAlert(confirmBox); remove.focus(); });
          yes.addEventListener("click", async function () {
            window.UI.setLoading(yes, true, "Removing\u2026");
            try {
              await window.Api.delete("/friends/" + f.id);
              await Promise.all([loadFriends(), lastQuery ? runSearch(lastQuery, true) : null]);
            } catch (err) {
              window.UI.clearAlert(confirmBox);
              window.UI.showAlert(friendsAlert, "error", err.message);
            }
          });
          yes.focus();
        });
        ul.append(el("li", { class: "person person--wrap" },
          el("span", { class: "person__name", text: f.username }),
          el("span", { class: "person__actions" }, read, remove),
          confirmBox));
      });
      friendsBox.replaceChildren(ul);
    } catch (err) {
      friendsBox.replaceChildren();
      window.UI.showAlert(friendsAlert, "error", err.message);
    }
  }

  /* ---------- privacy ---------- */
  async function loadPrivacy() {
    try {
      const p = await window.Api.get("/friends/privacy");
      hideAll.checked = p.stories_private;
      hideAll.disabled = false;
    } catch (err) {
      window.UI.showAlert(privacyAlert, "error", err.message);
    }
  }

  hideAll.addEventListener("change", async function () {
    const wanted = hideAll.checked;
    window.UI.clearAlert(privacyAlert);
    hideAll.disabled = true;
    try {
      const p = await window.Api.patch("/friends/privacy", { stories_private: wanted });
      hideAll.checked = p.stories_private;
      window.UI.showAlert(privacyAlert, "success", p.stories_private
        ? "Done. Your friends can no longer read any of your stories."
        : "Done. Your friends can read your stories again (except single stories marked private).");
    } catch (err) {
      hideAll.checked = !wanted;
      window.UI.showAlert(privacyAlert, "error", err.message);
    } finally {
      hideAll.disabled = false;
    }
  });

  document.addEventListener("auth:ready", function () {
    loading(requestsBox, "Loading\u2026");
    loading(friendsBox, "Loading\u2026");
    loadRequests();
    loadFriends();
    loadPrivacy();
  });
})();
