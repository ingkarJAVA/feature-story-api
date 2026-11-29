/* =====================================================================
   register.js  -  the sign-up form (register.html)
   Backend: POST /auth/register   JSON { email, username, password }
            201 -> { id, email, username, role, created_at }
            409 -> { detail: "Email is already registered" | "Username is already taken" | ... }
            422 -> { detail: [ { loc: ["body", "<field>"], msg: "..." } ] }
   The "confirm password" field exists only in the browser and is NOT sent
   (the backend rejects unknown fields).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;

  // These rules mirror the backend schema (app/schemas/auth.py).
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const USERNAME_RE = /^[A-Za-z0-9_.-]+$/;

  const form = document.getElementById("register-form");
  const alertBox = document.getElementById("form-alert");
  const submit = document.getElementById("submit-btn");
  const fields = {
    email: document.getElementById("email"),
    username: document.getElementById("username"),
    password: document.getElementById("password"),
    confirm: document.getElementById("confirm"),
  };

  window.UI.initPasswordToggles(form);

  /* ----- one rule per field; each returns an error text or "" ----- */
  const rules = {
    email: function (value) {
      const v = value.trim();
      if (!v) return "Enter your email address.";
      if (v.length > 254 || !EMAIL_RE.test(v)) return "That doesn't look like an email address (for example name@example.com).";
      return "";
    },
    username: function (value) {
      const v = value.trim();
      if (!v) return "Choose a username.";
      if (v.length < 3 || v.length > 30) return "Your username must be 3 to 30 characters long.";
      if (!USERNAME_RE.test(v)) return "Use only letters, numbers, underscores (_), dots (.) and hyphens (-). No spaces.";
      return "";
    },
    password: function (value) {
      if (!value) return "Choose a password.";
      if (value.length < 8) return "Your password must be at least 8 characters long.";
      if (value.length > 128) return "Your password can be at most 128 characters long.";
      if (!value.trim()) return "Your password can't be only spaces.";
      return "";
    },
    confirm: function (value) {
      if (!value) return "Type your password again to confirm it.";
      if (value !== fields.password.value) return "The two passwords don't match.";
      return "";
    },
  };

  function check(name) {
    const message = rules[name](fields[name].value);
    if (message) window.UI.setFieldError(fields[name], message);
    else window.UI.clearFieldError(fields[name]);
    return !message;
  }

  Object.keys(fields).forEach(function (name) {
    // validate when leaving a field, and clear the error as soon as the user fixes it
    fields[name].addEventListener("blur", function () { if (fields[name].value) check(name); });
    fields[name].addEventListener("input", function () {
      if (fields[name].getAttribute("aria-invalid") === "true") check(name);
      if (name === "password" && fields.confirm.value) check("confirm");
    });
  });

  /* ----- submit ----- */
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    window.UI.clearAlert(alertBox);

    let valid = true;
    Object.keys(fields).forEach(function (name) { if (!check(name)) valid = false; });
    if (!valid) {
      window.UI.focusFirstInvalid(form);
      return;
    }

    window.UI.setLoading(submit, true, "Creating your account…");
    try {
      // "confirm" is NOT sent: the backend forbids unknown fields
      const user = await window.Auth.register({
        email: fields.email.value,
        username: fields.username.value,
        password: fields.password.value,
      });
      const params = new URLSearchParams({ registered: "1", u: user.username });
      const next = new URLSearchParams(window.location.search).get("next");
      if (next) params.set("next", next);
      window.location.replace(cfg.PAGES.login + "?" + params.toString());
      return;                                   // leaving the page: keep the button busy
    } catch (err) {
      fields.password.value = "";
      fields.confirm.value = "";
      if (err.status === 409) {
        // "Email is already registered" | "Username is already taken" | "Email or username is already in use"
        const text = String(err.message);
        if (/email/i.test(text) && !/username/i.test(text)) window.UI.setFieldError(fields.email, text);
        else if (/username/i.test(text) && !/email/i.test(text)) window.UI.setFieldError(fields.username, text);
        else window.UI.showAlert(alertBox, "error", text);
        window.UI.focusFirstInvalid(form);
      } else if (err.status === 422) {
        let shown = false;
        Object.keys(err.fieldErrors).forEach(function (name) {
          if (fields[name]) { window.UI.setFieldError(fields[name], err.fieldErrors[name]); shown = true; }
        });
        if (shown) window.UI.focusFirstInvalid(form);
        else window.UI.showAlert(alertBox, "error", err.message);
      } else {
        window.UI.showAlert(alertBox, "error", err.message);
      }
      window.UI.setLoading(submit, false);
    }
  });
})();
