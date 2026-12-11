/* =====================================================================
   layout.js  -  SHARED PAGE SHELL (navigation, footer, messages, guard)

   Add this to any page and you get the same header, navigation, footer,
   flash messages and login protection as every other page:

     <body data-auth="required">            <!-- public | guest-only | required -->
       <header id="site-header"></header>
       <main id="main"> ...your page... </main>
       <footer id="site-footer"></footer>
       <script src="js/config.js"></script>
       <script src="js/api.js"></script>
       <script src="js/auth.js"></script>
       <script src="js/forms.js"></script>     <!-- only if you have forms -->
       <script src="js/layout.js"></script>
       <script src="js/your-page.js"></script>

   Inside your page script, wait until the guard has finished:

       Shrek.layout.onReady(function (info) {
         // info.user is the logged-in user (or null on public pages)
       });

   Show a message:  Shrek.layout.showFlash("Saved!", "success");   // now
                    Shrek.layout.flash("Welcome!", "success");     // after the next page load
   Types: success | error | info | warning
   ===================================================================== */
(function (Shrek) {
  "use strict";

  const cfg = Shrek.config;
  const auth = Shrek.auth;
  const FLASH_KEY = "shrek.flash";

  /* ---------- tiny DOM helper: el("a", {href: "x", text: "Hi"}, child, child) ---------- */
  /* Text is always set with textContent, so user data can never inject HTML. */
  function el(tag, attrs) {
    const node = document.createElement(tag);
    const a = attrs || {};
    Object.keys(a).forEach(function (key) {
      const value = a[key];
      if (value === false || value === null || value === undefined) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, value);
    });
    for (let i = 2; i < arguments.length; i++) {
      const kid = arguments[i];
      if (kid !== null && kid !== undefined) node.append(kid);
    }
    return node;
  }

  /* ---------- flash messages ---------- */
  function flash(message, type) {
    try {
      const queue = JSON.parse(sessionStorage.getItem(FLASH_KEY) || "[]");
      queue.push({ message: message, type: type || "info" });
      sessionStorage.setItem(FLASH_KEY, JSON.stringify(queue));
    } catch (_) { /* storage blocked: the message is simply skipped */ }
  }

  function flashRegion() {
    let region = document.getElementById("flash-region");
    if (!region) {
      region = el("div", { id: "flash-region", class: "flash-region" });
      const header = document.getElementById("site-header");
      if (header && header.parentNode) header.parentNode.insertBefore(region, header.nextSibling);
      else document.body.prepend(region);
    }
    return region;
  }

  function showFlash(message, type) {
    const region = flashRegion();
    const kind = type || "info";
    // do not stack the same message twice