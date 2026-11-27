// ==UserScript==
// @name         Betterwati —— Wati 主題 / 介面精簡
// @namespace    betterwati
// @version      1.3.2
// @description  Wati 團隊收件箱：自訂配色主題、介面精簡、對話排序、訂單號連結、訂單框
// @author       betterwati
// @match        https://live.wati.io/7/*
// @run-at       document-start
// @grant        none
// @updateURL    https://raw.githubusercontent.com/8g6487/better-wati/main/betterwati.user.js
// @downloadURL  https://raw.githubusercontent.com/8g6487/better-wati/main/betterwati.user.js
// ==/UserScript==

/*
 * 這個檔案是由 build-userscript.ps1 自動產生的，請不要直接改它：
 *   1. 改 theme.js / content.js
 *   2. 執行 build-userscript.ps1
 *   3. 把產生的 betterwati.user.js 貼進 Tampermonkey（或上傳到 GitHub，TM 會自動更新）
 *
 * 與擴充版本的差異：
 *   - 執行環境是頁面的 main world（@grant none），沒有 chrome.storage，
 *     theme.js 會自動退回 localStorage 儲存設定（theme.js 內所有 chrome.* 都有 guard）。
 *   - theme.js 仍在 document-start 執行（不會先閃原色）；
 *     content.js 延到 DOMContentLoaded 才跑（它原本在擴充裡就是 document_idle）。
 */

