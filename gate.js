// gate.js - 门户各页面共享的保险库密码门（内联全屏，不跳转）
// 依赖同目录 github-token-vault.js；未解锁时隐藏页面内容，解锁后原地放行。
(function () {
  "use strict";

  var v = window.GithubTokenVault;
  if (!v) return;

  var STYLE_ID = "portal-gate-style";
  var GATE_ID = "portal-gate";

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement("style");
    st.id = STYLE_ID;
    st.textContent = [
      "html.portal-gate-locked body { visibility: hidden !important; }",
      "#" + GATE_ID + "{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(29,36,48,.55);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;}",
      "#" + GATE_ID + "[hidden]{display:none !important;}",
      ".portal-gate-panel{width:min(420px,100%);background:#fff;border:1px solid #e5e8ed;border-radius:14px;padding:18px 16px 14px;box-shadow:0 18px 48px rgba(0,0,0,.35);}",
      ".portal-gate-panel h2{margin:0 0 6px;font-size:17px;font-weight:650;color:#1d2430;}",
      ".portal-gate-lede{margin:0 0 14px;font-size:12px;line-height:1.45;color:#4a5566;}",
      ".portal-gate-field{margin-bottom:10px;}",
      ".portal-gate-field label{display:block;margin:0 0 4px;font-size:12px;color:#4a5566;}",
      ".portal-gate-field input[type=password]{width:100%;height:36px;border:1px solid #d3d9e2;border-radius:8px;background:#fafbfc;color:#1d2430;padding:0 10px;font-size:14px;box-sizing:border-box;}",
      ".portal-gate-field input:focus{outline:none;border-color:#3b6fe0;box-shadow:0 0 0 3px #edf3ff;}",
      ".portal-gate-remember{display:flex;align-items:center;gap:6px;font-size:12px;color:#4a5566;}",
      ".portal-gate-err{margin:8px 0 0;font-size:12px;color:#d64545;min-height:1.2em;}",
      ".portal-gate-actions{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:12px;}",
      ".portal-gate-seal{margin-right:auto;font-size:12px;color:#4a5566;}",
      ".portal-gate-btn{border:1px solid #3b6fe0;background:#3b6fe0;color:#fff;font-weight:600;padding:7px 13px;border-radius:7px;cursor:pointer;font-size:12px;}",
      ".portal-gate-btn:hover{background:#2f60c9;}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function buildGate() {
    var gate = document.createElement("div");
    gate.id = GATE_ID;
    gate.setAttribute("role", "dialog");
    gate.setAttribute("aria-modal", "true");
    gate.innerHTML =
      '<div class="portal-gate-panel">' +
        '<h2>输入密码</h2>' +
        '<p class="portal-gate-lede" id="pgLede"></p>' +
        '<div class="portal-gate-field">' +
          '<label for="pgPass">密码</label>' +
          '<input id="pgPass" type="password" autocomplete="current-password" placeholder="解密密码">' +
        '</div>' +
        '<label class="portal-gate-remember"><input type="checkbox" id="pgRemember" checked> 记住密码（下次自动解锁）</label>' +
        '<p class="portal-gate-err" id="pgErr" aria-live="polite"></p>' +
        '<div class="portal-gate-actions">' +
          '<a class="portal-gate-seal" id="pgSeal" href="https://betterma.github.io/pages/vault-seal.html" target="_blank" rel="noopener noreferrer">还没有密文？去封存</a>' +
          '<button type="button" class="portal-gate-btn" id="pgConfirm">解锁</button>' +
        '</div>' +
      '</div>';
    return gate;
  }

  function enterLocked() {
    document.documentElement.classList.add("portal-gate-locked");
  }
  function leaveLocked() {
    document.documentElement.classList.remove("portal-gate-locked");
  }

  function boot() {
    injectStyle();
    var gate = buildGate();
    // 挂到 html 下，避免被 body 的 visibility:hidden 连带隐藏
    document.documentElement.appendChild(gate);

    var lede = gate.querySelector("#pgLede");
    var seal = gate.querySelector("#pgSeal");
    var err = gate.querySelector("#pgErr");
    var pass = gate.querySelector("#pgPass");
    var remember = gate.querySelector("#pgRemember");
    var submit = gate.querySelector("#pgConfirm");

    function refreshLede() {
      var has = v.hasBlob();
      if (lede) lede.textContent = has ? "输入密码解锁后查看本页；勾选记住后下次自动解锁。" : "还没有加密好的 Token，请先完成封存。";
      if (seal) seal.style.visibility = has ? "hidden" : "visible";
    }

    function done() {
      gate.hidden = true;
      leaveLocked();
    }

    async function onSubmit() {
      if (err) err.textContent = "";
      var pw = pass ? pass.value : "";
      var rem = !!(remember && remember.checked);
      try {
        if (!v.hasBlob()) throw new Error("尚未封存：请先生成密文并写入代码");
        if (!pw) throw new Error("请输入密码");
        await v.unlock(String(pw), { remember: rem });
        done();
      } catch (e) {
        if (err) err.textContent = (e && e.message) || "解锁失败";
      }
    }

    submit.addEventListener("click", function () { void onSubmit(); });
    pass.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); void onSubmit(); }
    });

    if (v.isUnlocked()) { done(); return; }
    v.tryAutoUnlock().then(function (ok) {
      if (ok) { done(); return; }
      enterLocked();
      refreshLede();
      gate.hidden = false;
      if (pass) pass.focus();
    }).catch(function () {
      enterLocked();
      refreshLede();
      gate.hidden = false;
      if (pass) pass.focus();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
