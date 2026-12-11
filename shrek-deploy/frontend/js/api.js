/* =====================================================================
   api.js  -  the shared API client. ALL backend calls go through here.

   Usage (inside any page script):
     const clues  = await Api.get("/api/clues");
     const made   = await Api.post("/api/sessions", { player_name: "Shrek" });
     await Api.patch("/api/sessions/session_1", { player_name: "Fiona" });
     await Api.delete("/api/sessions/session_1");

   - The base URL comes from config.js.
   - If the user is signed in, "Authorization: Bearer <token>" is added
     automatically (pass { auth: false } to skip it).
   - A failed request throws an ApiError:
       error.message       friendly text you can show to the user
       error.status        HTTP status (0 = the server could not be reached)
       error.fieldErrors   { fieldName: "message" } for 422 validation errors
       error.isNetworkError / error.isTimeout
   - A 401 on a request that carried a token means the session ended:
     the user is signed out and sent to the login page (see auth.js).
   ===================================================================== */
(function () {
  "use strict";

  const cfg = window.APP_CONFIG;

  class ApiError extends Error {
    constructor(message, info) {
      super(message);
      const i = info || {};
      this.name = "ApiError";
      this.status = i.status || 0;
      this.detail = i.detail === undefined ? null : i.detail;
      this.fieldErrors = i.fieldErrors || {};
      this.isNetworkError = Boolean(i.isNetworkError);
      this.isTimeout = Boolean(i.isTimeout);
    }
  }

  // auth.js plugs these in (so api.js does not depend on auth.js)
  let tokenProvider = function () { return null; };
  let unauthorizedHandler = null;

  function buildUrl(path, query) {
    const base = String(cfg.API_BASE_URL || "").replace(/\/+$/, "");
    let url = base + (path.charAt(0) === "/" ? path : "/" + path);
    if (query) {
      const params = new URLSearchParams();
      Object.keys(query).forEach(function (key) {
        const value = query[key];
        if (value !== undefined && value !== null && value !== "") params.append(key, value);
      });
      const qs = params.toString();
      if (qs) url += "?" + qs;
    }
    return url;
  }

  function cleanMessage(text) {
    // Pydantic prefixes custom validator messages with "Value error, "
    return String(text).replace(/^Value error,\s*/i, "");
  }

  function defaultMessage(status) {
    if (status === 401) return "Your session is not valid. Please sign in again.";
    if (status === 403) return "You don't have permission to do that.";
    if (status === 404) return "We couldn't find what you were looking for.";
    if (status === 409) return "That conflicts with something that already exists.";
    if (status === 422) return "Please check what you entered and try again.";
    if (status >= 500) return "The royal server had a hiccup. Please try again in a moment.";
    return "The request failed (HTTP " + status + ").";
  }

  // FastAPI sends errors as { "detail": "text" } or, for validation errors (422),
  // { "detail": [ { "loc": ["body", "email"], "msg": "..." }, ... ] }
  function parseError(status, data) {
    let message = defaultMessage(status);
    const fieldErrors = {};
    const detail = data && typeof data === "object" ? data.detail : null;

    if (typeof detail === "string" && detail.trim()) {
      message = cleanMessage(detail);
    } else if (Array.isArray(detail) && detail.length) {
      detail.forEach(function (item) {
        const loc = item && Array.isArray(item.loc) ? item.loc : [];
        const field = loc.length ? String(loc[loc.length - 1]) : "";
        const text = cleanMessage(item && item.msg ? item.msg : "Invalid value");
        if (field && field !== "body" && !fieldErrors[field]) fieldErrors[field] = text;
      });
      const first = Object.keys(fieldErrors)[0];
      message = first ? fieldErrors[first] : defaultMessage(status);
    }
    return { message: message, fieldErrors: fieldErrors, detail: detail === undefined ? null : detail };
  }

  async function request(method, path, options) {
    const opts = options || {};
    const headers = { Accept: "application/json" };
    let body;

    if (opts.form) {
      // OAuth2PasswordRequestForm (POST /auth/login) needs form-urlencoded, not JSON
      body = new URLSearchParams(opts.form).toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    } else if (opts.body !== undefined) {
      body = JSON.stringify(opts.body);
      headers["Content-Type"] = "application/json";
    }

    let token = null;
    if (opts.auth !== false) {
      token = tokenProvider();
      if (token) headers.Authorization = "Bearer " + token;
    }

    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, opts.timeoutMs || cfg.REQUEST_TIMEOUT_MS || 15000);

    let response;
    try {
      response = await fetch(buildUrl(path, opts.query), {
        method: method,
        headers: headers,
        body: body,
        signal: controller.signal,
      });
    } catch (err) {
      const timedOut = Boolean(err) && err.name === "AbortError";
      throw new ApiError(
        timedOut
          ? "The server took too long to answer. Please try again."
          : "Can't reach the server. Is the backend running at " + cfg.API_BASE_URL + "?",
        { status: 0, isNetworkError: !timedOut, isTimeout: timedOut }
      );
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    if (response.status !== 204) {
      const text = await response.text();
      if (text) {
        try { data = JSON.parse(text); } catch (e) { data = null; }
      }
    }

    if (!response.ok) {
      const parsed = parseError(response.status, data);
      const error = new ApiError(parsed.message, {
        status: response.status,
        detail: parsed.detail,
        fieldErrors: parsed.fieldErrors,
      });
      // A 401 on a request that CARRIED a token = the session ended (expired / invalid)
      if (response.status === 401 && token && !opts.silent401 && unauthorizedHandler) {
        unauthorizedHandler(error);
      }
      throw error;
    }
    return data;
  }

  window.ApiError = ApiError;
  window.Api = {
    request: request,
    get: function (path, options) { return request("GET", path, options); },
    post: function (path, body, options) {
      return request("POST", path, Object.assign({}, options, { body: body === undefined ? {} : body }));
    },
    postForm: function (path, form, options) {
      return request("POST", path, Object.assign({}, options, { form: form }));
    },
    patch: function (path, body, options) {
      return request("PATCH", path, Object.assign({}, options, { body: body }));
    },
    delete: function (path, options) { return request("DELETE", path, options); },
    setTokenProvider: function (fn) { tokenProvider = fn; },
    setUnauthorizedHandler: function (fn) { unauthorizedHandler = fn; },
    ApiError: ApiError,
  };
})();
