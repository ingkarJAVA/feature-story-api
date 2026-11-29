/* =====================================================================
   login.js  -  the sign-in form (login.html)
   Backend: POST /auth/login  (form-urlencoded: username + password)
            GET  /auth/me      (called inside Auth.login to load the user and role)
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;
  const params = new URLSearchParams(window.location.search);

  const form = document.getElementById("login-form");
  const alertBox = document.getElementById("form-alert");
  const identifier = document.getElementById("identifier");
  const password = document.getElementById("password");
  const remember = document.getElementById("remember");
  const submit = document.getElementById("submit-btn");

  window.UI.initPasswordToggles(form);

  /* ----- messages that arrive through the address bar ----- */
  if (params.get("registered") === "1") {
    window.UI.showAlert(alertBox, "success", "Your account is ready! Sign in to begin the investigation.");
    const name = params.get("u");
    if (name) identifier.value = name;
    window.history.replaceState(null, "", window.location.pathname + (params.get("next") ? "?next=" + encodeURIComponent(params.get("next")) : ""));
  } else {
    window.UI.flashFromQuery(alertBox, {
      auth: { type: "info", text: "Please sign in to open the case file." },
      expired: { type: "info", text: "Your session has ended. Please sign in again." },
      logout: { type: "info", text: "You have been signed out." },
      inactive: { type: "error", text: "This account has been deactivated." },
    });
  }

  /* ----- validation ----- */
  function validate() {
    window.UI.clearAllFieldErrors(form);
    let valid = true;
    if (!identifier.value.trim()) {
      window.UI.setFieldError(identifier, "Enter your email address or username.");
      valid = false;
    } else if (identifier.value.length > 255) {
      window.UI.setFieldError(identifier, "That is too long to be an email or username.");
      valid = false;
    }
    if (!password.value) {
      window.UI.setFieldError(password, "Enter your password.");
      valid = false;
    }
    return valid;
  }

  [identifier, password].forEach(function (input) {
    input.addEventListener("input", function () { window.UI.clearFieldError(input); });
  });

  /* ----- submit ----- */
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    window.UI.clearAlert(alertBox);

    if (!validate()) {
      window.UI.focusFirstInvalid(form);
      return;
    }

    window.UI.setLoading(submit, true, "Signing in…");
    try {
      await window.Auth.login(identifier.value, password.value, remember.checked);
      const next = window.Auth.safeNext(params.get("next"), cfg.PAGES.afterLogin);
      window.location.replace(next);
      return;                                   // leaving the page: keep the button busy
    } catch (err) {
      password.value = "";
      if (err.status === 401) {
        window.UI.showAlert(alertBox, "error", err.message);   // "Incorrect email/username or password"
        window.UI.setFieldError(password, "Check your password and try again.");
        identifier.focus();
      } else if (err.status === 403) {
        window.UI.showAlert(alertBox, "error", "This account has been deactivated.");
      } else if (err.status === 422) {
        window.UI.showAlert(alertBox, "error", "Please check what you entered and try again.");
      } else {
        // 0 = backend not reachable / timeout, 5xx = server error: err.message is already friendly
        window.UI.showAlert(alertBox, "error", err.message);
      }
      window.UI.setLoading(submit, false);
    }
  });
})();
