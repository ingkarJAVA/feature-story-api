/* =====================================================================
   page.js  -  shared page bootstrap.  Include it LAST of the shared
   scripts on every page (after config, api, auth, ui, nav):

     <body data-auth="required">     signed-in users only
     <body data-auth="required" data-role="admin">   ... and only this role
     <body data-auth="guest-only">   login / register (signed-in users are sent on)
     <body>                          public page

   It draws the header/footer, runs the guard, and then fires an event
   your own page script can wait for:

     document.addEventListener("auth:ready", function (event) {
       const user = event.detail.user;   // null on public pages when signed out
       ...
     });
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const mode = document.body.dataset.auth || "public";
  const activeFile = window.location.pathname.split("/").pop() || cfg.PAGES.home;

  function ready(user) {
    document.dispatchEvent(new CustomEvent("auth:ready", { detail: { user: user } }));
  }

  window.Nav.init({ active: activeFile });
  window.Auth.onChange(function () { window.Nav.refresh(); });

  if (mode === "guest-only") {
    if (!window.Auth.redirectIfAuthenticated()) ready(null);
  } else if (mode === "required") {
    window.Auth.requireAuth({ role: document.body.dataset.role }).then(function (user) {
      if (!user) return;
      window.Nav.refresh();          // now shows the verified user and role
      ready(user);
    });
  } else {
    ready(window.Auth.getUser());
  }
})();