/* RM Wifi captive portal core script (ES5-only for older phones & captive WebViews). */
var errorCode = {
  "coin.slot.banned": "Too many attempts, please try again later",
  "coinslot.busy": "Coinslot busy"
};

var vendoIpAddress;
var loginOption;
var isMultiVendo;
var multivendoOption;
var pauseCount;
var isMacAsVoucher;
var voucher = "";
var coin = 0;
var timer = null;
var isInsertingCoin = false;
var isSubmittingVoucher = false;
var isCheckingCoin = false;
var sanitizeMac = "";
var multiVendoArray = [];

var botToken;
var chidCoinNotif;
var chidUserLogin;
var vendoLocation = "";

var InsertCoinSound = null;
var notifTimer = null;
var trialTimer = null;
var gcashState = "idle"; // idle | loading | ready | error
var gcashCallbacks = [];

// Cached DOM references
var progressValueEl = null;
var progressCircumference = 2 * Math.PI * 40;
var timeEls = null;
var lastTimeValues = { d: "", h: "", m: "", s: "" };
var lastCoinShown = null;
var lastVoucherShown = null;
var lastTimeShown = null;

// --- Safe storage helpers (old Safari private mode / restricted WebViews throw on localStorage) ---

function lsGet(key) {
  try {
    return window.localStorage ? window.localStorage.getItem(key) : null;
  } catch (err) {
    return null;
  }
}

function lsSet(key, val) {
  try {
    if (window.localStorage) window.localStorage.setItem(key, String(val));
  } catch (err) {}
}

function lsRemove(key) {
  try {
    if (window.localStorage) window.localStorage.removeItem(key);
  } catch (err) {}
}

function trimStr(s) {
  return String(s == null ? "" : s).replace(/^\s+|\s+$/g, "");
}

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

// --- Minimal Promise polyfill for older captive portal WebViews ---

if (typeof Promise === "undefined") {
  (function () {
    function SimplePromise(executor) {
      if (typeof executor !== "function") {
        throw new TypeError("Promise resolver is not a function");
      }

      var state = "pending";
      var value;
      var handlers = [];

      function resolve(result) {
        if (state !== "pending") return;
        try {
          if (result && typeof result.then === "function") {
            result.then(resolve, reject);
            return;
          }
          state = "fulfilled";
          value = result;
          for (var i = 0; i < handlers.length; i++) handle(handlers[i]);
          handlers = null;
        } catch (err) {
          reject(err);
        }
      }

      function reject(reason) {
        if (state !== "pending") return;
        state = "rejected";
        value = reason;
        for (var i = 0; i < handlers.length; i++) handle(handlers[i]);
        handlers = null;
      }

      function handle(handler) {
        if (state === "pending") {
          handlers.push(handler);
          return;
        }
        setTimeout(function () {
          var cb = state === "fulfilled" ? handler.onFulfilled : handler.onRejected;
          if (typeof cb !== "function") {
            if (state === "fulfilled") handler.resolve(value);
            else handler.reject(value);
            return;
          }
          try {
            handler.resolve(cb(value));
          } catch (err) {
            handler.reject(err);
          }
        }, 0);
      }

      this.then = function (onFulfilled, onRejected) {
        return new SimplePromise(function (nextResolve, nextReject) {
          handle({
            onFulfilled: onFulfilled,
            onRejected: onRejected,
            resolve: nextResolve,
            reject: nextReject
          });
        });
      };

      this["catch"] = function (onRejected) {
        return this.then(null, onRejected);
      };

      try {
        executor(resolve, reject);
      } catch (err) {
        reject(err);
      }
    }

    SimplePromise.resolve = function (val) {
      return new SimplePromise(function (resolve) { resolve(val); });
    };

    SimplePromise.reject = function (reason) {
      return new SimplePromise(function (resolve, reject) { reject(reason); });
    };

    window.Promise = SimplePromise;
  })();
}

// --- Lazy coin audio (avoids downloading 147KB MP3 on every page load) ---

function getCoinSound() {
  if (!InsertCoinSound && typeof Audio !== "undefined") {
    try {
      InsertCoinSound = new Audio("sound/bgmusic.mp3");
      InsertCoinSound.loop = true;
      InsertCoinSound.preload = "none";
    } catch (err) {
      InsertCoinSound = null;
    }
  }
  return InsertCoinSound;
}

function stopCoinSound() {
  if (!InsertCoinSound) return;
  try {
    InsertCoinSound.pause();
    if (InsertCoinSound.readyState > 0) {
      InsertCoinSound.currentTime = 0;
    }
  } catch (err) {}
}