/* ---------- 來源標記 + 重複執行保護 ---------- */
(function () {
  try {
    var existing = document.documentElement.getAttribute("data-bw-src");
    if (existing) {
      console.info("[betterwati] 已由 " + existing + " 套用，TM 版跳過");
      return;
    }
    document.documentElement.setAttribute("data-bw-src", "tm");
  } catch (e) {
    /* ignore */
  }

/* ===================== theme.js（document-start） ===================== */
/**
 * Betterwati — 自訂主題 (theme.js)
 * ------------------------------------------------------------------
 * 用 5 個顏色即可換掉 Wati 的整體配色：
 *   背景 (bg) / 面板 (surface) / 文字 (text) / 主色 (accent) / 對方氣泡 (in)
 * 其餘顏色（邊框、次要文字、hover、我方氣泡…）全部由這 5 色自動推導。
 *
 * 原理：Wati 的介面幾乎都吃一組 CSS 變數（--wati-*），
 *      我們只在 html[data-bw-theme] 上重新定義這組變數，
 *      再對少數硬編碼顏色的容器（sidebar / 氣泡 / MUI Paper …）做 !important 覆蓋。
 *
 * 設定會存到 chrome.storage.local（不可用時退回 localStorage）。
 */
(() => {
  "use strict";

  const ATTR = "data-bw-theme";
  const DARK_ATTR = "data-bw-dark";
  const CORE_STYLE_ID = "bw-theme-core";
  const VAR_STYLE_ID = "bw-theme-vars";
  const HOST_ID = "bw-theme-host";
  const STORAGE_KEY = "bw-theme-v1";

  /* ------------------------------------------------------------------ */
  /* 顏色工具                                                            */
  /* ------------------------------------------------------------------ */

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function toRgb(hex) {
    let h = String(hex || "").trim().replace(/^#/, "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function toHex(rgb) {
    const f = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
    return "#" + f(rgb.r) + f(rgb.g) + f(rgb.b);
  }

  function mix(a, b, t) {
    const A = toRgb(a) || { r: 0, g: 0, b: 0 };
    const B = toRgb(b) || { r: 255, g: 255, b: 255 };
    return toHex({
      r: A.r + (B.r - A.r) * t,
      g: A.g + (B.g - A.g) * t,
      b: A.b + (B.b - A.b) * t,
    });
  }

  function luminance(hex) {
    const c = toRgb(hex);
    if (!c) return 1;
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }

  function readableOn(bg) {
    return luminance(bg) > 0.42 ? "#14181c" : "#f3f6fb";
  }

  function contrastRatio(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  // 把 fg 逐步推向「與 bg 相反的一側」，直到對比達到 target（次要文字不要淡到看不清）
  function ensureContrast(fg, bg, target) {
    const goal = readableOn(bg);
    let out = fg;
    for (let i = 0; i < 16 && contrastRatio(out, bg) < target; i++) out = mix(out, goal, 0.12);
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 由 5 色推導出整套變數                                                */
  /* ------------------------------------------------------------------ */

  function derive(c) {
    const surface = c.surface || "#ffffff";
    const bg = c.bg || "#efeef6";
    const text = c.text || "#1b1d1c";
    const accent = c.accent || "#1f934c";
    const isDark = luminance(surface) < 0.42;

    const rail = isDark ? mix(bg, surface, 0.55) : mix(bg, surface, 0.6);
    const surface2 = isDark ? mix(surface, "#ffffff", 0.05) : mix(surface, bg, 0.55);
    const surface3 = isDark ? mix(surface, "#ffffff", 0.1) : mix(surface, bg, 0.9);
    const textMuted = ensureContrast(mix(text, surface, 0.4), surface, 3.2);
    const textFaint = ensureContrast(mix(text, surface, 0.6), surface, 2.4);
    const border = mix(surface, text, isDark ? 0.09 : 0.13);
    const borderStrong = mix(surface, text, isDark ? 0.18 : 0.28);
    const accentHover = mix(accent, isDark ? "#ffffff" : "#000000", 0.15);
    const accentText = readableOn(accent);
    const accentSubtle = mix(surface, accent, isDark ? 0.24 : 0.1);
    const accentSubtleHover = mix(surface, accent, isDark ? 0.34 : 0.18);

    const bubbleIn = c.in || (isDark ? mix(surface, accent, 0.22) : "#dcf0e4");
    const bubbleOut = c.out || mix(surface, accent, isDark ? 0.18 : 0.07);

    return {
      isDark,
      vars: {
        "--bw-bg": bg,
        "--bw-surface": surface,
        "--bw-surface-2": surface2,
        "--bw-surface-3": surface3,
        "--bw-rail": rail,
        "--bw-text": text,
        "--bw-text-muted": textMuted,
        "--bw-text-faint": textFaint,
        "--bw-border": border,
        "--bw-border-strong": borderStrong,
        "--bw-accent": accent,
        "--bw-accent-hover": accentHover,
        "--bw-accent-text": accentText,
        "--bw-accent-subtle": accentSubtle,
        "--bw-accent-subtle-hover": accentSubtleHover,
        "--bw-bubble-in": bubbleIn,
        "--bw-bubble-in-text": readableOn(bubbleIn),
        "--bw-bubble-out": bubbleOut,
        "--bw-bubble-out-text": readableOn(bubbleOut),
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* 預設主題                                                            */
  /* ------------------------------------------------------------------ */

  const PRESETS = [
    {
      id: "wati",
      name: "預設淺色",
      colors: { bg: "#efeef6", surface: "#ffffff", text: "#1b1d1c", accent: "#1f934c", in: "#dcf0e4", out: "#f6f7f6" },
    },
    {
      id: "navy",
      name: "深海",
      colors: { bg: "#0f1218", surface: "#171b23", text: "#e6eaf2", accent: "#4f8cff", in: "#1d3a2e", out: "#1d2430" },
    },
    {
      id: "midnight",
      name: "午夜",
      colors: { bg: "#0b0912", surface: "#15121f", text: "#ece7fa", accent: "#a78bfa", in: "#2a2140", out: "#1e1a2c" },
    },
    {
      id: "graphite",
      name: "石墨",
      colors: { bg: "#0e0f10", surface: "#17181a", text: "#e9eae7", accent: "#34d399", in: "#1c2b23", out: "#202225" },
    },
    {
      id: "forest",
      name: "森語",
      colors: { bg: "#eaf2ec", surface: "#ffffff", text: "#1f2a22", accent: "#2b7a4b", in: "#dff0e3", out: "#f2f7f2" },
    },
    {
      id: "sand",
      name: "暖砂",
      colors: { bg: "#f4efe6", surface: "#fffdfa", text: "#2b2622", accent: "#b5713a", in: "#f7e7d3", out: "#f7f2ea" },
    },
    {
      id: "ocean",
      name: "海洋",
      colors: { bg: "#e9f1f7", surface: "#ffffff", text: "#16202b", accent: "#0f7bd4", in: "#d9ecfa", out: "#f1f6fa" },
    },
    {
      id: "rose",
      name: "玫瑰",
      colors: { bg: "#f7eef2", surface: "#fffdfe", text: "#2b1f26", accent: "#c94b7b", in: "#fbe2ec", out: "#faf1f5" },
    },
  ];

  const FIELDS = [
    { key: "bg", label: "背景", hint: "頁面底色" },
    { key: "surface", label: "面板", hint: "側欄 / 聊天區" },
    { key: "text", label: "文字", hint: "主要文字" },
    { key: "accent", label: "主色", hint: "按鈕 / 連結" },
    { key: "in", label: "客戶氣泡", hint: "對方訊息" },
  ];

  /* ------------------------------------------------------------------ */
  /* 靜態 CSS（用 html[data-bw-theme] 開關）                              */
  /* ------------------------------------------------------------------ */

  const CORE_CSS = `
html[data-bw-theme]{
  --wati-grey-0:var(--bw-surface);
  --wati-grey-50:var(--bw-surface-2);
  --wati-grey-100:var(--bw-border);
  --wati-grey-200:var(--bw-border-strong);
  --wati-grey-300:var(--bw-border-strong);
  --wati-grey-400:var(--bw-text-muted);
  --wati-grey-500:var(--bw-text-muted);
  --wati-grey-600:var(--bw-text-muted);
  --wati-grey-700:var(--bw-text);
  --wati-grey-800:var(--bw-text);
  --wati-grey-900:var(--bw-text);

  --wati-surface-default:var(--bw-surface);
  --wati-surface-subtle:var(--bw-surface-2);
  --wati-surface-hover:var(--bw-surface-3);
  --wati-surface-disabled:var(--bw-surface-2);
  --wati-surface-primary-default:var(--bw-accent);
  --wati-surface-primary-subtle:var(--bw-accent-subtle);
  --wati-surface-primary-subtle-hover:var(--bw-accent-subtle-hover);
  --wati-surface-primary-dark:var(--bw-accent-hover);
  --wati-surface-primary-hover:var(--bw-accent-hover);
  --wati-surface-success-subtle:var(--bw-accent-subtle);
  --wati-surface-success-default:var(--bw-accent);
  --wati-surface-error-subtle:var(--bw-bubble-out);
  --wati-surface-warning-subtle:var(--bw-bubble-out);

  --wati-text-title:var(--bw-text);
  --wati-text-body:var(--bw-text);
  --wati-text-subtitle:var(--bw-text-muted);
  --wati-text-caption:var(--bw-text-faint);
  --wati-text-disabled:var(--bw-text-faint);
  --wati-text-placeholder:var(--bw-text-faint);
  --wati-text-primary-default:var(--bw-accent);
  --wati-text-primary-dark:var(--bw-accent-hover);
  --wati-text-success-default:var(--bw-accent);
  --wati-text-connection-status:var(--bw-accent);

  --wati-border-default:var(--bw-border);
  --wati-border-subtle:var(--bw-border);
  --wati-border-hover:var(--bw-border-strong);
  --wati-border-disabled:var(--bw-border);
  --wati-border-primary-default:var(--bw-accent);
  --wati-border-primary-subtle:var(--bw-accent-subtle);
  --wati-border-success-default:var(--bw-accent);

  --wati-icons-negative:var(--bw-surface);
  --wati-icons-dark:var(--bw-text);
  --wati-icons-light:var(--bw-text-muted);
  --wati-icons-subtle:var(--bw-text-muted);
  --wati-icons-disabled:var(--bw-text-faint);
  --wati-icons-primary-default:var(--bw-accent);
  --wati-icons-success-default:var(--bw-accent);

  --wati-divider-light:var(--bw-border);
  --wati-divider-dark:var(--bw-border-strong);
  --wati-color-background-green-light:var(--bw-bubble-in);
  --wati-color-astra-primary:var(--bw-accent);
}

/* ---------- 版面骨架 ---------- */
html[data-bw-theme],
html[data-bw-theme] body{background-color:var(--bw-bg)!important;color:var(--bw-text)!important}
html[data-bw-theme] .left-nav-top-bar,
html[data-bw-theme] .left-nav-logo-module{background-color:var(--bw-rail)!important;border-color:var(--bw-border)!important}
html[data-bw-theme] .left-nav-main-content-container-className{background-color:var(--bw-rail)!important}
/* 由 JS 標記的版面外殼（Wati 用雜湊類名，靠祖先關係標記） */
html[data-bw-theme] [data-bw-shell]{background-color:var(--bw-bg)!important}
html[data-bw-theme] .wati-team-inbox-container,
html[data-bw-theme] .wati-main-container-for-mmapi-pausing-popup{background-color:var(--bw-bg)!important}
html[data-bw-theme] .sidebar-left,
html[data-bw-theme] .sidebar-right,
html[data-bw-theme] .chat-content-area{background-color:var(--bw-surface)!important;border-color:var(--bw-border)!important;color:var(--bw-text)!important}
html[data-bw-theme] [data-testid="inbox-conversation-item"].active,
html[data-bw-theme] [data-testid="inbox-conversation-item"][class~="active"]{background-color:var(--bw-accent-subtle)!important;color:var(--bw-text)!important}
html[data-bw-theme] .active-chat-input{background-color:var(--bw-surface)!important;border-color:var(--bw-border)!important;color:var(--bw-text)!important}
html[data-bw-theme] [contenteditable]{color:var(--bw-text)!important}
html[data-bw-theme] ::placeholder{color:var(--bw-text-faint)!important}

/* ---------- MUI 元件 ---------- */
html[data-bw-theme] .MuiPaper-root,
html[data-bw-theme] .MuiMenu-paper,
html[data-bw-theme] .MuiPopover-paper,
html[data-bw-theme] .MuiDialog-paper{background-color:var(--bw-surface)!important;color:var(--bw-text)!important}
html[data-bw-theme] .MuiAccordion-root,
html[data-bw-theme] .MuiAccordionSummary-root{background-color:transparent!important}
html[data-bw-theme] .MuiDivider-root{background-color:var(--bw-border)!important;border-color:var(--bw-border)!important}
html[data-bw-theme] .MuiChip-outlined{border-color:var(--bw-border-strong)!important;color:var(--bw-text)!important}
html[data-bw-theme] hr,
html[data-bw-theme] .MuiTableCell-root{border-color:var(--bw-border)!important}
html[data-bw-theme] [role="tooltip"]{background-color:var(--bw-text)!important;color:var(--bw-surface)!important}

/* ---------- 聊天氣泡 ---------- */
html[data-bw-theme] .chat .chat-text > .info{background-color:var(--bw-bubble-out)!important;color:var(--bw-bubble-out-text)!important}
html[data-bw-theme] .chat.chat-right .chat-text > .info{background-color:var(--bw-bubble-in)!important;color:var(--bw-bubble-in-text)!important}
html[data-bw-theme] .chat .chat-text > .info span,
html[data-bw-theme] .chat .chat-text > .info pre,
html[data-bw-theme] .chat .chat-text > .info p,
html[data-bw-theme] .chat .chat-text > .info div,
html[data-bw-theme] .chat .chat-text > .info strong,
html[data-bw-theme] .chat .chat-text > .info li{color:inherit!important}
html[data-bw-theme] .chat .chat-text > .info a{color:var(--bw-accent)!important}

/* ---------- 表單 ---------- */
html[data-bw-dark] input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
html[data-bw-dark] textarea,
html[data-bw-dark] select{background-color:var(--bw-surface)!important;color:var(--bw-text)!important;border-color:var(--bw-border)!important}

/* ---------- 滾動條 / 選取 ---------- */
html[data-bw-theme] ::-webkit-scrollbar{width:10px;height:10px}
html[data-bw-theme] ::-webkit-scrollbar-thumb{background-color:var(--bw-border-strong);border-radius:8px}
html[data-bw-theme] ::-webkit-scrollbar-track{background-color:transparent}
html[data-bw-theme] ::selection{background-color:var(--bw-accent-subtle);color:var(--bw-text)}

/* ---------- 本擴充自己注入的 UI ---------- */
html[data-bw-theme] #bw-order-box input,
html[data-bw-theme] #bw-time-filter-bar select,
html[data-bw-theme] #bw-time-filter-bar input,
html[data-bw-theme] #bw-time-filter-bar button{background-color:var(--bw-surface)!important;color:var(--bw-text)!important;border-color:var(--bw-border)!important}
html[data-bw-theme] #bw-order-box button{background-color:var(--bw-accent)!important;color:var(--bw-accent-text)!important;border-color:var(--bw-accent)!important}
html[data-bw-theme] #bw-order-box{background-color:var(--bw-surface)!important;border-color:var(--bw-border)!important}
html[data-bw-theme] #bw-time-filter-bar{border-bottom-color:var(--bw-border)!important}
html[data-bw-theme] #bw-time-filter-bar span{color:var(--bw-text-muted)!important}
html[data-bw-theme] #bw-time-filter-bar button.on{background-color:var(--bw-accent)!important;color:var(--bw-accent-text)!important;border-color:var(--bw-accent)!important}
`;

  /* ------------------------------------------------------------------ */
  /* 套用 / 移除                                                         */
  /* ------------------------------------------------------------------ */

  function ensureStyle(id, text) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      (document.head || document.documentElement).appendChild(el);
    } else if (document.head && el.parentNode !== document.head) {
      // document_start 時 head 可能還不存在，等 head 出來就移進去，確保排在 Wati 樣式之後
      document.head.appendChild(el);
    }
    if (text !== undefined && el.textContent !== text) el.textContent = text;
    return el;
  }

  function applyTheme(state) {
    const html = document.documentElement;
    if (!state || !state.colors) return clearTheme();
    const { isDark, vars } = derive(state.colors);

    ensureStyle(CORE_STYLE_ID, CORE_CSS);

    const body = Object.entries(vars)
      .map(([k, v]) => `${k}:${v}`)
      .join(";");
    ensureStyle(
      VAR_STYLE_ID,
      `html[${ATTR}]{color-scheme:${isDark ? "dark" : "light"};${body}}`
    );

    html.setAttribute(ATTR, state.id || "custom");
    if (isDark) html.setAttribute(DARK_ATTR, "1");
    else html.removeAttribute(DARK_ATTR);

    themeIsDark = isDark;
    markShell();
    if (isDark) scheduleContrast();
    else clearContrastFixes();
  }

  function clearTheme() {
    const html = document.documentElement;
    html.removeAttribute(ATTR);
    html.removeAttribute(DARK_ATTR);
    const v = document.getElementById(VAR_STYLE_ID);
    if (v) v.remove();
    document.querySelectorAll("[data-bw-shell]").forEach((el) => el.removeAttribute("data-bw-shell"));
    themeIsDark = false;
    clearContrastFixes();
    // CORE_CSS 本身由 html[data-bw-theme] 守門，留著不會生效。
  }

  /* ------------------------------------------------------------------ */
  /* 版面外殼標記 + 可讀性補丁                                            */
  /*                                                                     */
  /* Wati 有些文字用硬編碼深色（#333 / #353735…），在深色主題下會變成      */
  /* 黑字黑底。這裡只改「實際算出來在深底上看不清」的文字顏色，其餘不動。  */
  /* ------------------------------------------------------------------ */

  const fixedColor = new Set();
  const fixedBg = new Set();
  let contrastTimer = 0;
  let lastContrastRun = 0;
  let themeIsDark = false;

  function markShell() {
    const anchors = [".sidebar-left", ".chat-content-area", ".sidebar-right"];
    for (const sel of anchors) {
      const anchor = document.querySelector(sel);
      if (!anchor) continue;
      // 從 panel 的父層往上標記（panel 本身要保留 surface 色）
      let p = anchor.parentElement;
      let n = 0;
      while (p && p !== document.body && n < 6) {
        p.setAttribute("data-bw-shell", "");
        p = p.parentElement;
        n++;
      }
    }
  }

  function clearContrastFixes() {
    fixedColor.forEach((el) => {
      try {
        el.style.removeProperty("color");
      } catch (e) {
        /* ignore */
      }
    });
    fixedColor.clear();
    fixedBg.forEach((el) => {
      try {
        el.style.removeProperty("background-color");
        el.removeAttribute("data-bw-bgfix");
      } catch (e) {
        /* ignore */
      }
    });
    fixedBg.clear();
  }

  function runContrastPass() {
    if (!themeIsDark || !document.body) return;
    const cache = new Map();
    const csOf = (el) => {
      let s = cache.get(el);
      if (!s) {
        s = getComputedStyle(el);
        cache.set(el, s);
      }
      return s;
    };
    const parseRGB = (v) => {
      const m = /rgba?\(([^)]+)\)/.exec(v || "");
      if (!m) return null;
      const p = m[1].split(",").map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    };
    const relLum = (c) => {
      const f = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    };
    const effBg = (el) => {
      let p = el;
      while (p && p !== document.documentElement) {
        const c = parseRGB(csOf(p).backgroundColor);
        if (c && c.a > 0.5) return c;
        p = p.parentElement;
      }
      return parseRGB(csOf(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };
    };

    const contrastRatio = (a, b) => {
      const la = relLum(a);
      const lb = relLum(b);
      const hi = Math.max(la, lb);
      const lo = Math.min(la, lb);
      return (hi + 0.05) / (lo + 0.05);
    };

    /* 第一階段：清掉深色主題下殘留的淺色底 ---------------------------- */
    const minArea = window.innerWidth * window.innerHeight * 0.2;
    let touched = false;
    for (const el of document.body.querySelectorAll("*")) {
      const cs = csOf(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const bgc = parseRGB(cs.backgroundColor);
      if (!bgc || bgc.a < 0.5 || relLum(bgc) <= 0.6) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const area = r.width * r.height;

      // 大面積淺色外殼（Wati 版面常是雜湊類名）→ 換成主題底色
      if (area > minArea) {
        try {
          el.style.setProperty("background-color", "var(--bw-bg)", "important");
          fixedBg.add(el);
          touched = true;
        } catch (e) {
          /* ignore */
        }
        continue;
      }

      // 小面積的中性灰白區塊：多半是 Wati 硬編碼白底容器，
      // 直接透明露出主題底，避免深色畫面出現灰白方塊
      const spread = Math.max(bgc.r, bgc.g, bgc.b) - Math.min(bgc.r, bgc.g, bgc.b);
      if (spread > 14 || area < 120) continue;
      if (el.closest(".chat-text, .interactive-message__body")) continue;
      try {
        el.style.setProperty("background-color", "transparent", "important");
        el.setAttribute("data-bw-bgfix", "");
        fixedBg.add(el);
        touched = true;
      } catch (e) {
        /* ignore */
      }
    }
    if (touched) cache.clear();

    /* 第二階段：修掉文字與底色對比不足 -------------------------------- */
    const pending = [];
    for (const el of document.body.querySelectorAll("*")) {
      const cs = csOf(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") continue;
      let hasText = false;
      for (const n of el.childNodes) {
        if (n.nodeType === 3 && n.textContent.trim()) {
          hasText = true;
          break;
        }
      }
      if (!hasText) continue;
      const fg = parseRGB(cs.color);
      if (!fg || fg.a < 0.4) continue;
      const bgc = effBg(el);
      if (contrastRatio(fg, bgc) >= 2.8) continue;
      pending.push({ el: el, bgc: bgc });
    }

    for (const item of pending) {
      const el = item.el;
      if (!el.isConnected) continue;
      const color = csOf(el).color;
      if (!color) continue;
      let origin = el;
      let guard = 0;
      while (origin.parentElement && origin !== document.body && guard++ < 12) {
        const pc = csOf(origin.parentElement);
        if (!pc || pc.color !== color) break;
        origin = origin.parentElement;
      }
      const target = relLum(item.bgc) > 0.45 ? "#14181c" : "var(--bw-text)";
      try {
        origin.style.setProperty("color", target, "important");
        fixedColor.add(origin);
      } catch (e) {
        /* ignore */
      }
    }
  }

  function scheduleContrast() {
    clearTimeout(contrastTimer);
    // 節流：兩次掃描至少間隔 2.4s，避免聊天室每秒更新時狂掃 DOM
    const delay = Math.max(350, 2400 - (Date.now() - lastContrastRun));
    contrastTimer = setTimeout(() => {
      lastContrastRun = Date.now();
      if (!themeIsDark || !document.body) return;
      try {
        markShell();
        runContrastPass();
      } catch (e) {
        try {
          document.documentElement.setAttribute(
            "data-bw-err",
            "contrast: " + String((e && e.message) || e).slice(0, 240)
          );
        } catch (e2) {
          /* ignore */
        }
      }
    }, delay);
  }

  /* ------------------------------------------------------------------ */
  /* 儲存                                                                */
  /* ------------------------------------------------------------------ */

  function readLocal() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch (e) {
      return null;
    }
  }

  function writeLocal(v) {
    try {
      if (v) localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
      else localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      /* ignore */
    }
  }

  function loadSaved() {
    return new Promise((resolve) => {
      const local = readLocal();
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        resolve(v || local || null);
      };
      try {
        if (window.chrome && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(STORAGE_KEY, (obj) => {
            finish(obj && obj[STORAGE_KEY]);
          });
          setTimeout(() => finish(null), 1200);
          return;
        }
      } catch (e) {
        /* ignore */
      }
      finish(null);
    });
  }

  function saveSaved(v) {
    writeLocal(v);
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        if (v) chrome.storage.local.set({ [STORAGE_KEY]: v });
        else chrome.storage.local.remove(STORAGE_KEY);
      }
    } catch (e) {
      /* ignore */
    }
  }

  /* ------------------------------------------------------------------ */
  /* 介面精簡（隱藏 Wati 的推銷／提示區塊）                              */
  /* ------------------------------------------------------------------ */

  const HIDE_KEY = "bw-hide-v1";
  const HIDE_MARK = "data-bw-hide";
  const HIDE_STYLE_ID = "bw-hide-css";

  const HIDE_ITEMS = [
    { key: "trial", label: "升級推銷卡", hint: "Experience All of Wati for Free" },
    { key: "ai", label: "Wati AI 提示列", hint: "Draft replies for waiting chats" },
    { key: "channels", label: "其他頻道捷徑", hint: "WhatsApp Calls、WebChat" },
    { key: "filters", label: "篩選清單", hint: "All chats / Assigned to me ⋯" },
    { key: "navcol", label: "左欄導覽列", hint: "Team Inbox／Channels／More 整列收起" },
    { key: "summary", label: "對話摘要分頁", hint: "Conversation Summary 分頁" },
    { key: "automations", label: "自動化分頁", hint: "Inbox Automations 分頁" },
    { key: "calls", label: "通話記錄分頁", hint: "Call records 分頁" },
    { key: "cx", label: "CX 評分", hint: "CX Score / Generate score" },
    { key: "tags", label: "標籤框", hint: "右側 TAGS 區塊" },
  ];

  function defaultHide() {
    const o = {};
    HIDE_ITEMS.forEach((i) => {
      o[i.key] = true;
    });
    return o;
  }

  let hideCfg = defaultHide();
  let hideTimer = 0;

  function readHide() {
    try {
      const v = JSON.parse(localStorage.getItem(HIDE_KEY) || "null");
      if (v && typeof v === "object") return Object.assign(defaultHide(), v);
    } catch (e) {
      /* ignore */
    }
    return null;
  }

  function writeHide(cfg) {
    try {
      localStorage.setItem(HIDE_KEY, JSON.stringify(cfg));
    } catch (e) {
      /* ignore */
    }
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [HIDE_KEY]: cfg });
      }
    } catch (e) {
      /* ignore */
    }
  }

  function ensureHideStyle() {
    const any = HIDE_ITEMS.some((i) => hideCfg[i.key]);
    let st = document.getElementById(HIDE_STYLE_ID);
    if (!any) {
      if (st) st.remove();
      return false;
    }
    if (!st) {
      st = document.createElement("style");
      st.id = HIDE_STYLE_ID;
      st.textContent = "[" + HIDE_MARK + "]{display:none!important}";
      (document.head || document.documentElement).appendChild(st);
    } else if (document.head && st.parentNode !== document.head) {
      document.head.appendChild(st);
    }
    return true;
  }

  function markOne(el, tag) {
    if (el && el.nodeType === 1) el.setAttribute(HIDE_MARK, tag);
  }

  /* 把一段「往上爬到剛好包住目標為止」的邏輯抽出來 */
  function climb(el, stop) {
    let box = el;
    for (;;) {
      const par = box.parentElement;
      if (!par || par === document.body || par === document.documentElement) return box;
      const r = par.getBoundingClientRect();
      if (stop(par, r)) return box;
      box = par;
    }
  }

  function runHidePass() {
    // 關掉的項目 → 清掉舊標記
    Array.prototype.forEach.call(document.querySelectorAll("[" + HIDE_MARK + "]"), (el) => {
      if (!hideCfg[el.getAttribute(HIDE_MARK)]) el.removeAttribute(HIDE_MARK);
    });
    if (!ensureHideStyle()) return;

    /* 已經被藏起來的祖先 → 這次不用再量（量到 0 尺寸會爬到太高的祖先） */
    const insideHidden = (el) => !!(el && el.closest && el.closest("[" + HIDE_MARK + "]"));

    /* ① 升級推銷卡 */
    if (hideCfg.trial) {
      const scope = document.querySelector("#rightSideTeamInbox") || document;
      const p = Array.prototype.find.call(scope.querySelectorAll("p"), (el) =>
        (el.textContent || "").trim().indexOf("Experience All of Wati") === 0
      );
      if (p && !insideHidden(p)) {
        markOne(
          climb(p, (par, r) => r.width > 380 || r.height > 300 || (par.textContent || "").indexOf("BSUID") >= 0),
          "trial"
        );
      }
    }

    /* ② 頂部 Wati AI 提示列（整個搜尋框區塊，不只左邊的 pill） */
    if (hideCfg.ai) {
      const form = document.querySelector('form[data-testid="askWati-trigger"]');
      const brand = document.querySelector('[data-testid="askWati-trigger-brand"]');
      const pills = document.querySelector('[data-testid="askWati-trigger-agent-pills"]');
      const topBar = document.querySelector(".left-nav-top-bar");
      const barW = topBar ? topBar.getBoundingClientRect().width : window.innerWidth;

      if (form && !insideHidden(form)) {
        markOne(
          climb(form, (par, r) => r.width > barW * 0.75 || r.height > 64),
          "ai"
        );
      }
      if (brand && !insideHidden(brand)) markOne(brand, "ai");
      if (pills && !insideHidden(pills)) markOne(pills, "ai");
    }

    /* ③ 其他頻道捷徑（保留 WhatsApp 本身） */
    if (hideCfg.channels) {
      Array.prototype.forEach.call(
        document.querySelectorAll('[data-testid^="teamInbox-leftSide-channelTab-"]'),
        (b) => {
          const id = b.getAttribute("data-testid") || "";
          if (/-Whatsapp$/i.test(id)) return;
          markOne(b, "channels");
        }
      );
    }

    /* ④ 左欄篩選清單（只包住篩選列，不動對話列表） */
    if (hideCfg.filters) {
      const list = document.querySelector('[data-testid="chat-status-list"]');
      if (list) {
        Array.prototype.forEach.call(list.children, (row) => {
          if (row.querySelector && row.querySelector('[data-testid^="filter-item-"]')) markOne(row, "filters");
        });
      }
    }

    /* ⑤ 左欄導覽列（Team Inbox／Channels／More 整個直欄收起） */
    if (hideCfg.navcol) {
      const title = Array.prototype.find.call(
        document.querySelectorAll("div, span, p, h1, h2, h3, h4, strong"),
        (el) => el.children.length === 0 && (el.textContent || "").trim() === "Team Inbox"
      );
      if (title && !insideHidden(title)) {
        markOne(
          climb(title, (par, r) => r.width > 260 || r.width === 0 || (par.textContent || "").indexOf("Search") >= 0),
          "navcol"
        );
      }
    }
    /* ⑥⑦⑧ 聊天區上方的分頁（Conversation Summary／Inbox Automations／Call records） */
    const hideChatTab = (key, label) => {
      if (!hideCfg[key]) return;
      const scope = document.querySelector(".chat-content-area") || document;
      const leaf = Array.prototype.find.call(scope.querySelectorAll("div, span"), (el) =>
        el.children.length === 0 && (el.textContent || "").trim() === label
      );
      if (!leaf || insideHidden(leaf)) return;
      markOne(climb(leaf, (par, r) => r.height > 70 || r.width > 260), key);
    };
    hideChatTab("summary", "Conversation Summary");
    hideChatTab("automations", "Inbox Automations");
    hideChatTab("calls", "Call records");

    /* ⑨ 右側 CX 評分 */
    if (hideCfg.cx) {
      const scope = document.querySelector("#rightSideTeamInbox") || document;
      const label = Array.prototype.find.call(scope.querySelectorAll("p, div, span"), (el) =>
        el.children.length === 0 && (el.textContent || "").trim() === "CX Score"
      );
      if (label && !insideHidden(label)) {
        markOne(
          climb(label, (par, r) => r.height > 90 || r.width > 340 || (par.textContent || "").indexOf("BSUID") >= 0),
          "cx"
        );
      }
    }

    /* ⑩ 右側 TAGS 框（整個折疊卡片） */
    if (hideCfg.tags) {
      const scope = document.querySelector("#rightSideTeamInbox") || document;
      const nm = Array.prototype.find.call(scope.querySelectorAll(".contact-fold__name"), (el) =>
        /^tags$/i.test((el.textContent || "").trim())
      );
      const paper = nm ? nm.closest(".MuiPaper-root, .MuiAccordion-root") : null;
      if (paper && !insideHidden(paper)) markOne(paper, "tags");
    }
  }

  function scheduleHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      hideTimer = 0;
      try {
        runHidePass();
      } catch (e) {
        /* ignore */
      }
    }, 300);
  }

  /* ------------------------------------------------------------------ */
  /* 外觀微調（縮放／圓角／間距／氣泡寬度／陰影／自訂 CSS）               */
  /* ------------------------------------------------------------------ */

  const ADV_KEY = "bw-adv-v1";
  const ADV_STYLE_ID = "bw-adv-css";
  const CUSTOM_CSS_ID = "bw-custom-css";

  /* 預設值刻意等於 Wati 原本的樣子，所以未調整時外觀完全不變 */
  const ADV_ITEMS = [
    { key: "fs", label: "介面縮放", hint: "字體與整體大小一起縮放（%）", min: 80, max: 120, step: 5, def: 100, unit: "%" },
    { key: "radius", label: "圓角", hint: "氣泡／輸入框／卡片", min: 0, max: 24, step: 1, def: 15, unit: "px" },
    { key: "gap", label: "訊息間距", hint: "每則訊息之間", min: 0, max: 32, step: 2, def: 16, unit: "px" },
    { key: "bubble", label: "氣泡寬度", hint: "單一氣泡最大寬度", min: 260, max: 760, step: 10, def: 400, unit: "px" },
  ];

  function defaultAdv() {
    return { fs: 100, radius: 15, gap: 16, bubble: 400, shadow: true, css: "" };
  }

  // 只接受自己認識的欄位，避免舊版把 change 記錄（newValue/oldValue）混進來後永久汙染
  function cleanAdv(v) {
    const o = defaultAdv();
    if (!v || typeof v !== "object") return o;
    ADV_ITEMS.forEach((it) => {
      const n = Number(v[it.key]);
      if (isFinite(n)) o[it.key] = Math.min(it.max, Math.max(it.min, n));
    });
    if (typeof v.shadow === "boolean") o.shadow = v.shadow;
    if (typeof v.css === "string") o.css = v.css;
    return o;
  }

  let adv = defaultAdv();

  function readAdv() {
    try {
      const v = JSON.parse(localStorage.getItem(ADV_KEY) || "null");
      if (v && typeof v === "object") return cleanAdv(v);
    } catch (e) {
      /* ignore */
    }
    return null;
  }

  function writeAdv(v) {
    adv = cleanAdv(v);
    try {
      localStorage.setItem(ADV_KEY, JSON.stringify(adv));
    } catch (e) {
      /* ignore */
    }
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [ADV_KEY]: adv });
      }
    } catch (e) {
      /* ignore */
    }
  }

  function advCss(a) {
    const sel = "html[" + ATTR + "]";
    const out = [];
    const z = clamp(Number(a.fs) / 100 || 1, 0.5, 1.6);
    if (Math.abs(z - 1) > 0.001) {
      // body 縮放會留下底部空白，所以把外殼高度一起補回去
      out.push(sel + " body{zoom:" + z + ";height:calc(100vh / " + z + ") !important;min-height:calc(100vh / " + z + ") !important}");
      out.push(sel + " body > div, " + sel + " body > div > div{height:100% !important}");
      out.push(
        sel +
          " .chat-application, " + sel + " .app-chat, " + sel + " .app-wrapper, " + sel +
          " .content-area, " + sel + " .card-default, " + sel + " .card-content{height:100% !important;min-height:0 !important}"
      );
    }
    const r = clamp(Number(a.radius), 0, 24);
    out.push(sel + " .chat .chat-text > .info{border-radius:" + r + "px 0 " + r + "px " + r + "px !important}");
    out.push(sel + " .chat.chat-right .chat-text > .info{border-radius:0 " + r + "px " + r + "px " + r + "px !important}");
    out.push(sel + " .chat-text > .info{max-width:" + clamp(Number(a.bubble), 200, 900) + "px !important}");
    out.push(sel + " .chat-text{margin-bottom:" + clamp(Number(a.gap), 0, 40) + "px !important}");
    out.push(
      sel + " .active-chat-input, " + sel + " .MuiPaper-root, " + sel + " .MuiDialog-paper, " +
        sel + " .MuiMenu-paper, " + sel + " .MuiPopover-paper{border-radius:" + r + "px !important}"
    );
    if (!a.shadow) out.push(sel + " *{box-shadow:none !important}");
    return out.join("\n");
  }

  function applyAdv() {
    const css = advCss(adv);
    let st = document.getElementById(ADV_STYLE_ID);
    if (!css) {
      if (st) st.remove();
    } else {
      if (!st) {
        st = document.createElement("style");
        st.id = ADV_STYLE_ID;
        (document.head || document.documentElement).appendChild(st);
      } else if (document.head && st.parentNode !== document.head) {
        document.head.appendChild(st);
      }
      if (st.textContent !== css) st.textContent = css;
    }

    const raw = String(adv.css || "");
    let cs = document.getElementById(CUSTOM_CSS_ID);
    if (!raw.trim()) {
      if (cs) cs.remove();
    } else {
      if (!cs) {
        cs = document.createElement("style");
        cs.id = CUSTOM_CSS_ID;
        (document.head || document.documentElement).appendChild(cs);
      } else if (document.head && cs.parentNode !== document.head) {
        document.head.appendChild(cs);
      }
      if (cs.textContent !== raw) cs.textContent = raw;
    }
  }

  /* ------------------------------------------------------------------ */
  /* 遠端設定（把主題／隱藏／微調放在 Gist / 任何 URL，擴充定期抓取）    */
  /* ------------------------------------------------------------------ */

  const REMOTE_KEY = "bw-remote-v1";
  let remoteUrl = "";
  let remoteTimer = 0;
  let lastRemoteAt = 0;

  function readRemote() {
    try {
      return localStorage.getItem(REMOTE_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function writeRemote(u) {
    remoteUrl = String(u || "").trim();
    try {
      localStorage.setItem(REMOTE_KEY, remoteUrl);
    } catch (e) {
      /* ignore */
    }
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [REMOTE_KEY]: remoteUrl });
      }
    } catch (e) {
      /* ignore */
    }
  }

  /* 遠端 JSON 格式（全部可選）：
     {
       "theme": {"id":"navy","name":"深海","colors":{"bg":"#0f1218","surface":"#171b23","text":"#e6eaf2","accent":"#4f8cff","in":"#1d3a2e"}},
       "hide":  {"trial":true,"ai":true,"channels":true,"filters":true,"navcol":false},
       "adv":   {"fs":100,"radius":15,"gap":16,"bubble":400,"shadow":true,"css":".chat-text{letter-spacing:0}"}
     } */
  function applyRemotePayload(p) {
    if (!p || typeof p !== "object") return false;
    let changed = false;

    const theme = p.theme || (p.colors ? { colors: p.colors } : null);
    if (theme && theme.colors && theme.colors.bg) {
      const s = {
        id: theme.id || "remote",
        name: theme.name || "遠端主題",
        colors: Object.assign({}, theme.colors),
      };
      saved = s;
      draft = clone(s);
      writeLocal(s);
      applyTheme(s);
      changed = true;
    }

    if (p.hide && typeof p.hide === "object") {
      hideCfg = Object.assign(defaultHide(), p.hide);
      writeHide(hideCfg);
      runHidePass();
      changed = true;
    }

    if (p.adv && typeof p.adv === "object") {
      writeAdv(Object.assign({}, adv, p.adv));
      applyAdv();
      changed = true;
    }
    return changed;
  }

  function syncRemote() {
    if (!remoteUrl) return Promise.resolve(false);
    return fetch(remoteUrl, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
      .then((p) => {
        applyRemotePayload(p);
        lastRemoteAt = Date.now();
        document.documentElement.setAttribute(
          "data-bw-remote",
          new Date(lastRemoteAt).toLocaleTimeString()
        );
        document.documentElement.removeAttribute("data-bw-remote-err");
        return true;
      })
      .catch((e) => {
        document.documentElement.setAttribute(
          "data-bw-remote-err",
          String((e && e.message) || e).slice(0, 120)
        );
        return false;
      });
  }

  function scheduleRemote() {
    if (remoteTimer) clearInterval(remoteTimer);
    remoteTimer = 0;
    if (!remoteUrl) return;
    // 每 2 分鐘抓一次；設定改了不用重新載入擴充
    remoteTimer = setInterval(() => {
      syncRemote();
    }, 120000);
  }

  /* ------------------------------------------------------------------ */
  /* 面板                                                                */
  /* ------------------------------------------------------------------ */

  let saved = null; // 已儲存的主題
  let draft = null; // 面板中正在編輯的主題

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const presetById = (id) => PRESETS.find((p) => p.id === id) || null;

  function defaultState() {
    return { id: "wati", name: "預設淺色", colors: clone(presetById("wati").colors) };
  }

  const PANEL_CSS = `
:host{all:initial;position:fixed;right:14px;bottom:14px;z-index:2147483000;font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans TC",sans-serif}
*{box-sizing:border-box}
.fab{
  width:36px;height:36px;border-radius:50%;border:1px solid var(--bw-border,#d8dbe2);
  background:var(--bw-surface,#fff);color:var(--bw-text,#333);
  display:flex;align-items:center;justify-content:center;cursor:pointer;
  box-shadow:0 2px 10px rgba(16,20,28,.18);opacity:.55;transition:opacity .15s,transform .15s;
  padding:0;line-height:0
}
.fab:hover{opacity:1;transform:scale(1.06)}
.fab svg{width:19px;height:19px}
.panel{
  position:absolute;right:0;bottom:46px;width:296px;
  background:var(--bw-surface,#fff);color:var(--bw-text,#23272c);
  border:1px solid var(--bw-border,#e2e5ea);border-radius:12px;
  box-shadow:0 14px 40px rgba(10,14,22,.28);overflow:hidden;font-size:12.5px
}
.panel[hidden]{display:none}
.hd{display:flex;align-items:center;justify-content:space-between;padding:11px 13px;border-bottom:1px solid var(--bw-border,#e8eaee);font-weight:600;font-size:13px}
.hd .x{background:none;border:0;color:var(--bw-text-muted,#7b818a);font-size:17px;line-height:1;cursor:pointer;padding:2px 4px;border-radius:6px}
.hd .x:hover{background:var(--bw-surface-2,#f3f4f7);color:var(--bw-text,#23272c)}
.bd{padding:11px 13px 4px;max-height:min(58vh,420px);overflow:auto}
.tabs{display:flex;gap:3px;padding:8px 11px 0;border-bottom:1px solid var(--bw-border,#e8eaee)}
.tabs button{
  flex:1;height:26px;border:0;border-bottom:2px solid transparent;background:none;
  color:var(--bw-text-muted,#8a9099);font:inherit;font-size:11.5px;cursor:pointer;
  border-radius:6px 6px 0 0;padding:0
}
.tabs button:hover{background:var(--bw-surface-2,#f3f4f7)}
.tabs button.on{color:var(--bw-text,#23272c);border-bottom-color:var(--bw-accent,#1f934c);font-weight:600}
.pane{display:none}
.pane.on{display:block}
.lbl{font-size:11px;letter-spacing:.03em;text-transform:uppercase;color:var(--bw-text-muted,#8a9099);margin:2px 0 7px}
.presets{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:13px}
.preset{
  display:flex;flex-direction:column;align-items:center;gap:4px;padding:6px 2px 5px;
  border:1px solid var(--bw-border,#e4e7ec);border-radius:8px;background:var(--bw-surface,#fff);
  color:var(--bw-text-muted,#71787f);font-size:10.5px;cursor:pointer;line-height:1.1
}
.preset:hover{border-color:var(--bw-border-strong,#b8bec8)}
.preset.on{border-color:var(--bw-accent,#1f934c);box-shadow:0 0 0 1px var(--bw-accent,#1f934c) inset;color:var(--bw-text,#23272c)}
.preset .sw{display:flex;width:30px;height:16px;border-radius:5px;overflow:hidden;border:1px solid rgba(0,0,0,.12)}
.preset .sw i{flex:1}
.field{display:flex;align-items:center;gap:9px;margin-bottom:8px}
.field .nm{width:64px;flex:0 0 64px;color:var(--bw-text,#23272c)}
.field .nm small{display:block;color:var(--bw-text-faint,#9aa1a9);font-size:10px}
.field input[type=color]{
  width:30px;height:26px;padding:0;border:1px solid var(--bw-border,#dbe0e6);border-radius:6px;
  background:none;cursor:pointer;flex:0 0 30px
}
.field input[type=color]::-webkit-color-swatch-wrapper{padding:2px}
.field input[type=color]::-webkit-color-swatch{border:0;border-radius:4px}
.field input.hex{
  flex:1;min-width:0;height:26px;padding:0 7px;border:1px solid var(--bw-border,#dbe0e6);border-radius:6px;
  background:var(--bw-surface,#fff);color:var(--bw-text,#23272c);font:inherit;font-size:11.5px;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace
}
.hint{margin:4px 0 10px;color:var(--bw-text-faint,#9aa1a9);font-size:10.5px;line-height:1.5}
.ft{display:flex;gap:7px;padding:10px 13px 12px;border-top:1px solid var(--bw-border,#e8eaee)}
.ft button{flex:1;height:31px;border-radius:7px;font:inherit;font-size:12px;cursor:pointer;border:1px solid var(--bw-border,#d9dde3);background:var(--bw-surface,#fff);color:var(--bw-text,#23272c)}
.ft button:hover{background:var(--bw-surface-2,#f3f4f7)}
.ft button.primary{background:var(--bw-accent,#1f934c);border-color:var(--bw-accent,#1f934c);color:var(--bw-accent-text,#fff);font-weight:600}
.ft button.primary:hover{background:var(--bw-accent-hover,#187c40);border-color:var(--bw-accent-hover,#187c40)}
.hides{display:flex;flex-direction:column;gap:1px;margin-bottom:11px}
.hide{display:flex;align-items:flex-start;gap:8px;padding:5px 6px;border-radius:7px;cursor:pointer}
.hide:hover{background:var(--bw-surface-2,#f3f4f7)}
.hide input{margin:2px 0 0;width:14px;height:14px;flex:0 0 14px;accent-color:var(--bw-accent,#1f934c);cursor:pointer}
.hide .tx{display:flex;flex-direction:column;gap:1px;line-height:1.25;color:var(--bw-text,#23272c)}
.hide .tx small{color:var(--bw-text-faint,#9aa1a9);font-size:10px}
.advs{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}
.field.adv .nm{width:58px;flex:0 0 58px}
.field.adv input[type=range]{
  flex:1;min-width:0;height:20px;margin:0;accent-color:var(--bw-accent,#1f934c);
  background:none;cursor:pointer
}
.field.adv .val{
  flex:0 0 42px;text-align:right;font-size:11px;color:var(--bw-text-faint,#9aa1a9);
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace
}
textarea.css{
  width:100%;height:62px;resize:vertical;padding:6px 7px;margin-bottom:9px;box-sizing:border-box;
  border:1px solid var(--bw-border,#dbe0e6);border-radius:7px;background:var(--bw-surface,#fff);
  color:var(--bw-text,#23272c);font:inherit;font-size:11px;line-height:1.45;
  font-family:ui-monospace,SFMono-Regular,Menlo,monospace
}
.remote{display:flex;gap:6px;margin-bottom:7px}
.remote input.url{
  flex:1;min-width:0;height:27px;padding:0 7px;border:1px solid var(--bw-border,#dbe0e6);
  border-radius:6px;background:var(--bw-surface,#fff);color:var(--bw-text,#23272c);
  font:inherit;font-size:11px
}
.remote button{
  flex:0 0 54px;height:27px;border-radius:6px;font:inherit;font-size:11.5px;cursor:pointer;
  border:1px solid var(--bw-border,#d9dde3);background:var(--bw-surface-2,#f3f4f7);color:var(--bw-text,#23272c)
}
.remote button:hover{background:var(--bw-surface-3,#e9ebef)}
.rstat{margin:0 0 9px;font-size:10px;color:var(--bw-text-faint,#9aa1a9);line-height:1.45}
`;

  const PALETTE_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9"/><circle cx="9" cy="9.5" r="1.2" fill="currentColor" stroke="none"/>' +
    '<circle cx="15" cy="9.5" r="1.2" fill="currentColor" stroke="none"/>' +
    '<circle cx="9.5" cy="15" r="1.2" fill="currentColor" stroke="none"/>' +
    '<circle cx="15" cy="15" r="1.2" fill="currentColor" stroke="none"/></svg>';

  function mountPanel() {
    if (document.getElementById(HOST_ID)) return;
    const host = document.createElement("div");
    host.id = HOST_ID;
    const root = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = PANEL_CSS;
    root.appendChild(style);

    const wrap = document.createElement("div");
    wrap.innerHTML =
      '<button class="fab" type="button" title="Betterwati 自訂主題" aria-label="開啟主題設定">' +
      PALETTE_SVG +
      "</button>" +
      '<div class="panel" hidden>' +
      '<div class="hd"><span>Betterwati 設定</span><button class="x" type="button" aria-label="關閉">×</button></div>' +
      '<div class="tabs">' +
      '<button type="button" data-p="color" class="on">顏色</button>' +
      '<button type="button" data-p="hide">精簡</button>' +
      '<button type="button" data-p="adv">微調</button>' +
      '<button type="button" data-p="remote">遠端</button>' +
      "</div>" +
      '<div class="bd">' +
      '<div class="pane on" data-pane="color">' +
      '<div class="lbl">預設主題</div><div class="presets"></div>' +
      '<div class="lbl">顏色</div><div class="fields"></div>' +
      '<p class="hint">顏色會即時預覽；按「儲存」後此瀏覽器一直沿用。<br/>我方氣泡與邊框、次要文字會由上述顏色自動推導。</p>' +
      "</div>" +
      '<div class="pane" data-pane="hide">' +
      '<div class="lbl">介面精簡</div><div class="hides"></div>' +
      '<p class="hint">勾選即時生效、自動記住，不需按儲存。<br/>「左欄導覽列」會把 Team Inbox／Channels／More 整欄收起，對話列表自動往左補位。</p>' +
      "</div>" +
      '<div class="pane" data-pane="adv">' +
      '<div class="lbl">外觀微調</div><div class="advs"></div>' +
      '<label class="hide"><input type="checkbox" class="shadow">' +
      '<span class="tx">保留陰影<small>取消勾選可讓介面更平面</small></span></label>' +
      '<div class="lbl">自訂 CSS</div>' +
      '<textarea class="css" spellcheck="false" placeholder=".chat-text{letter-spacing:.2px}"></textarea>' +
      '<p class="hint">滑桿即時生效、自動記住；預設值等於 Wati 原本的樣子。</p>' +
      "</div>" +
      '<div class="pane" data-pane="remote">' +
      '<div class="lbl">遠端設定</div>' +
      '<div class="remote"><input class="url" type="url" spellcheck="false" placeholder="https://…/betterwati.json">' +
      '<button class="sync" type="button">同步</button></div>' +
      '<p class="rstat"></p>' +
      '<p class="hint">貼一個公開 JSON 網址（Gist raw / GitHub raw），每 2 分鐘自動抓一次。<br/><b>這裡只同步「設定」（顏色／隱藏／微調），不會更新插件程式碼。</b><br/>要用新版的插件功能，仍然要在 chrome://extensions 按「重新載入」——<br/>想連程式碼都自動更新，請看 README 的「更新插件程式碼」一章。<br/>格式：{"theme":{"colors":{…}},"hide":{…},"adv":{…}}</p>' +
      "</div>" +
      "</div>" +
      '<div class="ft"><button class="reset" type="button">還原預設</button><button class="save primary" type="button">儲存</button></div>' +
      "</div>";
    root.appendChild(wrap);

    const fab = wrap.querySelector(".fab");
    const panel = wrap.querySelector(".panel");
    const presetsEl = wrap.querySelector(".presets");
    const fieldsEl = wrap.querySelector(".fields");

    // 分頁切換（顏色／精簡／微調／遠端）
    const tabsEl = wrap.querySelector(".tabs");
    const panes = Array.prototype.slice.call(wrap.querySelectorAll(".pane"));
    function showPane(name) {
      Array.prototype.forEach.call(tabsEl.querySelectorAll("button"), (b) => {
        b.classList.toggle("on", b.dataset.p === name);
      });
      panes.forEach((p) => p.classList.toggle("on", p.dataset.pane === name));
    }
    tabsEl.addEventListener("click", (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest("button[data-p]") : null;
      if (b) showPane(b.dataset.p);
    });

    // 預設主題按鈕
    PRESETS.forEach((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "preset";
      b.dataset.preset = p.id;
      b.innerHTML =
        '<span class="sw"><i style="background:' + p.colors.bg + '"></i>' +
        '<i style="background:' + p.colors.surface + '"></i>' +
        '<i style="background:' + p.colors.accent + '"></i></span>' +
        "<span>" + p.name + "</span>";
      b.addEventListener("click", () => {
        draft = { id: p.id, name: p.name, colors: clone(p.colors) };
        applyTheme(draft);
        renderPanel();
      });
      presetsEl.appendChild(b);
    });

    // 顏色欄位
    const inputs = {};
    FIELDS.forEach((f) => {
      const row = document.createElement("div");
      row.className = "field";
      row.innerHTML =
        '<span class="nm">' + f.label + "<small>" + f.hint + "</small></span>" +
        '<input type="color" data-k="' + f.key + '">' +
        '<input class="hex" type="text" spellcheck="false" data-k="' + f.key + '">';
      fieldsEl.appendChild(row);
      const colorInput = row.querySelector('input[type=color]');
      const hexInput = row.querySelector("input.hex");
      inputs[f.key] = { colorInput, hexInput };

      colorInput.addEventListener("input", () => {
        setColor(f.key, colorInput.value);
      });
      hexInput.addEventListener("change", () => {
        const v = normalizeHex(hexInput.value);
        if (v) setColor(f.key, v);
        else renderPanel();
      });
    });

    // 介面精簡開關
    const hideInputs = {};
    HIDE_ITEMS.forEach((it) => {
      const row = document.createElement("label");
      row.className = "hide";
      row.innerHTML =
        '<input type="checkbox" data-k="' + it.key + '">' +
        '<span class="tx">' + it.label + "<small>" + it.hint + "</small></span>";
      wrap.querySelector(".hides").appendChild(row);
      const cb = row.querySelector("input");
      hideInputs[it.key] = cb;
      cb.addEventListener("change", () => {
        hideCfg[it.key] = cb.checked;
        writeHide(hideCfg);
        runHidePass();
      });
    });

    // 外觀微調：滑桿即時生效並自動記住
    const advInputs = {};
    ADV_ITEMS.forEach((it) => {
      const row = document.createElement("div");
      row.className = "field adv";
      row.innerHTML =
        '<span class="nm">' + it.label + "<small>" + it.hint + "</small></span>" +
        '<input type="range" min="' + it.min + '" max="' + it.max + '" step="' + it.step + '" data-k="' + it.key + '">' +
        '<span class="val" data-k="' + it.key + '"></span>';
      wrap.querySelector(".advs").appendChild(row);
      const range = row.querySelector("input[type=range]");
      const val = row.querySelector(".val");
      advInputs[it.key] = { range, val };
      range.addEventListener("input", () => {
        adv[it.key] = Number(range.value);
        applyAdv();
        writeAdv(adv);
        renderAdv();
      });
    });

    const shadowCb = wrap.querySelector("input.shadow");
    shadowCb.addEventListener("change", () => {
      adv.shadow = shadowCb.checked;
      applyAdv();
      writeAdv(adv);
      renderAdv();
    });

    const cssBox = wrap.querySelector("textarea.css");
    let cssTimer = 0;
    cssBox.addEventListener("input", () => {
      if (cssTimer) clearTimeout(cssTimer);
      cssTimer = setTimeout(() => {
        cssTimer = 0;
        adv.css = cssBox.value;
        applyAdv();
        writeAdv(adv);
      }, 250);
    });

    // 遠端設定
    const urlInput = wrap.querySelector(".remote input.url");
    const stat = wrap.querySelector(".rstat");
    function renderRemoteStat() {
      if (!remoteUrl) {
        stat.textContent = "未設定：填入一個 JSON 網址（GitHub Gist / raw），就能線上即時改主題。";
        return;
      }
      const err = document.documentElement.getAttribute("data-bw-remote-err");
      stat.textContent = err
        ? "上次同步失敗：" + err
        : lastRemoteAt
        ? "上次同步：" + new Date(lastRemoteAt).toLocaleTimeString() + "（每 2 分鐘自動同步）"
        : "每 2 分鐘自動同步一次。";
    }
    wrap.querySelector(".sync").addEventListener("click", () => {
      writeRemote(urlInput.value);
      scheduleRemote();
      stat.textContent = remoteUrl ? "同步中…" : "網址是空的";
      if (!remoteUrl) return;
      syncRemote().then((ok) => {
        renderRemoteStat();
        if (ok) {
          renderPanel();
          panel.hidden = false;
        }
      });    });

    function renderAdv() {
      ADV_ITEMS.forEach((it) => {
        const { range, val } = advInputs[it.key];
        const v = Number(adv[it.key]);
        if (document.activeElement !== range) range.value = String(v);
        val.textContent = v + it.unit;
      });
      shadowCb.checked = !!adv.shadow;
      if (document.activeElement !== cssBox) cssBox.value = adv.css || "";
      if (document.activeElement !== urlInput) urlInput.value = remoteUrl || "";
      renderRemoteStat();
    }

    function setColor(key, value) {
      if (!draft) draft = defaultState();
      draft.colors[key] = value;
      // 手動改色 → 我方氣泡回到自動推導
      delete draft.colors.out;
      draft.id = "custom";
      draft.name = "自訂";
      applyTheme(draft);
      renderPanel();
    }

    function renderPanel() {
      const colors = (draft || saved || defaultState()).colors;
      const activeId = draft && draft.id;
      presetsEl.querySelectorAll(".preset").forEach((b) => {
        b.classList.toggle("on", b.dataset.preset === activeId);
      });
      FIELDS.forEach((f) => {
        const v = colors[f.key] || "#000000";
        const { colorInput, hexInput } = inputs[f.key];
        if (colorInput.value !== v) colorInput.value = v;
        if (document.activeElement !== hexInput) hexInput.value = v;
      });
      HIDE_ITEMS.forEach((it) => {
        if (hideInputs[it.key]) hideInputs[it.key].checked = !!hideCfg[it.key];
      });
      renderAdv();
    }

    function openPanel() {
      draft = saved ? clone(saved) : defaultState();
      renderPanel();
      panel.hidden = false;
    }
    function closePanel() {
      panel.hidden = true;
      // 未儲存的變更 → 回到已儲存狀態
      if (saved) applyTheme(saved);
      else clearTheme();
      draft = saved ? clone(saved) : null;
    }

    fab.addEventListener("click", () => {
      if (panel.hidden) openPanel();
      else closePanel();
    });
    wrap.querySelector(".x").addEventListener("click", closePanel);

    wrap.querySelector(".save").addEventListener("click", () => {
      if (!draft) draft = defaultState();
      saved = clone(draft);
      saveSaved(saved);
      applyTheme(saved);
      renderPanel();
      panel.hidden = true;
    });

    wrap.querySelector(".reset").addEventListener("click", () => {
      saved = null;
      saveSaved(null);
      clearTheme(); // 回到 Wati 原本外觀（不做任何覆蓋）
      draft = defaultState();
      renderPanel();
    });

    document.documentElement.appendChild(host);
  }

  function normalizeHex(v) {
    let h = String(v || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split("").map((c) => c + c).join("");
    return /^[0-9a-fA-F]{6}$/.test(h) ? "#" + h.toLowerCase() : null;
  }

  /* ------------------------------------------------------------------ */
  /* 啟動                                                                */
  /* ------------------------------------------------------------------ */

  /* document_start 就跑：只注入樣式與 html 屬性，不碰需要 DOM 結構的工作 */
  function earlyApply() {
    // 標記來源：ext = 原生擴充、tm = Tampermonkey loader（loader 會先寫好 tm）
    try {
      if (!document.documentElement.hasAttribute("data-bw-src")) {
        document.documentElement.setAttribute("data-bw-src", "ext");
      }
    } catch (e) {
      /* ignore */
    }

    const local = readLocal();
    if (local && local.colors) applyTheme(local);

    const h = readHide();
    if (h) hideCfg = h;
    ensureHideStyle();

    const a = readAdv();
    if (a) adv = a;
    applyAdv();

    remoteUrl = readRemote();

    // 方便量測：記錄「主題已套用」的時間點（相對 navigationStart），可與 first-paint 比較
    try {
      document.documentElement.setAttribute("data-bw-at", String(Math.round(performance.now())));
    } catch (e) {
      /* ignore */
    }
  }

  function boot() {
    // 先同步套用一次（localStorage），避免等 chrome.storage 造成閃爍
    const local = readLocal();
    if (local && local.colors) applyTheme(local);

    mountPanel();

    // 介面精簡：先讀 localStorage（同步，避免閃一下），再跟 chrome.storage
    const localHide = readHide();
    if (localHide) hideCfg = localHide;
    runHidePass();
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(HIDE_KEY, (obj) => {
          const v = obj && obj[HIDE_KEY];
          if (!v) return;
          hideCfg = Object.assign(defaultHide(), v);
          runHidePass();
        });
      }
    } catch (e) {
      /* ignore */
    }

    // 外觀微調 + 遠端設定（localStorage 已先套用過，這裡補 chrome.storage 為準的值）
    try {
      if (window.chrome && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([ADV_KEY, REMOTE_KEY], (obj) => {
          if (obj && obj[ADV_KEY]) {
            adv = cleanAdv(obj[ADV_KEY]);
            applyAdv();
          }
          if (obj && obj[REMOTE_KEY]) remoteUrl = String(obj[REMOTE_KEY] || "");
          if (remoteUrl) {
            syncRemote().then(() => {});
            scheduleRemote();
          }
        });
      }
    } catch (e) {
      /* ignore */
    }

    // 其他分頁存了主題 → 這邊即時跟隨
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes) return;
        if (changes[HIDE_KEY] && changes[HIDE_KEY].newValue) {
          hideCfg = Object.assign(defaultHide(), changes[HIDE_KEY].newValue);
          runHidePass();
        }
        if (changes[ADV_KEY] && changes[ADV_KEY].newValue) {
          adv = cleanAdv(changes[ADV_KEY].newValue);
          applyAdv();
        }
        if (changes[REMOTE_KEY]) {
          remoteUrl = String(changes[REMOTE_KEY].newValue || "");
          scheduleRemote();
        }
        if (!changes[STORAGE_KEY]) return;
        const v = changes[STORAGE_KEY].newValue;
        saved = v && v.colors ? v : null;
        draft = saved ? clone(saved) : null;
        if (saved) applyTheme(saved);
        else clearTheme();
      });
    } catch (e) {
      /* ignore */
    }

    loadSaved().then((state) => {
      saved = state && state.colors ? state : null;
      draft = saved ? clone(saved) : null;
      if (saved) applyTheme(saved);
      else if (!local) clearTheme();
    });

    // Wati 的 React 有時會重設 html 屬性 / 清掉我們注入的 style，守住它們
    const mo = new MutationObserver(() => {
      const html = document.documentElement;
      const want = saved || readLocal();
      if (want && want.colors && (!html.hasAttribute(ATTR) || !document.getElementById(CORE_STYLE_ID))) {
        applyTheme(want);
      }
      if (!document.getElementById(HOST_ID)) mountPanel();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [ATTR],
      childList: true,
    });

    // 新訊息 / 重繪後重新補可讀性 + 重新標記要隱藏的區塊
    const mo2 = new MutationObserver(() => {
      if (themeIsDark) scheduleContrast();
      scheduleHide();
    });
    mo2.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  function safeBoot() {
    try {
      boot();
    } catch (e) {
      try {
        document.documentElement.setAttribute(
          "data-bw-err",
          "boot: " + String((e && e.stack) || e).slice(0, 400)
        );
      } catch (e2) {
        /* ignore */
      }
    }
  }

  function start() {
    try {
      earlyApply();
    } catch (e) {
      try {
        document.documentElement.setAttribute(
          "data-bw-err",
          "early: " + String((e && e.stack) || e).slice(0, 400)
        );
      } catch (e2) {
        /* ignore */
      }
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", safeBoot, { once: true });
    } else {
      safeBoot();
    }
  }

  start();
})();

