/* =====================================================================
   nav.js  -  builds the shared header (navigation + account area) and
   footer on every page.  Requires config.js, auth.js.

   Pages only need:
     <header class="site-header" id="site-header"></header>
     ...
     <footer class="site-footer" id="site-footer"></footer>
   Links come from NAV_LINKS in config.js.  page.js calls Nav.init().
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  let activePage = "";

  /* tiny helper: h("a", { href: "x", class: "btn" }, "Text", childElement) */
  function h(tag, props) {
    const node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      if (key === "text") node.textContent = props[key];
      else node.setAttribute(key, props[key]);
    });
    for (let i = 2; i < arguments.length; i++) {
      const child = arguments[i];
      if (child) node.append(child);
    }
    return node;
  }

  function isVisible(link) {
    const show = link.show || "always";
    const authed = window.Auth.isAuthenticated();
    if (show === "guest") return !authed;
    if (show === "auth") return authed;
    if (show === "admin") return authed && window.Auth.isAdmin();
    return true;
  }

  function buildLinks() {
    const list = h("ul", { class: "site-nav__links" });
    cfg.NAV_LINKS.filter(isVisible).forEach(function (link) {
      const a = h("a", { href: link.href, text: link.label });
      if (link.href === activePage) a.setAttribute("aria-current", "page");
      list.appendChild(h("li", {}, a));
    });
    return list;
  }

  function buildAccount() {
    const box = h("div", { class: "site-nav__account" });

    if (!window.Auth.isAuthenticated()) {
      const login = h("a", { class: "btn btn--paper btn--sm", href: cfg.PAGES.login, text: "Sign in" });
      const register = h("a", { class: "btn btn--sm", href: cfg.PAGES.register, text: "Register" });
      if (activePage === cfg.PAGES.login) login.setAttribute("aria-current", "page");
      if (activePage === cfg.PAGES.register) register.setAttribute("aria-current", "page");
      box.append(login, register);
      return box;
    }

    const user = window.Auth.getUser();
    const chip = h("span", { class: "user-chip" }, h("span", { class: "user-chip__name", text: user ? user.username : "Detective" }));
    if (user && user.role && user.role !== "user") {
      chip.appendChild(h("span", { class: "badge badge--admin", text: window.Auth.roleLabel(user.role) }));
    }
    if (user) chip.setAttribute("title", window.Auth.roleLabel(user.role));

    const logout = h("button", { class: "btn btn--paper btn--sm", type: "button", text: "Sign out" });
    logout.addEventListener("click", function () { window.Auth.logout(); });
    box.append(chip, logout);
    return box;
  }

  function renderHeader() {
    const header = document.getElementById("site-header");
    if (!header) return;
    header.replaceChildren();
    header.classList.remove("is-open");

    const brand = h("a", { class: "brand", href: cfg.PAGES.home },
      h("img", { class: "brand__icon", src: "assets/illustrations/crown.svg", alt: "", width: "34", height: "34" }),
      h("span", { class: "brand__text", text: "Shrek: Who Killed the King?" })
    );

    const toggle = h("button", {
      class: "nav-toggle",
      type: "button",
      "aria-expanded": "false",
      "aria-controls": "site-menu",
      "aria-label": "Open the menu",
    }, h("span", { class: "nav-toggle__bars", "aria-hidden": "true" }));

    const menu = h("nav", { class: "site-nav__menu", id: "site-menu", "aria-label": "Main" });
    menu.append(buildLinks(), buildAccount());

    toggle.addEventListener("click", function () {
      const open = header.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close the menu" : "Open the menu");
    });

    // Escape closes the mobile menu
    header.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && header.classList.contains("is-open")) {
        header.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
        toggle.focus();
      }
    });

    header.append(h("div", { class: "container site-nav" }, brand, toggle, menu));
  }

  function renderFooter() {
    const footer = document.getElementById("site-footer");
    if (!footer || footer.childElementCount) return;
    footer.append(
      h("div", { class: "container site-footer__inner" },
        h("img", { class: "site-footer__vine", src: "assets/illustrations/vine-divider.svg", alt: "", "aria-hidden": "true" }),
        h("p", { text: "Shrek: Who Killed the King? A university project. Once upon a time, somebody did it." })
      )
    );
  }

  function init(options) {
    activePage = (options && options.active) || "";
    renderHeader();
    renderFooter();
  }

  function refresh() {
    renderHeader();
  }

  window.Nav = Object.freeze({ init: init, refresh: refresh });
})();