function playCoinSound() {
  var snd = getCoinSound();
  if (!snd) return;
  try {
    var p = snd.play();
    if (p && typeof p["catch"] === "function") {
      p["catch"](function () {});
    }
  } catch (err) {}
}

// --- Network helpers (XMLHttpRequest works on Android 4.4 / iOS 8+) ---

function xhrFetch(url, options) {
  options = options || {};
  var method = options.method || "GET";
  var headers = options.headers || {};
  var body = options.body || null;
  var maxRetries = typeof options.retries !== "undefined" ? options.retries : 3;
  var timeout = options.timeout || 10000;
  var attempt = 0;

  return new Promise(function (resolve, reject) {
    function sendRequest() {
      attempt++;
      var settled = false;
      var xhr;
      try {
        xhr = new XMLHttpRequest();
      } catch (err) {
        reject(err);
        return;
      }
      xhr.open(method, url, true);
      try {
        xhr.timeout = timeout;
      } catch (err) {}

      for (var key in headers) {
        if (Object.prototype.hasOwnProperty.call(headers, key)) {
          xhr.setRequestHeader(key, headers[key]);
        }
      }

      function fail(err, canRetry) {
        if (settled) return;
        settled = true;
        if (canRetry && attempt < maxRetries) {
          setTimeout(sendRequest, 500 * attempt);
        } else {
          reject(err);
        }
      }

      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || settled) return;
        var status = xhr.status === 1223 ? 204 : xhr.status;
        var ok = status >= 200 && status < 300;
        var response = {
          ok: ok,
          status: status,
          statusText: xhr.statusText,
          text: function () {
            return Promise.resolve(xhr.responseText);
          },
          json: function () {
            try {
              return Promise.resolve(JSON.parse(xhr.responseText));
            } catch (err) {
              return Promise.reject(err);
            }
          }
        };

        if (ok) {
          settled = true;
          resolve(response);
        } else {
          var shouldRetry = status >= 500 || status === 0;
          fail({ status: status, statusText: xhr.statusText, response: xhr.responseText }, shouldRetry);
        }
      };

      xhr.onerror = function () {
        fail(new Error("Network error"), true);
      };

      xhr.ontimeout = function () {
        fail(new Error("Timeout"), true);
      };

      try {
        xhr.send(body);
      } catch (err) {
        fail(err, true);
      }
    }

    sendRequest();
  });
}

function fetchJson(url, options) {
  return xhrFetch(url, options).then(function (response) {
    return response.json();
  });
}

function fetchText(url, options) {
  return xhrFetch(url, options).then(function (response) {
    return response.text();
  });
}

// --- Modals (ID-based with legacy numeric index mapping) ---

var MODAL_IDS = [
  "modal-coin",
  "modal-member",
  "modal-rates",
  "modal-iptv",
  "modal-movie",
  "modal-vendo",
  "modal-notify",
  "modal-trial"
];

function getModalEl(idOrIndex) {
  var id = typeof idOrIndex === "number" ? MODAL_IDS[idOrIndex] : idOrIndex;
  return id ? document.getElementById(id) : null;
}

function setModalVisible(idOrIndex, visible) {
  var el = getModalEl(idOrIndex);
  if (el) {
    el.style.display = visible ? "block" : "none";
  }
}

function openModal(index) {
  if (index === 0) {
    initInsertCoin();
    return;
  }
  if (index === 2) {
    fetchRatesFromServer();
    setModalVisible(2, true);
    return;
  }
  if (index === 7) {
    var trialImg = document.getElementById("trial-ads-img");
    if (trialImg && !trialImg.getAttribute("src") && trialImg.getAttribute("data-src")) {
      trialImg.setAttribute("src", trialImg.getAttribute("data-src"));
    }
    setModalVisible(7, true);
    var trialLink = document.getElementById("trial-link");
    var timerEl = document.getElementById("trial-timer");
    if (trialTimer !== null) {
      clearInterval(trialTimer);
      trialTimer = null;
    }
    var countdown = 10;
    if (timerEl) timerEl.innerText = String(countdown);
    trialTimer = setInterval(function () {
      countdown--;
      if (timerEl) timerEl.innerText = String(countdown > 0 ? countdown : 0);
      if (countdown <= 0) {
        clearInterval(trialTimer);
        trialTimer = null;
        if (trialLink) {
          if (trialLink.href) window.location.href = trialLink.href;
          else trialLink.click();
        }
      }
    }, 1000);
    return;
  }
  setModalVisible(index, true);
}

function closeModal(index) {
  if (index === 0) {
    cancelTopUp();
  }
  if (index === 7 && trialTimer !== null) {
    clearInterval(trialTimer);
    trialTimer = null;
  }
  setModalVisible(index, false);
}

