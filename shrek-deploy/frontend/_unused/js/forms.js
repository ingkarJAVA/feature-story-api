/* =====================================================================
   forms.js  -  small helpers shared by every form (login, register, ...)

   Markup convention (see login.html):
     <input id="email" class="input" aria-describedby="email-error">
     <p id="email-error" class="field-error" aria-live="polite"></p>
   so  Shrek.forms.setFieldError(input, "message")  fills "<id>-error".
   ===================================================================== */
(function (Shrek) {
  "use strict";

  /* Show (or clear, with an empty message) the error under one field. */
  function setFieldError(input, message) {
    const slot = document.getElementById(input.id + "-error");
    if (message) {
      input.setAttribute("aria-invalid", "true");
      if (slot) slot.textContent = message;
    } else {
      input.removeAttribute("aria-invalid");
      if (slot) slot.textContent = "";
    }
  }

  function clearErrors(form) {
    form.querySelectorAll(".input").forEach(function (input) { setFieldError(input, ""); });
  }

  function focusFirstInvalid(form) {
    const bad = form.querySelector('[aria-invalid="true"]');
    if (bad) bad.focus();
  }

  /* The coloured message box at the top of a form. type: error|success|info|warning */
  function showMessage(box, type, text) {
    box.className = "alert alert--" + type;
    box.setAttribute("role", type === "error" ? "alert" : "status");
    box.textContent = text;
    box.hidden = false;
  }
  function hideMessage(box) {
    box.hidden = true;
    box.textContent = "";
  }

  /* Disable a submit button and show a spinner + text while waiting. */
  function setLoading(button, isLoading, loadingText) {
    if (isLoading) {
      button.dataset.label = button.innerHTML;
      button.disabled = true;
      button.classList.add("is-loading");
      button.setAttribute("aria-busy", "true");
      const spinner = document.createElement("span");
      spinner.className = "spinner";
      spinner.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = loadingText || "Please wait...";
      button.replaceChildren(spinner, label);
    } else {
      button.disabled = false;
      button.classList.remove("is-loading");
      button.removeAttribute("aria-busy");
      if (button.dataset.label !== undefined) button.innerHTML = button.dataset.label;
    }
  }

  /* Wire every  <button class="toggle-pass" aria-controls="password-input-id">  */
  function initPasswordToggles(root) {
    (root || document).querySelectorAll(".toggle-pass").forEach(function (btn) {
      const input = document.getElementById(btn.getAttribute("aria-controls"));
      if (!input) return;
      btn.addEventListener("click", function () {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.textContent = show ? "Hide" : "Show";
        btn.setAttribute("aria-pressed", String(show));
        btn.setAttribute("aria-label", (show ? "Hide " : "Show ") + (input.dataset.label || "password"));
      });
    });
  }

  /* Apply {field: message} errors from the backend (422) to the matching inputs.