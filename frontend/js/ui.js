/* =====================================================================
   ui.js  -  small helpers shared by all pages (alerts, form errors,
   loading buttons, show/hide password, dates).
   Everything user-supplied is written with textContent, never innerHTML.
   ===================================================================== */
(function () {
  "use strict";

  /* Show a message box:  UI.showAlert(el, "error" | "success" | "info", "Text") */
  function showAlert(container, type, message) {
    if (!container) return;
    container.replaceChildren();
    const box = document.createElement("div");
    box.className = "alert alert--" + type;
    box.setAttribute("role", type === "error" ? "alert" : "status");
    const text = document.createElement("span");
    text.textContent = message;
    box.appendChild(text);
    container.appendChild(box);
  }

  function clearAlert(container) {
    if (container) container.replaceChildren();
  }

  /* Put a button into (or out of) its loading state. */
  function setLoading(button, isLoading, loadingText) {
    if (!button) return;
    const label = button.querySelector(".btn__label");
    if (isLoading) {
      button.dataset.originalText = label.textContent;
      label.textContent = loadingText || "Please wait…";
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      spinner.setAttribute("aria-hidden", "true");
      button.prepend(spinner);
      button.disabled = true;
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
    } else {
      const spinner = button.querySelector(".spinner");
      if (spinner) spinner.remove();
      if (button.dataset.originalText) label.textContent = button.dataset.originalText;
      button.disabled = false;
      button.classList.remove("is-loading");
      button.removeAttribute("aria-busy");
    }
  }

  /* Field errors. The error text goes into <p id="<input id>-error">. */
  function setFieldError(input, message) {
    if (!input) return;
    const slot = document.getElementById(input.id + "-error");
    input.setAttribute("aria-invalid", "true");
    if (slot) slot.textContent = message;
  }

  function clearFieldError(input) {
    if (!input) return;
    const slot = document.getElementById(input.id + "-error");
    input.removeAttribute("aria-invalid");
    if (slot) slot.textContent = "";
  }

  function clearAllFieldErrors(form) {
    form.querySelectorAll(".input").forEach(clearFieldError);
  }

  function focusFirstInvalid(form) {
    const first = form.querySelector('[aria-invalid="true"]');
    if (first) first.focus();
  }

  /* Show / hide password buttons: <button class="toggle-password" aria-controls="password"> */
  function initPasswordToggles(root) {
    (root || document).querySelectorAll(".toggle-password").forEach(function (button) {
      const input = document.getElementById(button.getAttribute("aria-controls"));
      if (!input) return;
      button.addEventListener("click", function () {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        button.textContent = show ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(show));
        button.setAttribute("aria-label", (show ? "Hide " : "Show ") + (input.dataset.label || "password"));
      });
    });
  }

  /* Show a one-time message chosen by  ?reason=<key>  in the address bar.
     map = { key: { type: "info", text: "..." } }. The "reason" parameter is then
     removed from the address (other parameters, like ?next=, are kept). */
  function flashFromQuery(container, map) {
    const params = new URLSearchParams(window.location.search);
    const key = params.get("reason");
    if (!key || !Object.prototype.hasOwnProperty.call(map, key)) return false;
    showAlert(container, map[key].type, map[key].text);
    params.delete("reason");
    const rest = params.toString();
    try {
      window.history.replaceState(null, "", window.location.pathname + (rest ? "?" + rest : ""));
    } catch (e) { /* ignore */ }
    return true;
  }

  /* "2026-11-28T10:49:00" -> "28 November 2026" (empty text if the value is not a date) */
  function formatDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }

  /* Tiny DOM builder for the game pages. Text always goes in as textContent
     (never innerHTML), so text that comes from the API can't inject markup.
       UI.el("p", { class: "x", text: "Hi" }, childNode, "plain text")        */
  function el(tag, props) {
    const node = document.createElement(tag);
    const p = props || {};
    Object.keys(p).forEach(function (key) {
      const value = p[key];
      if (value === false || value === null || value === undefined) return;
      if (key === "text") node.textContent = value;
      else if (key === "class") node.className = value;
      else if (value === true) node.setAttribute(key, "");
      else node.setAttribute(key, value);
    });
    for (let i = 2; i < arguments.length; i++) {
      const child = arguments[i];
      if (child !== null && child !== undefined && child !== false) node.append(child);
    }
    return node;
  }

  /* A "button with a label inside": <button class="btn"><span class="btn__label">..</span></button> */
  function button(label, className, onClick) {
    const b = el("button", { type: "button", class: "btn " + (className || "") }, el("span", { class: "btn__label", text: label }));
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  window.UI = Object.freeze({
    showAlert: showAlert,
    clearAlert: clearAlert,
    setLoading: setLoading,
    setFieldError: setFieldError,
    clearFieldError: clearFieldError,
    clearAllFieldErrors: clearAllFieldErrors,
    focusFirstInvalid: focusFirstInvalid,
    initPasswordToggles: initPasswordToggles,
    flashFromQuery: flashFromQuery,
    formatDate: formatDate,
    el: el,
    button: button,
  });
})();