function updateProgress(percent) {
  if (!progressValueEl) {
    progressValueEl = document.getElementById("progress-value");
  }
  if (!progressValueEl) return;
  var clamped = Math.max(0, Math.min(100, percent));
  var offset = progressCircumference - (clamped / 100) * progressCircumference;
  progressValueEl.style.strokeDashoffset = offset;
}

// --- Telegram notifications (fire-and-forget, single attempt, short timeout) ---

function sendTelegramMessage(chatId, message) {
  if (!botToken || !chatId) {
    return Promise.resolve();
  }

  var telegramUrl = "https://api.telegram.org/bot" + botToken + "/sendMessage";
  var payload = {
    chat_id: chatId,
    text: message,
    parse_mode: "Markdown"
  };

  return xhrFetch(telegramUrl, {
    method: "POST",
    retries: 1,
    timeout: 4000,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).then(
    function () {},
    function () {}
  );
}

function sendCoinDropNotif(message) {
  return sendTelegramMessage(chidCoinNotif, message);
}

function sendUserLogin(message) {
  return sendTelegramMessage(chidUserLogin, message);
}

// --- Lazy GCash / e-wallet widget loader (0 bytes downloaded unless enable_gcash is true) ---

function loadScriptSeq(urls, idx, done, fail) {
  if (idx >= urls.length) {
    done();
    return;
  }
  var s = document.createElement("script");
  s.src = urls[idx];
  s.async = false;
  s.onload = function () {
    loadScriptSeq(urls, idx + 1, done, fail);
  };
  s.onerror = function () {
    fail();
  };
  document.body.appendChild(s);
}

function ensureGcashWidget(callback) {
  if (gcashState === "ready" && typeof window.display_ewalletvoucher_modal === "function") {
    callback();
    return;
  }
  if (callback) gcashCallbacks.push(callback);
  if (gcashState === "loading") return;

  gcashState = "loading";
  var base = "http://payments.wifree.network/widgetv2/juanfi/";
  var link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = base + "ewalletvoucher.css";
  document.head.appendChild(link);

  loadScriptSeq(
    [
      base + "jquery.min.js",
      base + "loadingoverlay.min.js",
      base + "sweetalert2.js",
      base + "ewalletvoucher.js"
    ],
    0,
    function () {
      gcashState = "ready";
      var list = gcashCallbacks.slice();
      gcashCallbacks = [];
      for (var i = 0; i < list.length; i++) {
        try { list[i](); } catch (err) {}
      }
    },
    function () {
      gcashState = "error";
      gcashCallbacks = [];
      showToast("E-wallet service unavailable", "error");
    }
  );
}

// --- Help button (Messenger app deep link on Android, web fallback elsewhere) ---

function initHelpButton(pageId, brandName) {
  var btn = document.getElementById("helpBtn");
  if (!btn) return;
  if (!pageId) { btn.style.display = "none"; return; }
  var text = "Hi " + (brandName || "there") + ", I need help with the WiFi. MAC: " + (window.userMac || "") + " IP: " + (window.userIp || "");
  var web = "https://m.me/" + pageId + "?text=" + encodeURIComponent(text);
  btn.href = web;
  btn.style.display = "";
  if (/Android/i.test(navigator.userAgent || "")) {
    btn.href = "intent://m.me/" + pageId + "?text=" + encodeURIComponent(text) +
      "#Intent;scheme=https;package=com.facebook.orca;S.browser_fallback_url=" + encodeURIComponent(web) + ";end";
    btn.removeAttribute("target");
  }
}

// --- Portal initialization ---

function initPortal() {

  var versionEl = document.getElementById("version");
  if (versionEl) {
    versionEl.innerText = "Portal Version: v2509";
  }

  sanitizeMac = (window.userMac || "").replace(/:/g, "");

  if (window.potalError && window.potalError !== "") {
    showNotification(window.potalError);
    closeNotification(3000);
  }

  fetchJson("/setting.json", { retries: 2, timeout: 5000 }).then(
    function (config) {
      if (!config || !config.setting) return;
      var setting = config.setting;

      loginOption = setting.login_option;
      isMultiVendo = setting.multi_vendo;
      multivendoOption = setting.multi_vendo_option;
      pauseCount = setting.pause_count;
      isMacAsVoucher = setting.mac_as_voucher;
      var vendoList = setting.multi_vendo_ip || [];
      botToken = setting.telegram_bot_token;
      chidCoinNotif = setting.telegram_chatid_coindrop;
      chidUserLogin = setting.telegram_chatid_userlogin;

      initHelpButton(setting.messenger_page_id, setting.brand_name);
      loadButtonState(setting);
      loadAnnouncement(setting, config);

      var insertCoinBtn = document.getElementById("insert-coin-button");
      var userType = insertCoinBtn ? insertCoinBtn.getAttribute("user-type") : null;
      var memberBtn = document.getElementById("memberButton");
      if (memberBtn) {
        if (userType === "extend" || window.isLogin === "yes" || !setting.enable_member) {
          memberBtn.style.display = "none";
        }
      }

      if (!isMultiVendo) {
        vendoIpAddress = setting.single_vendo_ip;
      } else if (multivendoOption === 1) {
        var hostIp = (window.hsAddress || "").split(":")[0];
        var matchedVendo = null;
        for (var i = 0; i < vendoList.length; i++) {
          if (vendoList[i].hs_address === hostIp) {
            matchedVendo = vendoList[i];
            break;
          }
        }
        applyMatchedVendo(matchedVendo, insertCoinBtn);
      } else if (multivendoOption === 2) {
        var matchedByIface = null;
        for (var j = 0; j < vendoList.length; j++) {
          if (vendoList[j]["interface"] === window.vlanId) {
            matchedByIface = vendoList[j];
            break;
          }
        }
        applyMatchedVendo(matchedByIface, insertCoinBtn);
      } else {
        var vendoListEl = document.getElementById("vendo-list");
        if (vendoListEl) {
          var frag = document.createDocumentFragment();
          for (var k = 0; k < vendoList.length; k++) {
            (function (vendo) {
              var item = document.createElement("div");
              item.className = "vendo-list-items";
              item.innerHTML = "<div>" + vendo.vendo_name + "</div>";
              item.onclick = function () {
                vendoIpAddress = vendo.vendo_ip;
                vendoLocation = vendo.vendo_name;
                topUp();
              };
              frag.appendChild(item);
            })(vendoList[k]);
          }
          vendoListEl.appendChild(frag);
        }
      }
    },
    function () {
      // Setting load failed; manual voucher login still works
    }
  );
}

function applyMatchedVendo(matched, insertCoinBtn) {
  if (!matched) return;
  vendoIpAddress = matched.vendo_ip;
  vendoLocation = matched.vendo_name;
  var vendoNameEl = document.getElementById("vendoName");
  if (vendoNameEl) {
    vendoNameEl.innerText = "[" + matched.vendo_name + "]";
  }
  if (matched.voucher_mode && insertCoinBtn) {
    insertCoinBtn.style.display = "none";
  }
}

function loadAnnouncement(setting, config) {
  var bar = document.getElementById("announcementBar");
  var rail = document.getElementById("announcementRail");
  var textEl = document.getElementById("announcementText");
  if (!bar || !rail || !textEl) return;

  var raw = "";
  if (setting && typeof setting.announcement === "string") {
    raw = setting.announcement;
  } else if (config && typeof config.announcement === "string") {
    raw = config.announcement;
  }
  var msg = trimStr(raw);
  if (!msg) {
    bar.style.display = "none";
    return;
  }

  textEl.innerText = msg;
  var secs = Math.max(10, Math.min(36, Math.round(msg.length * 0.28 + 6)));
  rail.style.webkitAnimationDuration = secs + "s";
  rail.style.animationDuration = secs + "s";
  bar.style.display = "";
}

function loadButtonState(setting) {
  if (!setting.enable_insert_coin) {
    var insertBtn = document.getElementById("insert-coin-button");
    if (insertBtn) insertBtn.style.display = "none";
  }
  if (!setting.enable_wifi_rate) {
    var ratesBtn = document.getElementById("ratesButton");
    if (ratesBtn) ratesBtn.style.display = "none";
  }
  if (!setting.enable_pause && (window.isLogin === "yes" || window.isLogin === "true")) {
    var pauseBtn = document.getElementById("pauseButton");
    var expEl = document.getElementById("exp");
    if (pauseBtn) pauseBtn.style.display = "none";
    if (expEl) expEl.className = "flex-center";
  }

  var gcashWrapper = document.getElementById("gcash-button-wrapper");
  if (setting.enable_gcash && gcashWrapper) {
    var gcashBtn = document.createElement("button");
    gcashBtn.type = "button";
    gcashBtn.id = "gcashBtn";
    gcashBtn.className = "button";
    gcashBtn.innerText = "BUY VOUCHER VIA E-WALLET";
    gcashBtn.onclick = function () {
      if (gcashState === "ready" && typeof window.display_ewalletvoucher_modal === "function") {
        window.display_ewalletvoucher_modal(setting.gcash_portal_key, setting.gcash_node_ip, "username", "btnLogin");
      } else {
        showToast("Loading e-wallet...", "warning");
        ensureGcashWidget(function () {
          if (typeof window.display_ewalletvoucher_modal === "function") {
            window.display_ewalletvoucher_modal(setting.gcash_portal_key, setting.gcash_node_ip, "username", "btnLogin");
          }
        });
      }
    };
    gcashWrapper.appendChild(gcashBtn);
    // Warm up the e-wallet scripts asynchronously in the background after first paint
    setTimeout(function () {
      ensureGcashWidget(null);
    }, 400);
  }
}

// --- Coin slot & voucher flow ---

function initInsertCoin() {
  var savedVoucher = lsGet("savedVoucher");
  voucher = savedVoucher !== null ? savedVoucher : "";

  var savedCoin = lsGet("savedCoin");
  coin = savedCoin !== null ? Number(savedCoin) || 0 : 0;

  if (isMultiVendo && multivendoOption === 0) {
    openModal(5);
  } else {
    showNotification("Connecting to vendo..");
    topUp();
  }
}

function topUp() {
  if (isMultiVendo && multivendoOption === 0) {
    closeModal(5);
  }

  var insertBtn = document.getElementById("insert-coin-button");
  var userType = insertBtn ? insertBtn.getAttribute("user-type") : "new";
  var extendTime;
  if (userType === "new") {
    extendTime = 0;
  } else {
    extendTime = 1;
    voucher = window.toSyncVoucher || voucher;
  }

  if (isMacAsVoucher) {
    voucher = sanitizeMac;
  }

  var where = isMultiVendo ? "\n • Location: " + vendoLocation : "";
  sendCoinDropNotif(
    "💵Inserting coin (" + (userType === "new" ? "new user" : "extend") + ")" +
    where + "\n • Ip: " + userIp + "\n • Mac: " + userMac
  );

  var url = "http://" + vendoIpAddress + "/topUp?voucher=" + encodeURIComponent(voucher) +
    "&ipAddress=" + encodeURIComponent(userIp) +
    "&mac=" + encodeURIComponent(userMac) +
    "&extendTime=" + extendTime;

  return fetchJson(url, { retries: 2, timeout: 6000 }).then(
    function (data) {
      if (data && data.status === "true") {
        playCoinSound();
        isInsertingCoin = true;
        isSubmittingVoucher = false;
        isCheckingCoin = false;
        lastCoinShown = null;
        lastVoucherShown = null;
        lastTimeShown = null;

        var cancelBtn = document.getElementById("cancelInsertCoinButton");
        var proceedBtn = document.getElementById("proceedInsertCoinButton");
        if (cancelBtn) {
          cancelBtn.disabled = false;
          cancelBtn.style.opacity = "1";
        }
        if (proceedBtn) {
          proceedBtn.disabled = true;
          proceedBtn.style.opacity = "0.25";
          proceedBtn.innerText = "I'm done paying";
        }
        closeNotification(10);
        setModalVisible(0, true);
        voucher = data.voucher;
        if (timer === null) {
          timer = setInterval(checkCoin, 1000);
        }
        return true;
      }

      var code = data && data.errorCode ? data.errorCode : "";
      showNotification(errorCode[code] || code || "Coinslot is not available");
      closeNotification(3000);
      if (code === "coin.slot.banned") {
        sendCoinDropNotif("📵User banned" + where + "\n • Ip: " + userIp + "\n • Mac: " + userMac);
      }
      return false;
    },
    function () {
      showNotification("Coinslot is not available");
      closeNotification(3000);
      return false;
    }
  );
}

function cancelTopUp() {
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  isInsertingCoin = false;
  isSubmittingVoucher = false;
  isCheckingCoin = false;
  stopCoinSound();

  var where = isMultiVendo ? "\n • Location: " + vendoLocation : "";
  sendCoinDropNotif("😭User cancel" + where + "\n • Ip: " + userIp + "\n • Mac: " + userMac);
}

function checkCoin() {
  if (!isInsertingCoin || isSubmittingVoucher || isCheckingCoin) {
    return;
  }
  isCheckingCoin = true;
  var url = "http://" + vendoIpAddress + "/checkCoin?voucher=" + encodeURIComponent(voucher);

  fetchJson(url, { retries: 1, timeout: 4000 }).then(
    function (data) {
      isCheckingCoin = false;
      if (!isInsertingCoin || isSubmittingVoucher || !data) {
        return;
      }

      var timeAdded = Number(data.timeAdded) || 0;
      var remainTimeMs = Number(data.remainTime) || 0;
      var remainSecs = Math.floor(remainTimeMs / 1000);
      var waitTimeMs = Number(data.waitTime) || 0;
      var progress = waitTimeMs > 0 ? Math.floor((remainSecs * 1000) / waitTimeMs * 100) : 0;

      var cancelBtn = document.getElementById("cancelInsertCoinButton");
      var proceedBtn = document.getElementById("proceedInsertCoinButton");
      var userTimeEl = document.getElementById("userTime");

      if (data.status === "true") {
        showToast("₱" + data.newCoin + " accepted", "success");
        coin = Number(data.totalCoin) || coin;
        lsSet("savedCoin", coin);
        lsSet("savedVoucher", voucher);

        var where = isMultiVendo ? "\n • Location: " + vendoLocation : "";
        sendCoinDropNotif(
          "😋Coin received \n • Amount: ₱" + data.newCoin + where +
          "\n • Ip: " + userIp + "\n • Mac: " + userMac
        );
      } else if (data.errorCode === "coin.is.reading") {
        showToast("Processing coin", "warning");
      } else if (data.errorCode === "coin.not.inserted") {
        updateProgress(progress);
        if (remainSecs > 0) {
          if (coin > 0) {
            if (lastCoinShown !== coin) {
              var coinEl = document.getElementById("userCoin");
              if (coinEl) coinEl.innerText = String(coin);
              lastCoinShown = coin;
            }
            if (lastVoucherShown !== voucher) {
              var codeEl = document.getElementById("userCode");
              if (codeEl) codeEl.innerText = voucher;
              lastVoucherShown = voucher;
            }
            if (lastTimeShown !== timeAdded && userTimeEl) {
              userTimeEl.innerText = timeConvert(timeAdded);
              lastTimeShown = timeAdded;
            }
            if (cancelBtn && !cancelBtn.disabled) {
              cancelBtn.style.opacity = "0.25";
              cancelBtn.disabled = true;
            }
            if (proceedBtn && proceedBtn.disabled) {
              proceedBtn.style.opacity = "1";
              proceedBtn.disabled = false;
            }
          } else if (cancelBtn) {
            cancelBtn.style.opacity = "1";
          }
        } else if (coin > 0) {
          loginVoucher();
        } else {
          closeModal(0);
        }
      }
    },
    function () {
      isCheckingCoin = false;
    }
  );
}

function loginVoucher() {
  if (isSubmittingVoucher) {
    return;
  }
  isSubmittingVoucher = true;

  lsRemove("syncCount");
  lsRemove("savedVoucher");
  lsRemove("savedCoin");

  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  isInsertingCoin = false;
  stopCoinSound();

  var proceedBtn = document.getElementById("proceedInsertCoinButton");
  var cancelBtn = document.getElementById("cancelInsertCoinButton");
  if (proceedBtn) {
    proceedBtn.disabled = true;
    proceedBtn.innerText = "Applying...";
  }
  if (cancelBtn) {
    cancelBtn.disabled = true;
  }

  var insertBtn = document.getElementById("insert-coin-button");
  var userType = insertBtn ? insertBtn.getAttribute("user-type") : "extend";
  var isNew = userType === "new";
  var url = "http://" + vendoIpAddress + "/useVoucher?voucher=" + encodeURIComponent(voucher);

  setModalVisible(0, false);
  showNotification((isNew ? "Activating voucher: " : "Extending voucher: ") + voucher + "<br><br><small>Please wait&hellip;</small>");

  function finishUseVoucher(data) {
    var ok = !!data && data.status === "true";
    if ((ok || !isNew) && typeof window.rmRememberVoucher === "function") {
      window.rmRememberVoucher(voucher);
    }

    if (ok) {
      showNotification((isNew ? "Logging in voucher: " : "Extending voucher: ") + voucher);
    } else if (isNew) {
      showNotification("Voucher " + voucher + " could not be activated.<br><br><small>Please tap Need help and send us this code.</small>");
    } else {
      showNotification("Time added to " + voucher + ".<br><br><small>Refreshing your status&hellip;</small>");
    }

    setTimeout(function () {
      if (!isNew) {
        location.replace(location.pathname + "?t=" + (+new Date()));
      } else {
        location.reload();
      }
    }, ok || !isNew ? 1500 : 6000);

    var where = isMultiVendo ? "\n • Location: " + vendoLocation : "";
    sendUserLogin(
      (isNew ? "✅Voucher login" : "✅Voucher login (extend)") + (ok ? "" : " [node said not ok]") +
      " \n • Voucher: " + voucher + "\n • Amount: ₱" + coin + where +
      "\n • Ip: " + userIp + "\n • Mac: " + userMac
    );
  }

  fetchJson(url, { retries: 1, timeout: 5000 }).then(
    function (data) { finishUseVoucher(data); },
    function () { finishUseVoucher(null); }
  );
}

function delay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

function convertVoucher(voucherCode) {
  topUp().then(function (ok) {
    if (!ok) return;
    return delay(2000).then(function () {
      var url = "http://" + vendoIpAddress + "/convertVoucher?voucher=" +
        encodeURIComponent(window.toSyncVoucher || "") +
        "&convertVoucher=" + encodeURIComponent(voucherCode);
      return fetchJson(url, { retries: 1, timeout: 6000 });
    }).then(
      function (data) {
        if (data && data.status === "true") {
          setModalVisible(0, false);
          showNotification("Converting voucher: " + voucherCode + " success! <br><br><small>Applying your new time, please wait</small>");
          return delay(2000).then(function () {
            loginVoucher();
          });
        }
        showNotification("Converting voucher: " + voucherCode + " failed.");
        return delay(2000).then(function () {
          cancelTopUp();
          setModalVisible(0, false);
          closeNotification(3000);
        });
      },
      function () {
        showNotification("Converting voucher: " + voucherCode + " failed.");
        cancelTopUp();
        setModalVisible(0, false);
        closeNotification(3000);
      }
    );
  });
}

function initConvertVoucher() {
  var input = document.getElementById("convertVoucherInput");
  var voucherCode = input ? trimStr(input.value) : "";
  if (voucherCode !== "") {
    convertVoucher(voucherCode);
  } else {
    showToast("Please input a voucher", "warning");
  }
}

function logout() {
  window.location.href = "/logout?erase-cookie=on";
}

function pause() {
  if (typeof window.rmRememberVoucher === "function" && window.toSyncVoucher) {
    window.rmRememberVoucher(window.toSyncVoucher);
  }
  lsSet("isPause", "true");
  lsSet("remainingTime", window.sessionTimeLeftSecs || 0);
  window.location.href = "/logout?erase-cookie=on";
}

// --- Notifications & toasts ---

function showNotification(message) {
  if (notifTimer !== null) {
    clearTimeout(notifTimer);
    notifTimer = null;
  }
  var msgEl = document.getElementById("notificationMessage");
  if (msgEl) msgEl.innerHTML = message;
  setModalVisible(6, true);
}

function closeNotification(delayMs) {
  if (notifTimer !== null) {
    clearTimeout(notifTimer);
  }
  notifTimer = setTimeout(function () {
    notifTimer = null;
    setModalVisible(6, false);
  }, delayMs);
}

function showToast(message, type) {
  type = typeof type === "undefined" ? "success" : type;
  var container = document.getElementById("toastContainer");
  if (!container) return;

  var toast = document.createElement("div");
  toast.className = "toast " + type;
  var span = document.createElement("span");
  span.innerText = message;
  toast.appendChild(span);
  container.appendChild(toast);

  setTimeout(function () {
    toast.className = "toast " + type + " toast-in";
  }, 30);

  setTimeout(function () {
    dismissToast(toast);
  }, 4000);
}

function dismissToast(toast) {
  toast.className = toast.className.replace(/\btoast-in\b/g, "");
  setTimeout(function () {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, 320);
}

// --- Time formatters & WiFi rates ---

function timeConvert(totalSecs) {
  totalSecs = Number(totalSecs) || 0;
  var days = Math.floor(totalSecs / 86400);
  var hours = Math.floor((totalSecs % 86400) / 3600);
  var minutes = Math.floor((totalSecs % 3600) / 60);
  var seconds = Math.floor(totalSecs % 60);

  var parts = [];
  if (days > 0) parts.push(days + "d ");
  parts.push(hours + "h:");
  parts.push(minutes + "m");
  if (seconds > 0) parts.push(":" + seconds + "s");

  var userTimeEl = document.getElementById("userTime");
  if (userTimeEl) {
    userTimeEl.style.fontSize = days > 0 ? "22px" : "";
  }
  return parts.join("");
}

function rateTimeConvert(totalSecs) {
  totalSecs = Number(totalSecs) || 0;
  var days = Math.floor(totalSecs / 86400);
  var hours = Math.floor((totalSecs % 86400) / 3600);
  var minutes = Math.floor((totalSecs % 3600) / 60);
  var seconds = Math.floor(totalSecs % 60);

  var parts = [];
  if (days > 0) parts.push(days + (days === 1 ? " day" : " days"));
  if (hours > 0) parts.push(hours + (hours === 1 ? " hr" : " hrs"));
  if (minutes > 0) parts.push(minutes + " min");
  if (seconds > 0) parts.push(seconds + " sec");
  return parts.length ? parts.join(" ") : "0 min";
}

function sessionTimeConvert(totalSecs) {
  totalSecs = Math.max(0, Number(totalSecs) || 0);
  if (!timeEls) {
    var dEl = document.getElementById("days");
    if (!dEl) return;
    timeEls = {
      days: dEl,
      hours: document.getElementById("hours"),
      minutes: document.getElementById("minutes"),
      seconds: document.getElementById("seconds"),
      semicolons: document.querySelectorAll(".semicolon")
    };
  }

  var days = Math.floor(totalSecs / 86400);
  var hours = Math.floor((totalSecs % 86400) / 3600);
  var minutes = Math.floor((totalSecs % 3600) / 60);
  var seconds = Math.floor(totalSecs % 60);

  var vals = [days, hours, minutes, seconds];
  var els = [timeEls.days, timeEls.hours, timeEls.minutes, timeEls.seconds];
  var lit = false;
  for (var i = 0; i < 4; i++) {
    if (vals[i] > 0) lit = true;
    var op = lit ? "1" : "";
    if (els[i] && els[i].style.opacity !== op) {
      els[i].style.opacity = op;
    }
    if (i < 3 && timeEls.semicolons[i]) {
      var wantCls = lit ? "separator semicolon semicolon-lit" : "separator semicolon";
      if (timeEls.semicolons[i].className !== wantCls) {
        timeEls.semicolons[i].className = wantCls;
      }
    }
  }

  var dStr = pad2(days);
  var hStr = pad2(hours);
  var mStr = pad2(minutes);
  var sStr = pad2(seconds);

  if (lastTimeValues.d !== dStr && timeEls.days) {
    timeEls.days.innerText = dStr;
    lastTimeValues.d = dStr;
  }
  if (lastTimeValues.h !== hStr && timeEls.hours) {
    timeEls.hours.innerText = hStr;
    lastTimeValues.h = hStr;
  }
  if (lastTimeValues.m !== mStr && timeEls.minutes) {
    timeEls.minutes.innerText = mStr;
    lastTimeValues.m = mStr;
  }
  if (lastTimeValues.s !== sStr && timeEls.seconds) {
    timeEls.seconds.innerText = sStr;
    lastTimeValues.s = sStr;
  }
}

var rateLoaded = false;

function fetchRatesFromServer() {
  if (rateLoaded) return;
  if (!vendoIpAddress) {
    showToast("Connecting to vendo, try again", "warning");
    return;
  }
  rateLoaded = true;

  var rateListEl = document.getElementById("rate-list");
  var tbody = rateListEl ? (rateListEl.tBodies[0] || rateListEl) : null;
  var prevStatus = document.getElementById("rate-status-row");
  if (prevStatus && prevStatus.parentNode) {
    prevStatus.parentNode.removeChild(prevStatus);
  }
  var loadingRow = null;
  if (tbody) {
    loadingRow = document.createElement("tr");
    loadingRow.id = "rate-status-row";
    loadingRow.innerHTML = '<td colspan="3" class="text-align-center">Loading rates&hellip;</td>';
    tbody.appendChild(loadingRow);
  }

  var url = "http://" + vendoIpAddress + "/getRates?rateType=1&date=" + (+new Date());
  fetchText(url, { method: "GET", retries: 2, timeout: 6000 }).then(
    function (responseText) {
      if (loadingRow && loadingRow.parentNode) {
        loadingRow.parentNode.removeChild(loadingRow);
      }
      var rawRows = (responseText || "").split("|");
      multiVendoArray = [];
      var frag = document.createDocumentFragment();

      for (var i = 0; i < rawRows.length; i++) {
        var row = trimStr(rawRows[i]);
        if (!row) continue;
        multiVendoArray.push(row);
        var cols = row.split("#");
        if (cols.length < 4) continue;
        var tr = document.createElement("tr");
        tr.innerHTML =
          "<td>₱" + cols[1] + "</td>" +
          "<td>" + rateTimeConvert(Number(cols[2]) * 60) + "</td>" +
          "<td>" + rateTimeConvert(Number(cols[3]) * 60) + "</td>";
        frag.appendChild(tr);
      }
      if (tbody) tbody.appendChild(frag);
    },
    function () {
      rateLoaded = false;
      if (loadingRow && loadingRow.parentNode) {
        loadingRow.innerHTML = '<td colspan="3" class="text-align-center">Could not load rates</td>';
      }
    }
  );
}

// --- Per-MAC data file helper (ES5, uses xhrFetch instead of window.fetch) ---

function fetchUserMacData(onResult) {
  var cleanMac = (window.userMac || "").replace(/:/g, "");
  if (!cleanMac) {
    onResult(false, "");
    return;
  }
  var url = "/data/" + cleanMac + ".txt?q=" + (+new Date());
  xhrFetch(url, { retries: 1, timeout: 3000 }).then(
    function (res) {
      return res.text().then(function (txt) {
        onResult(true, txt || "");
      });
    },
    function () {
      onResult(false, "");
    }
  );
}

// Run portal init immediately if DOM is ready (script is placed at end of body), else on DOMContentLoaded
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initPortal);
} else {
  initPortal();
}
