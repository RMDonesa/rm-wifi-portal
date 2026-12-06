/* RM Wifi: remember the voucher on this browser + hand off from the captive popup to Chrome.
   ES5 only (old phones). Loaded at the end of login.html and status.html.
   Storage key "rmVoucher". Captive popups have their own storage, so the real goal is to get
   the code saved in Chrome (Android) / Safari (iPhone), where it survives MAC changes. */
(function () {
  var KEY = "rmVoucher";
  var ua = navigator.userAgent || "";
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua);
  // Android captive "Sign in to network" popup is a WebView ("; wv)"); Chrome is not.
  var inAndroidPopup = isAndroid && /; wv\)/.test(ua);
  // iOS captive sheet has no "Safari/" token; real Safari and Chrome iOS (CriOS) do.
  var inIOSPopup = isIOS && !/Safari\//.test(ua) && !/CriOS|FxiOS/.test(ua);
  var isStatus = !!document.getElementById("convertVoucherInput") || /status/i.test(location.pathname);

  function store() {
    try { return window.localStorage; } catch (e) { return null; }
  }
  function getSaved() {
    var s = store();
    return s ? (s.getItem(KEY) || "") : "";
  }
  function setSaved(v) {
    var s = store();
    if (s && v) { try { s.setItem(KEY, v); } catch (e) {} }
  }
  function clearSaved() {
    var s = store();
    if (s) { try { s.removeItem(KEY); } catch (e) {} }
  }
  function isVoucher(v) {
    // node vouchers (e.g. P5428); not MAC users, not trial "T-..." users
    v = String(v || "").replace(/^\s+|\s+$/g, "");
    return !!v && !/^T-/i.test(v) && !/^([0-9A-F]{2}[:-]){5}[0-9A-F]{2}$/i.test(v) && v.length <= 32;
  }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    return e;
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function chromeLink(path) {
    var url = location.host + path;
    return "intent://" + url + "#Intent;scheme=http;package=com.android.chrome;S.browser_fallback_url=" +
      encodeURIComponent("http://" + url) + ";end";
  }

  // public: called by insertcoin.js after a voucher is bought / used
  window.rmRememberVoucher = function (v) {
    v = String(v || "").replace(/^\s+|\s+$/g, "");
    if (isVoucher(v)) setSaved(v);
  };

  var handoff = null;
  if (inAndroidPopup) {
    handoff = el("a", "handoff-btn",
      '<b>Open in Chrome</b><small>so your code is saved if you get logged out</small>');
    handoff.href = chromeLink(isStatus ? "/status" : "/login");
  } else if (inIOSPopup && isStatus) {
    handoff = el("div", "handoff-tip",
      "Tip: tap <b>Done</b>, then open <b>Safari</b> and go to <b>" + esc(location.host) +
      "</b> once, so your code is saved on this phone.");
  }

  if (!isStatus) {
    // ---- login page ----
    var err = (window.potalError || "").toLowerCase();
    if (err && /invalid|limit|expired|not found|no such/.test(err)) clearSaved();

    var box = document.querySelector(".bordered");
    var saved = getSaved();
    if (box && saved && isVoucher(saved)) {
      var paused = false;
      try { paused = !!localStorage.getItem("isPause"); } catch (e) {}
      var btn = el("button", "remember-btn",
        "<span>" + (paused ? "Resume" : "Continue with") + "</span><b>" + esc(saved) + "</b>");
      if (paused) {
        // show the time that was left when the user paused (stored by status.html pause())
        var left = 0;
        try { left = Number(localStorage.getItem("remainingTime")) || 0; } catch (e) {}
        if (left > 0 && typeof window.sessionTimeConvert === "function") window.sessionTimeConvert(left);
      }
      btn.type = "button";
      btn.onclick = function () {
        document.login.username.value = saved;
        if (typeof window.doLogin === "function") window.doLogin();
        else document.login.submit();
      };
      var forget = el("a", "remember-forget", "Not your code? Remove it");
      forget.href = "#";
      forget.onclick = function () {
        clearSaved();
        btn.parentNode.removeChild(btn);
        forget.parentNode.removeChild(forget);
        return false;
      };
      box.insertBefore(forget, box.firstChild);
      box.insertBefore(btn, box.firstChild);
    }
    // remember a voucher typed by hand when the form is sent
    if (document.login) {
      var prev = document.login.onsubmit;
      document.login.onsubmit = function (e) {
        window.rmRememberVoucher(document.login.username.value);
        return prev ? prev.call(this, e) : true;
      };
    }
    if (handoff && box) box.parentNode.insertBefore(handoff, box.nextSibling);
  } else {
    // ---- status page ----
    var v = window.toSyncVoucher || "";
    var anchor = document.getElementById("insert-coin-button");
    if (isVoucher(v)) {
      setSaved(v);
      if (anchor) {
        var card = el("div", "code-card",
          '<span class="code-label">YOUR CODE</span><b class="code-value">' + esc(v) + "</b>" +
          '<span class="code-note">Save it. If you get logged out, type it in <b>Voucher</b>.</span>');
        anchor.parentNode.insertBefore(card, anchor);
        if (handoff) anchor.parentNode.insertBefore(handoff, anchor);
      }
    }
  }
})();