/* ================== content.js（DOMContentLoaded 後執行） ================== */
(function () {
  var start = function () {// content.js
(function () {
  const ORDER_BASE = "https://shop.pegasus.hk/portal/orders/";

  // 僅匹配「獨立存在」的 2 開頭 9 位數訂單號
  // 前後都不能再接其他數字，避免從電話號碼 / 較長數字中誤抓
  const orderRegexGlobalNormal = /(?<!\d)(2\d{8})(?!\d)/g;
  const orderRegexSingleNormal = /(?<!\d)(2\d{8})(?!\d)/;

  // 廣播 / 系統訊息：#2 開頭 9 位數
  const orderRegexBroadcast = /#(2\d{8})(?!\d)/g;

  function isSfWaybill(text, index) {
    const prefix = text.slice(Math.max(0, index - 2), index).toUpperCase();
    return prefix === "SF";
  }

  function isInsidePhoneNumberArea(node) {
    if (!node || !node.parentNode) return false;
    return !!node.parentNode.closest(
      '[data-testid="teamInbox-rightSide-conversationList-phoneNumber"]',
    );
  }

  function shouldSkipTextNode(textNode) {
    if (!textNode || !textNode.parentNode) return true;

    const parent = textNode.parentNode;

    // 已在連結內的不處理
    if (parent.closest("a")) return true;

    // 直接排除電話號碼區塊
    if (
      parent.closest(
        '[data-testid="teamInbox-rightSide-conversationList-phoneNumber"]',
      )
    ) {
      return true;
    }

    // 不處理 script / style
    const tagName = parent.nodeName ? parent.nodeName.toLowerCase() : "";
    if (tagName === "script" || tagName === "style") return true;

    return false;
  }

  function buildOrderAnchor(orderNo, displayText = orderNo) {
    const a = document.createElement("a");
    a.href = ORDER_BASE + orderNo;
    a.textContent = displayText;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.style.color = "#1a73e8";
    a.style.textDecoration = "underline";
    a.style.cursor = "pointer";
    return a;
  }

  function convertTextNodeNormal(textNode) {
    try {
      if (!textNode || !textNode.parentNode) return;
      if (shouldSkipTextNode(textNode)) return;

      const text = textNode.textContent || "";
      if (!orderRegexSingleNormal.test(text)) return;

      const frag = document.createDocumentFragment();
      let lastIndex = 0;
      let hasOrder = false;

      orderRegexGlobalNormal.lastIndex = 0;
      let match;

      while ((match = orderRegexGlobalNormal.exec(text)) !== null) {
        if (isSfWaybill(text, match.index)) continue;

        if (match.index > lastIndex) {
          frag.appendChild(
            document.createTextNode(text.slice(lastIndex, match.index)),
          );
        }

        const orderNo = match[1];
        frag.appendChild(buildOrderAnchor(orderNo));

        lastIndex = match.index + match[0].length;
        hasOrder = true;
      }

      if (!hasOrder) return;

      if (lastIndex < text.length) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex)));
      }

      textNode.parentNode.replaceChild(frag, textNode);
    } catch (e) {
      console.error("convertTextNodeNormal error:", e);
    }
  }

  function processTextContainer(root) {
    try {
      if (!root || root.dataset.orderLinked === "1") return;

      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          if (shouldSkipTextNode(node)) {
            return NodeFilter.FILTER_REJECT;
          }

          return orderRegexSingleNormal.test(node.nodeValue || "")
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT;
        },
      });

      const nodes = [];
      while (walker.nextNode()) {
        nodes.push(walker.currentNode);
      }

      if (!nodes.length) {
        root.dataset.orderLinked = "1";
        return;
      }

      nodes.forEach(convertTextNodeNormal);
      root.dataset.orderLinked = "1";
    } catch (e) {
      console.error("processTextContainer error:", e);
    }
  }

  function processMessageBodyText(span) {
    try {
      if (!span || span.dataset.orderLinked === "1") return;

      // 如果這個 span 位於電話號碼區塊，也不處理
      if (
        span.closest(
          '[data-testid="teamInbox-rightSide-conversationList-phoneNumber"]',
        )
      ) {
        span.dataset.orderLinked = "1";
        return;
      }

      const html = span.innerHTML || "";
      if (!/#(2\d{8})(?!\d)/.test(html)) {
        span.dataset.orderLinked = "1";
        return;
      }

      const newHtml = html.replace(orderRegexBroadcast, (match, orderNo) => {
        return buildOrderAnchor(orderNo, match).outerHTML;
      });

      if (newHtml !== html) {
        span.innerHTML = newHtml;
      }

      span.dataset.orderLinked = "1";
    } catch (e) {
      console.error("processMessageBodyText error:", e);
    }
  }

  function injectPageStyles() {
    if (document.getElementById("bw-page-styles")) return;
    const style = document.createElement("style");
    style.id = "bw-page-styles";
    style.textContent = `
      /* Shortcut reply popup: ensure it sits above the input, never over it */
      [data-testid="short-cut-reply"],
      .reply-body-shortcut {
        max-height: 260px !important;
        overflow-y: auto !important;
        z-index: 200 !important;
      }

      /* The wrapper that holds the shortcut list must not overlap the input row */
      .sc-hkEEns {
        position: relative !important;
      }

      /* Push the shortcut popup upward so it doesn't cover the chat input */
      .active-chat-input {
        position: relative !important;
        z-index: 1 !important;
      }

      /* Order # 框放在右側面板最底：把收納容器改成直向 flex，再用 margin-top:auto 推到底 */
      [data-bw-orderhost] {
        display: flex !important;
        flex-direction: column !important;
      }
      #bw-order-box {
        margin-top: auto !important;
      }
    `;
    document.head.appendChild(style);
  }

  function hideElement(el) {
    if (!el) return;
    el.style.position = "absolute";
    el.style.width = "1px";
    el.style.height = "1px";
    el.style.overflow = "hidden";
    el.style.opacity = "0";
    el.style.pointerEvents = "none";
  }

  function shrinkCXScoresBanner(root = document) {
    try {
      const selectors = [".sc-joIqed.jMGmrV", ".sc-kmAgub.lhEIbb"];

      selectors.forEach((selector) => {
        root.querySelectorAll(selector).forEach((el) => {
          if (el.dataset.isShrunk === "1") return;

          if (el.textContent && el.textContent.includes("CX Score")) {
            el.style.display = "none";
            el.dataset.isShrunk = "1";
          }
        });
      });
    } catch (e) {
      console.error("shrinkCXScoresBanner error:", e);
    }
  }

  function removeCopilotButtons(root = document) {
    try {
      root
        .querySelectorAll('span:not([data-bw-copilot-checked="1"])')
        .forEach((span) => {
          span.dataset.bwCopilotChecked = "1";
          if (span.textContent.trim() !== "Copilot") return;
          // Walk up to find the nearest ancestor that contains an SVG (the button container)
          let el = span.parentElement;
          while (el && el.tagName !== "BODY") {
            if (el.querySelector("svg")) {
              hideElement(el);
              break;
            }
            el = el.parentElement;
          }
        });
    } catch (e) {
      console.error("removeCopilotButtons error:", e);
    }
  }

  /* 右側面板（CONTACT INFO / CONTACT ATTRIBUTES）標題旁的鉛筆鈕：放大到好按但不誇張。
     想再調大小就改下面兩個數字：EDIT_ICON 是圖示邊長、EDIT_PAD 是四周留白（總可按面積 = 兩者相加）。*/
  const EDIT_ICON = 22;
  const EDIT_PAD = 4;

  function enlargeEditButtons(root = document) {
    try {
      root
        .querySelectorAll('[aria-label="Edit"][role="button"]')
        .forEach((btn) => {
          if (btn.dataset.enlarged === "1") return;
          // 電話號碼右邊那個「複製」按鈕的 aria-label 也是 Edit，但它要保持小尺寸
          if (btn.closest('[class*="info-row__value"]')) return;
          const svg = btn.querySelector("svg");
          if (svg) {
            svg.setAttribute("width", String(EDIT_ICON));
            svg.setAttribute("height", String(EDIT_ICON));
          }
          btn.style.padding = EDIT_PAD + "px";
          btn.dataset.enlarged = "1";
        });
    } catch (e) {
      console.error("enlargeEditButtons error:", e);
    }
  }

  function resolveOrderId(raw) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length === 9) return digits;
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const num = digits.padStart(5, "0");
    return yy + mm + num;
  }

  /* 訂單框要放的位置：右側面板 NOTES 卡片下面（面板最底） */
  function orderBoxHost() {
    const panel = document.querySelector("#rightSideTeamInbox");
    if (!panel) return null;
    const notes = Array.prototype.find.call(panel.querySelectorAll(".contact-fold__name"), (el) =>
      /^notes$/i.test((el.textContent || "").trim())
    );
    const card = notes ? notes.closest(".MuiPaper-root, .MuiAccordion-root") : null;
    if (card && card.parentElement) return { host: card.parentElement };
    return { host: panel };
  }

  function injectOrderBox(root = document) {
    try {
      const target = orderBoxHost();
      if (!target) return;
      const host = target.host;
      host.setAttribute("data-bw-orderhost", "1");

      const existing = document.getElementById("bw-order-box");
      if (existing) {
        if (existing.parentElement === host && existing === host.lastElementChild) return;
        existing.remove();
      }

      const wrap = document.createElement("div");
      wrap.id = "bw-order-box";
      wrap.style.cssText = [
        "display:flex",
        "flex-direction:row",
        "align-items:center",
        "gap:8px",
        "box-sizing:border-box",
        "width:100%",
        "margin:10px 0 18px",
        "padding:10px 12px",
        "border:1px solid #e7e9e8",
        "border-radius:8px",
        "background:#fff",
      ].join(";");

      const input = document.createElement("input");
      input.type = "text";
      input.placeholder = "Order #";
      input.style.cssText = [
        "flex:1 1 auto",
        "min-width:0",
        "padding:6px 8px",
        "border:1px solid #b0b5b1",
        "border-radius:4px",
        "font-size:13px",
        "line-height:1.4",
        "outline:none",
        "background:#fff",
        "color:#1a1c1a",
      ].join(";");

      const btn = document.createElement("button");
      btn.textContent = "Open";
      btn.style.cssText = [
        "flex:0 0 auto",
        "padding:6px 14px",
        "border:none",
        "border-radius:4px",
        "background:#1a73e8",
        "color:#fff",
        "font-size:13px",
        "font-weight:500",
        "cursor:pointer",
        "white-space:nowrap",
        "line-height:1.4",
      ].join(";");

      function openOrder() {
        const raw = input.value.trim();
        if (!raw) return;
        const id = resolveOrderId(raw);
        window.open(ORDER_BASE + id, "_blank", "noopener,noreferrer");
        input.value = "";
        input.focus();
      }

      btn.addEventListener("click", openOrder);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") openOrder();
      });
      btn.addEventListener("mouseover", () => { btn.style.background = "#1557b0"; });
      btn.addEventListener("mouseout", () => { btn.style.background = "#1a73e8"; });

      wrap.appendChild(input);
      wrap.appendChild(btn);

      host.appendChild(wrap);
    } catch (e) {
      console.error("injectOrderBox error:", e);
    }
  }

  const ALLOWED_FILTER_OPTIONS = new Set([
    "All chats",
    "Active chats",
    "Open",
    "Pending",
  ]);

  function filterStatusDropdownOptions(root = document) {
    try {
      root
        .querySelectorAll(
          '[data-testid="teamInbox-leftSide-filterBar-filter-dropdown-row"]',
        )
        .forEach((row) => {
          const label = row.querySelector(".dropdown-option__label");
          if (!label) return;
          const text = label.textContent.trim();
          row.style.display = ALLOWED_FILTER_OPTIONS.has(text) ? "" : "none";
        });
    } catch (e) {
      console.error("filterStatusDropdownOptions error:", e);
    }
  }

  function removeAiSummaryButtons(root = document) {
    try {
      root
        .querySelectorAll(
          'button[aria-label="Generate AI Summary"]:not([data-bw-ai-checked="1"])',
        )
        .forEach((btn) => {
          try {
            btn.dataset.bwAiChecked = "1";
            hideElement(btn);
          } catch (e) {
            console.error("Error hiding button (aria-label):", e);
          }
        });

      root
        .querySelectorAll('button:not([data-bw-ai-checked="1"])')
        .forEach((btn) => {
          try {
            btn.dataset.bwAiChecked = "1";
            if (
              btn.textContent &&
              btn.textContent.includes("Generate AI Summary")
            ) {
              hideElement(btn);
            }
          } catch (e) {
            console.error("Error hiding button (text):", e);
          }
        });
    } catch (e) {
      console.error("removeAiSummaryButtons error:", e);
    }
  }

  // ---- Conversation sort (left sidebar): 舊→新 / 新→舊 ----
  const SORT_KEY = "bw-sort-v1";
  const sortState = { dir: null };

  function readSortDir() {
    try {
      const v = window.localStorage.getItem(SORT_KEY);
      return v === "asc" || v === "desc" ? v : null;
    } catch (e) {
      return null;
    }
  }

  function writeSortDir(dir) {
    try {
      if (dir) window.localStorage.setItem(SORT_KEY, dir);
      else window.localStorage.removeItem(SORT_KEY);
    } catch (e) {
      /* ignore */
    }
  }

  // 把清單上的時間標籤換成分鐘數（同一天內可直接比較）
  function convSortKey(text) {
    const t = (text || "").trim().replace(/\s+/g, " ");
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(t);
    if (m) {
      let h = parseInt(m[1], 10) % 12;
      if (/pm/i.test(m[3])) h += 12;
      return h * 60 + parseInt(m[2], 10);
    }
    if (/^yesterday$/i.test(t)) return -1440;
    const dm = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
    if (dm) {
      const d = new Date(parseInt(dm[3], 10), parseInt(dm[2], 10) - 1, parseInt(dm[1], 10));
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
      return diff * 1440;
    }
    return null;
  }

  function sortConversations(dir) {
    try {
      const anchors = Array.prototype.slice.call(
        document.querySelectorAll('a[data-testid="teamInbox-leftSide-conversationItem"]'),
      );
      if (anchors.length < 2) return 0;
      const rows = anchors.map((a) => a.parentElement).filter(Boolean);
      if (!rows.length) return 0;
      const box = rows[0].parentElement;
      if (!box) return 0;

      const keyed = rows.map((row, i) => {
        const a = row.querySelector('a[data-testid="teamInbox-leftSide-conversationItem"]');
        const timeEl = a ? a.querySelector(".footer__time-and-status") : null;
        const k = timeEl ? convSortKey(timeEl.textContent) : null;
        return { row, i, k: k === null ? -1e9 - i : k };
      });
      keyed.sort((x, y) => (dir === "asc" ? x.k - y.k : y.k - x.k) || x.i - y.i);

      const desired = keyed.map((o) => o.row);
      const same = desired.length === rows.length && desired.every((r, idx) => r === rows[idx]);
      if (!same) desired.forEach((row) => box.appendChild(row));
      return desired.length;
    } catch (e) {
      console.error("sortConversations error:", e);
      return 0;
    }
  }

  function applySortDir(dir) {
    sortState.dir = dir;
    writeSortDir(dir);
    if (dir) sortConversations(dir);
    updateSortButtons();
  }

  function updateSortButtons() {
    const bar = document.getElementById("bw-time-filter-bar");
    if (!bar) return;
    bar.querySelectorAll("button[data-dir]").forEach((b) => {
      const on = b.getAttribute("data-dir") === sortState.dir;
      b.classList.toggle("on", on);
      b.style.background = on ? "#1a73e8" : "#fff";
      b.style.color = on ? "#fff" : "#1a1c1a";
      b.style.borderColor = on ? "#1a73e8" : "#b0b5b1";
    });
  }

  function injectTimeFilterBar() {
    try {
      if (document.getElementById("bw-time-filter-bar")) return;

      const chatList = document.getElementById("myID");
      if (!chatList || !chatList.parentElement) return;

      const bar = document.createElement("div");
      bar.id = "bw-time-filter-bar";
      bar.style.cssText = [
        "display:flex",
        "flex-wrap:nowrap",
        "align-items:center",
        "gap:6px",
        "padding:6px 12px",
        "border-bottom:1px solid #e0e0e0",
        "width:100%",
        "box-sizing:border-box",
        "min-width:0",
      ].join(";");

      const label = document.createElement("span");
      label.textContent = "排序";
      label.style.cssText =
        "flex:0 0 auto;font-size:12px;color:#5f6663;white-space:nowrap;line-height:30px;";

      function makeSortBtn(dir, text) {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("data-dir", dir);
        b.textContent = text;
        b.style.cssText = [
          "flex:1 1 auto",
          "min-width:0",
          "height:30px",
          "box-sizing:border-box",
          "padding:0 10px",
          "border:1px solid #b0b5b1",
          "border-radius:4px",
          "background:#fff",
          "color:#1a1c1a",
          "font-size:13px",
          "cursor:pointer",
          "white-space:nowrap",
        ].join(";");
        b.addEventListener("click", () => {
          applySortDir(dir);
        });
        return b;
      }

      bar.appendChild(label);
      bar.appendChild(makeSortBtn("desc", "新→舊"));
      bar.appendChild(makeSortBtn("asc", "舊→新"));

      chatList.parentElement.insertBefore(bar, chatList);

      // 還原上次的排序選擇
      sortState.dir = readSortDir();
      updateSortButtons();
      if (sortState.dir) sortConversations(sortState.dir);
    } catch (e) {
      console.error("injectTimeFilterBar error:", e);
    }
  }

  function scanAll() {
    try {
      if (scanAll.isRunning) return;
      scanAll.isRunning = true;

      try {
        // 一般聊天訊息
        document
          .querySelectorAll('pre.text:not([data-order-linked="1"])')
          .forEach(processTextContainer);

        // 廣播 / 系統訊息：message-body__text
        document
          .querySelectorAll(
            'span.message-body__text:not([data-order-linked="1"])',
          )
          .forEach(processMessageBodyText);

        // 廣播 / 系統訊息：任何帶 data-pre-plain-text 的 span
        document
          .querySelectorAll(
            'span[data-pre-plain-text]:not([data-order-linked="1"])',
          )
          .forEach(processMessageBodyText);

        // 右側 sidebar：整塊掃描，但 shouldSkipTextNode 會排除電話號碼區塊
        document
          .querySelectorAll('#rightSideTeamInbox:not([data-order-linked="1"])')
          .forEach(processTextContainer);

        // 常見局部更新區塊補掃
        document
          .querySelectorAll(
            `
            [data-testid="teamInbox-rightSide-contactInfoFold-userName"]:not([data-order-linked="1"]),
            #wati-custom-details:not([data-order-linked="1"]),
            [data-testid="teamInbox-rightSide-contactAttributesFold-customParam-value"]:not([data-order-linked="1"]),
            [data-testid="teamInbox-rightSide-note-text"]:not([data-order-linked="1"]),
            .note-list:not([data-order-linked="1"])
          `,
          )
          .forEach(processTextContainer);

        removeAiSummaryButtons(document);
        shrinkCXScoresBanner(document);
        removeCopilotButtons(document);
        enlargeEditButtons(document);
        injectOrderBox(document);
        injectTimeFilterBar();
        injectPageStyles();
        if (sortState.dir) sortConversations(sortState.dir);
        filterStatusDropdownOptions(document);
      } finally {
        scanAll.isRunning = false;
      }
    } catch (e) {
      console.error("scanAll error:", e);
      scanAll.isRunning = false;
    }
  }

  let scanTimeout = null;

  function scheduleScan(delay = 300) {
    if (scanTimeout) clearTimeout(scanTimeout);
    scanTimeout = setTimeout(scanAll, delay);
  }

  // 首次掃描
  scanAll();

  let teamInboxCollapsed = false;

  function injectCollapseStyle(selector) {
    if (document.getElementById("bw-sidebar-hide")) return;
    const tag = document.createElement("style");
    tag.id = "bw-sidebar-hide";
    tag.textContent = `${selector}{display:none!important;}`;
    document.head.appendChild(tag);
  }

  // Walk up from el to find the first ancestor whose class list has a sc-* identifier
  // and whose width is > 150px — that's the stable styled-components sidebar root
  function getSidebarScClass(el) {
    let cur = el.parentElement;
    for (let i = 0; i < 15; i++) {
      if (!cur || cur === document.body) break;
      if (cur.offsetWidth > 150) {
        const scClass = Array.from(cur.classList).find(c => c.startsWith("sc-"));
        if (scClass) return scClass;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function collapseTeamInbox() {
    const svgs = document.querySelectorAll('svg[width="20"][height="20"]');
    for (const svg of svgs) {
      const path = svg.querySelector("path");
      if (!path) continue;
      const d = path.getAttribute("d") || "";
      if (d.includes("M8.5 5V16") && d.includes("M7.5 5H5")) {
        const btn = svg.parentElement;
        if (btn) {
          const scClass = getSidebarScClass(btn);
          if (scClass) {
            // Target the sc-* class — React always re-applies it, so CSS survives re-renders
            injectCollapseStyle(`.${scClass}`);
            teamInboxCollapsed = true;
            return;
          }
        }
      }
    }
    // Fallback: known selectors only, no button click
    const leftPanel = document.querySelector(
      "#leftSideTeamInbox, [data-testid='teamInbox-leftSide']"
    );
    if (leftPanel) {
      const scClass = Array.from(leftPanel.classList).find(c => c.startsWith("sc-"));
      injectCollapseStyle(scClass ? `.${scClass}` : "#leftSideTeamInbox, [data-testid='teamInbox-leftSide']");
      teamInboxCollapsed = true;
    }
  }

  // Auto-collapse team inbox panel once on load
  (function collapseTeamInboxOnce() {
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      collapseTeamInbox();
      if (teamInboxCollapsed || attempts >= 30) clearInterval(interval);
    }, 500);
  })();

  // Re-collapse after window resize (app re-opens sidebar on resize)
  let resizeCollapseTimer = null;
  window.addEventListener("resize", () => {
    if (resizeCollapseTimer) clearTimeout(resizeCollapseTimer);
    resizeCollapseTimer = setTimeout(() => {
      const leftPanel = document.querySelector(
        "#leftSideTeamInbox, [data-testid='teamInbox-leftSide']"
      );
      // Only collapse if we can confirm the panel is open; skip if selector not found
      if (leftPanel && leftPanel.offsetWidth > 50) {
        teamInboxCollapsed = false;
        collapseTeamInbox();
      }
    }, 400);
  });

  let recollapseTimer = null;
  let isCollapsing = false;
  function recollapseIfOpen() {
    if (isCollapsing) return;
    if (recollapseTimer) clearTimeout(recollapseTimer);
    recollapseTimer = setTimeout(() => {
      const leftPanel = document.querySelector(
        "#leftSideTeamInbox, [data-testid='teamInbox-leftSide']"
      );
      if (leftPanel && leftPanel.offsetWidth > 50) {
        isCollapsing = true;
        teamInboxCollapsed = false;
        collapseTeamInbox();
        setTimeout(() => { isCollapsing = false; }, 800);
      }
    }, 400);
  }

  // 觀察整個 team inbox / body 變化
  const inboxRoot =
    document.querySelector('[data-testid="teamInbox-content"]') ||
    document.querySelector('[data-testid="teamInbox"]') ||
    document.body;

  const domObserver = new MutationObserver(() => {
    scheduleScan(500);
  });

  domObserver.observe(inboxRoot, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  // SPA URL 變化
  (function (history) {
    const pushState = history.pushState;
    const replaceState = history.replaceState;

    function onUrlChange() {
      scheduleScan(300);
      recollapseIfOpen();
    }

    history.pushState = function () {
      const ret = pushState.apply(history, arguments);
      onUrlChange();
      return ret;
    };

    history.replaceState = function () {
      const ret = replaceState.apply(history, arguments);
      onUrlChange();
      return ret;
    };

    window.addEventListener("popstate", onUrlChange);
  })(window.history);
})();
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
})();