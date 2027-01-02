(() => {
  const readThemeMode = () => {
    try { return window.Native?.getThemeMode?.() || localStorage.getItem('folio_theme') || 'system'; } catch { return 'system'; }
  };
  const getDyn = () => {
    try {
      if (readThemeMode() !== 'dynamic' || !window.Native?.getDynamicColors) return null;
      const d = JSON.parse(window.Native.getDynamicColors() || '{}');
      return d && d.bg ? d : null;
    } catch { return null; }
  };
  const seed = () => getDyn()?.primary || window.Native?.accent?.() || '#6750a4';
  const buildCss = () => {
    const s = seed();
    const mix = (p) => `color-mix(in srgb, ${s} ${p}%, var(--folio-base))`;
    return `:root{--folio-base:#fff}
    [class*=theme-dark],[class*=theme-night]{--folio-base:#141218}
    body{--background-toolbar:${mix(8)}!important;--toolbar-header-document:${mix(14)}!important;--toolbar-header-spreadsheet:${mix(14)}!important;--toolbar-header-presentation:${mix(14)}!important;--highlight-button-hover:${mix(16)}!important;--highlight-button-pressed:${mix(30)}!important;--border-toolbar:transparent!important;--highlight-header-tab-underline:${s}!important}
    .toolbar{font-family:Roboto,system-ui,sans-serif;overflow:visible!important;z-index:1020!important}
    .toolbar.folded{overflow:visible!important;height:32px}
    .toolbar.folded:not(.expanded)>.box-controls{display:none!important}
    .toolbar.folded.expanded{overflow:visible!important}
    .toolbar .box-tabs,.toolbar .extra,.toolbar .extra.right,.toolbar .box-controls,.toolbar .box-panels,.toolbar .box-panels .panel,.toolbar .btn-group{overflow:visible!important}
    .toolbar .tabs{overflow:hidden!important}
    .toolbar .tabs>ul{overflow-x:auto!important;scrollbar-width:none;-ms-overflow-style:none}
    .toolbar .tabs>ul::-webkit-scrollbar{display:none}
    .toolbar .box-tabs .ribtab>a{border-radius:99px;margin:3px 2px;padding:0 14px}
    .toolbar .box-tabs .ribtab.active>a{background:${mix(24)};font-weight:600}
    .toolbar .btn,.toolbar .btn-toolbar{border-radius:12px!important}
    .toolbar .box-panels{border-radius:0 0 20px 20px}
    .toolbar .more-box{z-index:1025!important}
    .toolbar .more-container{z-index:1040!important;overflow:visible!important;max-width:calc(100vw - 12px)!important;border-radius:16px!important;padding:10px 8px!important;box-shadow:0 12px 32px rgba(0,0,0,.28)!important}
    .toolbar .more-container>div{display:flex!important;flex-wrap:wrap!important;align-items:center;gap:4px;max-width:calc(100vw - 28px)!important}
    .dropdown-menu,.menu-panel,.box-menu{z-index:1060!important;border-radius:16px!important}
    .dropdown-menu.ps-container,.dropdown-menu.scrollable-menu{overflow-y:auto!important;overflow-x:hidden!important;max-height:55vh!important}
    .modal-dialog,.asc-window{border-radius:16px!important}`;
  };

  let saveAsIntent = false;
  let saveAsTimer = 0;
  const markSaveAs = (on) => {
    clearTimeout(saveAsTimer);
    saveAsIntent = !!on;
    if (on) saveAsTimer = setTimeout(() => { saveAsIntent = false; }, 15000);
  };
  window.__folioMarkSaveAs = markSaveAs;
  window.addEventListener('folio-save-as', () => {
    if (Date.now() - (window.__folioLastStreamAt || 0) > 2000) {
      window.__folioManualSaveUntil = Date.now() + 15000;
      markSaveAs(true);
    }
  });

  const seenDocs = new WeakSet();
  const seenFrames = new WeakSet();
  const dlHookedWins = new WeakSet();

  const currentDocKey = (fallback) => {
    try {
      const saved = new URLSearchParams(location.search).get('saved');
      if (saved) return saved;
    } catch {}
    return String(fallback || '').replace(/\.[^/.]+$/, '');
  };

  const sendDownload = (a, win) => {
    if (!window.Native || !a?.download || !/^(blob|data):/i.test(a.href)) return false;
    const now = Date.now();
    const forcePicker = saveAsIntent;
    const isManual = forcePicker || now < (window.__folioManualSaveUntil || 0);
    if (!isManual && now < (window.__folioSuppressDownloadUntil || 0)) {
      markSaveAs(false);
      if (/^blob:/i.test(a.href)) {
        try { (win?.URL || URL).revokeObjectURL?.(a.href); } catch {}
      }
      return true;
    }
    markSaveAs(false);
    window.__folioManualSaveUntil = 0;
    const fetcher = typeof win?.fetch === 'function' ? win.fetch.bind(win) : fetch;
    const Reader = win?.FileReader || FileReader;
    fetcher(a.href).then((r) => r.blob()).then((b) => {
      const reader = new Reader();
      reader.onload = () => {
        const b64 = String(reader.result || '').split(',')[1] || '';
        const name = a.download || 'document';
        if (window.Native.saveDoc) window.Native.saveDoc(currentDocKey(name), name, b64, forcePicker);
        else if (forcePicker && window.Native.saveAs) window.Native.saveAs(name, b64);
        else window.Native.save(name, b64);
      };
      reader.readAsDataURL(b);
    }).catch(() => {});
    return true;
  };

  const hookDownloads = (win) => {
    try {
      if (!win || dlHookedWins.has(win)) return;
      dlHookedWins.add(win);
      const Anchor = win.HTMLAnchorElement;
      if (Anchor?.prototype?.click) {
        const origClick = Anchor.prototype.click;
        Anchor.prototype.click = function () {
          if (!sendDownload(this, win)) return origClick.call(this);
        };
      }
      win.addEventListener('click', (e) => {
        const a = e.target?.closest?.('a[download]');
        if (a && sendDownload(a, win)) { e.preventDefault(); e.stopPropagation(); }
      }, true);
    } catch {}
  };

  const hookFrame = (f) => {
    if (!seenFrames.has(f)) {
      seenFrames.add(f);
      f.addEventListener('load', () => style(f.contentWindow));
    }
    style(f.contentWindow);
  };

  const style = (win) => {
    try {
      if (!win) return;
      hookDownloads(win);
      const d = win.document;
      if (!d) return;
      const css = buildCss();
      const existing = d.getElementById('folio-theme');
      if (existing) {
        if (existing.textContent !== css) existing.textContent = css;
      } else if (d.head) {
        d.head.append(Object.assign(d.createElement('style'), { id: 'folio-theme', textContent: css }));
      }
      if (!seenDocs.has(d) && d.documentElement) {
        seenDocs.add(d);
        new MutationObserver((mutations) => {
          if (d.head && !d.getElementById('folio-theme')) {
            d.head.append(Object.assign(d.createElement('style'), { id: 'folio-theme', textContent: buildCss() }));
          }
          for (const m of mutations) {
            for (const node of m.addedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.localName === 'iframe') hookFrame(node);
              else node.querySelectorAll?.('iframe').forEach(hookFrame);
            }
          }
        }).observe(d.documentElement, { childList: true, subtree: true });
      }
      d.querySelectorAll('iframe').forEach(hookFrame);
    } catch {}
  };

  window.__folioRefreshIframeTheme = () => {
    style(window);
    try {
      document.querySelectorAll('iframe').forEach((f) => hookFrame(f));
    } catch {}
  };

  style(window);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => style(window), { once: true });
})();

// Home screen laid over the editor project's landing shell.
addEventListener('DOMContentLoaded', () => {
  if (!window.Native || !document.getElementById('landing-hero')) return;
  const go = (q) => { location.href = '/editor?locale=en&' + q; };
  const input = Object.assign(document.createElement('input'), { type: 'file', hidden: true, accept: '.docx,.xlsx,.pptx,.doc,.xls,.ppt,.csv,.pdf' });
  input.onchange = () => {
    const file = input.files[0]; input.value = '';
    if (!file) return;
    const req = indexedDB.open('document-handoff', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onerror = () => alert('Could not open the file');
    req.onsuccess = () => {
      const tx = req.result.transaction('files', 'readwrite');
      tx.objectStore('files').put(file, 'pending');
      tx.oncomplete = () => { req.result.close(); go('open=local'); };
      tx.onerror = tx.onabort = () => alert('Could not open the file');
    };
  };
  const svg = (d, s = 22) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const logo = '<svg viewBox="0 0 108 108" width="28" height="28" aria-hidden="true"><defs><linearGradient id="folioLogo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B0D1A"/><stop offset=".55" stop-color="#312E81"/><stop offset="1" stop-color="#6366F1"/></linearGradient></defs><rect width="108" height="108" rx="28" fill="url(#folioLogo)"/><path d="M34,25H67A5,5 0,0 1,72 30V71A5,5 0,0 1,67 76H34A5,5 0,0 1,29 71V30A5,5 0,0 1,34 25Z" fill="#fff" opacity=".24"/><path d="M39,30H65L78,43V77A5,5 0,0 1,73 82H39A5,5 0,0 1,34 77V35A5,5 0,0 1,39 30Z" fill="#fff"/><path d="M65,30V39A4,4 0,0 0,69 43H78Z" fill="#C7D2FE"/><path d="M45,44H66V50H51.5V55.5H62V61H51.5V72H45Z" fill="#312E81"/></svg>';
  const I = { word: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', sheet: 'M4 4h16v16H4zM4 10h16M10 4v16', slide: 'M3 5h18v13H3zM8 9h8v5H8z', scan: 'M4 8h4l2-3h4l2 3h4v11H4zM12 10a3 3 0 100 6 3 3 0 100-6', pdf: 'M4 5c3-1 6 0 8 2 2-2 5-3 8-2v13c-3-1-6 0-8 2-2-2-5-3-8-2zM12 7v13', open: 'M3 6h6l2 2h10v11H3z', saved: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 100-18', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', plus: 'M12 5v14M5 12h14', gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z' };
  const run = { open: () => input.click(), word: () => go('new=docx'), sheet: () => go('new=xlsx'), slide: () => go('new=pptx'), scan: () => window.Native.scan(), pdf: () => document.querySelector('#folio input[type=file]')?.click() };
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const card = (key, title, sub, cls) => `<button class="card ${cls}" data-k="${key}"><i>${svg(I[key])}</i><span><b>${title}</b><small>${sub}</small></span></button>`;

  const baseAccent = window.Native.accent();
  const initTheme = window.Native.getThemeMode?.() || localStorage.getItem('folio_theme') || 'system';
  const home = Object.assign(document.createElement('div'), { id: 'folio' });
  home.innerHTML = `<style>
  #folio{
    --bg:#f4f2f8;--fg:#15131c;--muted:#15131c99;--tile:#ffffff;--tile-border:#00000014;--accent:${baseAccent};--on-primary:#ffffff;
    --pill-bg:#0000000d;--gear-bg:#0000000d;
    --nav-track:#ffffff;--nav-border:#00000014;--nav-shadow:0 10px 28px #0000001f;--nav-pill:#15131c;--nav-active-fg:#ffffff;--nav-inactive-fg:#15131c99;
    position:fixed;inset:0;z-index:2147483647;background:var(--bg);color:var(--fg);font:15px system-ui
  }
  #folio *{box-sizing:border-box;margin:0;padding:0}#folio button{border:0;font:inherit;color:inherit;background:none;transition:transform .15s}#folio button:active{transform:scale(.95)}
  #folio .fx-vp{position:relative;width:100%;height:100%;overflow:hidden;touch-action:pan-y}
  #folio .fx-track{display:flex;width:200%;height:100%;transition:transform .34s cubic-bezier(0.22,1,0.36,1);will-change:transform}
  #folio.recent .fx-track{transform:translateX(-50%)}
  #folio .fx-pane{width:50%;height:100%;overflow-y:auto;overflow-x:hidden;touch-action:pan-y;padding:28px 20px 190px;scrollbar-width:none;-ms-overflow-style:none}#folio .fx-pane::-webkit-scrollbar{display:none}
  #folio .top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  #folio .top-r{display:flex;align-items:center;gap:8px}
  #folio .brand{display:flex;align-items:center;gap:10px;font-weight:800;color:var(--accent);letter-spacing:.04em}
  #folio .pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:5px 11px;border-radius:99px;background:var(--pill-bg);border:1px solid var(--tile-border);opacity:.8;transition:background .2s,border-color .2s,color .2s,opacity .2s}
  #folio .pill .dot{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.55}
  #folio .top-r .pill.online{opacity:1;background:rgba(34,197,94,0.16);border-color:rgba(34,197,94,0.45);color:#15803d}
  #folio .top-r .pill.online .dot{opacity:1;background:#22c55e;box-shadow:0 0 8px rgba(34,197,94,0.75)}
  #folio .gear{position:relative;display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--gear-bg);border:1px solid var(--tile-border);backdrop-filter:blur(12px)}
  #folio .gear .badge{position:absolute;top:5px;right:5px;width:8px;height:8px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 2px var(--bg)}
  #folio .upd-banner{margin-top:16px;padding:14px 16px;border-radius:22px;background:var(--tile);border:1px solid var(--tile-border);display:flex;flex-direction:column;gap:10px;animation:rise .3s both}
  #folio .upd-banner[hidden]{display:none}
  #folio .upd-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
  #folio .upd-top b{margin:0;font-size:14px}
  #folio .upd-top small{margin-top:2px;font-size:12px;opacity:.7}
  #folio .upd-x{width:28px;height:28px;border-radius:50%;background:var(--pill-bg);display:grid;place-items:center;font-size:15px;flex:none}
  #folio .upd-act{display:flex;align-items:center;gap:8px}
  #folio .upd-btn{padding:9px 14px;border-radius:99px;background:var(--accent);color:var(--on-primary);font-size:13px;font-weight:600}
  #folio .upd-btn:disabled{opacity:.55}
  #folio .upd-prog{position:relative;height:4px;border-radius:99px;overflow:hidden;background:color-mix(in srgb,var(--accent) 20%,transparent)}
  #folio .upd-prog[hidden]{display:none}
  #folio .upd-prog span{display:block;height:100%;width:45%;border-radius:99px;background:var(--accent);transition:width .16s ease}
  #folio .upd-prog.indet span{animation:fxHomeSlide 1.25s cubic-bezier(.4,0,.2,1) infinite}
  #folio h1{font:300 40px/1.1 system-ui;margin-top:22px;color:inherit}#folio h1 strong{display:block;font-weight:700}
  #folio .date{opacity:.55;margin:10px 0 6px}
  #folio .qotd{margin:0 0 20px;font-size:13px;line-height:1.4;color:var(--muted);cursor:pointer;user-select:none;transition:opacity .18s ease}
  #folio .qotd.fade{opacity:0}
  #folio .qotd .q-txt{font-style:italic}
  #folio .qotd .q-by{font-style:normal;font-size:12px;opacity:.75;margin-left:6px}
  #folio .bento{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  #folio .card{display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;text-align:left;min-height:128px;padding:16px;border-radius:30px;background:var(--tile);animation:rise .45s both}
  #folio .card i{display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:#fff;color:#15131c}
  #folio b,#folio small{display:block}#folio b{font-size:17px;margin-top:14px}#folio small{opacity:.65;font-size:12px}
  #folio .hero{grid-column:1/-1;min-height:150px;background:#b7a5ff;color:#15131c}
  #folio .tall{grid-row:span 2;background:#ffbe5c;color:#15131c}#folio .lime{background:#e4fb9d;color:#15131c}#folio .pink{background:#ffb1ee;color:#15131c}
  #folio .row{width:100%;margin-top:12px;padding:16px 20px;border-radius:99px;background:var(--tile);border:1px solid var(--tile-border);font-weight:600;text-align:left}
  #folio .fx-recent h2{font:700 32px system-ui;margin-bottom:18px}
  #folio .fx-recent .rec-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 10px;padding:16px 18px;border-radius:22px}
  #folio .fx-recent .rec-info{min-width:0;flex:1}
  #folio .fx-recent .rec-info b{margin:0;font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #folio .fx-recent .rec-info small{margin-top:4px;font-size:12px;opacity:.6}
  #folio .fx-recent .rec-badge{flex:none;padding:4px 9px;border-radius:99px;font-size:11px;font-weight:700;letter-spacing:.04em;background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--accent)}
  #folio .fx-recent .rec-badge.rec-docx,.fx-recent .rec-badge.rec-doc{background:#3b82f624;color:#2563eb}
  #folio .fx-recent .rec-badge.rec-xlsx,.fx-recent .rec-badge.rec-xls,.fx-recent .rec-badge.rec-csv{background:#22c55e24;color:#15803d}
  #folio .fx-recent .rec-badge.rec-pptx,.fx-recent .rec-badge.rec-ppt{background:#f9731624;color:#c2410c}
  #folio .fx-recent .rec-badge.rec-pdf{background:#ef444424;color:#dc2626}
  #folio .fx-recent .empty{opacity:.65;padding:8px 0}
  #folio nav{display:flex!important;position:absolute;left:18px;bottom:20px;gap:4px;padding:6px;border-radius:99px;background:var(--nav-track);border:1px solid var(--nav-border);color:var(--nav-inactive-fg);box-shadow:var(--nav-shadow);touch-action:none;user-select:none}
  #folio nav .nav-pill{position:absolute;left:6px;top:6px;width:132px;height:54px;border-radius:99px;background:var(--nav-pill);transition:transform .32s cubic-bezier(0.22,1,0.36,1),width .32s cubic-bezier(0.22,1,0.36,1);pointer-events:none}
  #folio.recent nav .nav-pill{transform:translateX(58px)}
  #folio nav button{position:relative;z-index:1;display:flex;flex-direction:row;align-items:center;justify-content:center;gap:0;width:54px;height:54px;border-radius:99px;color:var(--nav-inactive-fg);transition:color .22s ease;white-space:nowrap}
  #folio nav button.sel{width:132px;gap:8px;color:var(--nav-active-fg)}
  #folio nav button svg{width:22px;height:22px;flex:none}
  #folio nav button::after{font:800 13px/1 system-ui;text-transform:uppercase;letter-spacing:.08em;opacity:0;max-width:0;overflow:hidden;transition:opacity .18s ease,max-width .18s ease;pointer-events:none}
  #folio nav button[data-tab="home"]::after{content:"HOME"}
  #folio nav button[data-tab="saved"]::after{content:"RECENT"}
  #folio nav:not(.scrubbing) button.sel::after{opacity:1;max-width:88px}
  #folio nav.scrubbing button.sel{gap:0!important}
  #folio nav.scrubbing button.sel::after{opacity:0!important;max-width:0!important}
  #folio nav button:active{transform:none}
  #folio nav.scrub .nav-pill,#folio nav.scrubbing .nav-pill,#folio .fx-track.scrub{transition:none!important}
  @media(prefers-color-scheme:dark){
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]):not([data-theme="dynamic-dark"]){
      --bg:#121116;--fg:#f4f2f8;--muted:#ffffff9e;--tile:#211f29;--tile-border:#ffffff1a;--pill-bg:#ffffff12;--gear-bg:#ffffff14;
      --nav-track:#23202e;--nav-border:#ffffff1a;--nav-shadow:0 8px 24px #0008;--nav-pill:#ffffff;--nav-active-fg:#15131c;--nav-inactive-fg:#ffffffa6
    }
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .top-r .pill.online{color:#4ade80}
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-docx,
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-doc{color:#93c5fd}
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-xlsx,
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-xls,
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-csv{color:#86efac}
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-pptx,
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-ppt{color:#fdba74}
    #folio:not([data-theme="light"]):not([data-theme="dynamic-light"]) .rec-badge.rec-pdf{color:#fca5a5}
  }
  #folio[data-theme="dark"]{
    --bg:#121116;--fg:#f4f2f8;--muted:#ffffff9e;--tile:#211f29;--tile-border:#ffffff1a;--pill-bg:#ffffff12;--gear-bg:#ffffff14;
    --nav-track:#23202e;--nav-border:#ffffff1a;--nav-shadow:0 8px 24px #0008;--nav-pill:#ffffff;--nav-active-fg:#15131c;--nav-inactive-fg:#ffffffa6
  }
  #folio[data-theme="dark"] .top-r .pill.online{color:#4ade80}
  #folio[data-theme="dark"] .rec-badge.rec-docx,#folio[data-theme="dark"] .rec-badge.rec-doc{color:#93c5fd}
  #folio[data-theme="dark"] .rec-badge.rec-xlsx,#folio[data-theme="dark"] .rec-badge.rec-xls,#folio[data-theme="dark"] .rec-badge.rec-csv{color:#86efac}
  #folio[data-theme="dark"] .rec-badge.rec-pptx,#folio[data-theme="dark"] .rec-badge.rec-ppt{color:#fdba74}
  #folio[data-theme="dark"] .rec-badge.rec-pdf{color:#fca5a5}
  #folio[data-theme="dynamic-dark"] .top-r .pill.online{color:#4ade80}
  #folio[data-theme="dynamic-dark"] .rec-badge.rec-docx,#folio[data-theme="dynamic-dark"] .rec-badge.rec-doc{color:#93c5fd}
  #folio[data-theme="dynamic-dark"] .rec-badge.rec-xlsx,#folio[data-theme="dynamic-dark"] .rec-badge.rec-xls,#folio[data-theme="dynamic-dark"] .rec-badge.rec-csv{color:#86efac}
  #folio[data-theme="dynamic-dark"] .rec-badge.rec-pptx,#folio[data-theme="dynamic-dark"] .rec-badge.rec-ppt{color:#fdba74}
  #folio[data-theme="dynamic-dark"] .rec-badge.rec-pdf{color:#fca5a5}
  #folio .fab{position:absolute;right:18px;bottom:20px;width:64px;height:64px;border-radius:22px;background:var(--accent);color:var(--on-primary);display:grid;place-items:center;box-shadow:0 8px 24px #0006}
  #folio .cam{position:absolute;right:22px;bottom:96px;width:56px;height:56px;border-radius:18px;background:#ffd8f5;color:#4a1942;display:grid;place-items:center}
  #folio .fab svg{transition:transform .25s}#folio.on .fab{border-radius:50%}#folio.on .fab svg{transform:rotate(45deg)}
  #folio .shade{position:absolute;inset:0;background:#000b;opacity:0;pointer-events:none;transition:opacity .2s}#folio.on .shade{opacity:1;pointer-events:auto}
  #folio .dial{position:absolute;right:18px;bottom:96px;display:flex;flex-direction:column;align-items:flex-end;gap:8px;visibility:hidden}
  #folio.on .dial{visibility:visible}#folio.on .cam{visibility:hidden}
  #folio .dial button{display:flex;gap:12px;align-items:center;height:56px;padding:0 24px;border-radius:30px;background:#e3dcff;color:#21144d;font-weight:600}
  #folio.on .dial button{animation:rise .25s both}
  #folio.on .dial button:nth-last-child(1){animation-delay:0ms}
  #folio.on .dial button:nth-last-child(2){animation-delay:25ms}
  #folio.on .dial button:nth-last-child(3){animation-delay:50ms}
  #folio.on .dial button:nth-last-child(4){animation-delay:75ms}
  #folio.on .dial button:nth-last-child(5){animation-delay:100ms}
  #folio.on .dial button:nth-last-child(6){animation-delay:125ms}
  @keyframes fxHomeSlide{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
  @keyframes rise{from{opacity:0;transform:translateY(16px)}}</style>
  <div class="fx-vp"><div class="fx-track">
    <main class="fx-pane"><div class="top"><div class="brand">${logo}<span>FOLIO</span></div><div class="top-r"><span class="pill"><span class="dot"></span><span class="txt">Offline</span></span><button class="gear" aria-label="Settings" data-k="settings">${svg(I.gear, 18)}<span class="badge" hidden></span></button></div></div>
    <div class="upd-banner" hidden><div class="upd-top"><div><b class="upd-title">Update available</b><small class="upd-sub"></small></div><button class="upd-x" aria-label="Dismiss update">✕</button></div><div class="upd-prog" hidden><span></span></div><div class="upd-act"><button class="upd-btn">Download &amp; Install</button></div></div>
    <h1>${hello}<strong>Let’s get to work</strong></h1>
    <p class="date">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
    <p class="qotd" role="button" tabindex="0"><span class="q-txt"></span><span class="q-by"></span></p>
    <div class="bento">${card('open', 'Open a file', 'Word, Excel, PowerPoint, PDF', 'hero')}${card('word', 'Document', 'New Word file', 'tall')}${card('sheet', 'Sheet', 'New Excel file', 'lime')}${card('slide', 'Slides', 'New deck', 'pink')}</div></main>
    <section class="fx-pane fx-recent"><h2>Recent</h2><div class="fx-list"></div></section>
  </div></div>
  <nav><span class="nav-pill" aria-hidden="true"></span><button class="sel" data-tab="home" aria-label="Home">${svg(I.home, 22)}</button><button data-tab="saved" aria-label="Recent">${svg(I.saved, 22)}</button></nav>
  <div class="shade"></div>
  <button class="cam" aria-label="Scan" data-k="scan">${svg(I.scan)}</button>
  <div class="dial">${[['slide', 'Slides'], ['sheet', 'Sheet'], ['word', 'Document'], ['scan', 'Scan to PDF'], ['pdf', 'Read PDF'], ['open', 'Open file']].map(([k, t]) => `<button data-k="${k}">${svg(I[k])}${t}</button>`).join('')}</div>
  <button class="fab" aria-label="Create or open">${svg(I.plus)}</button>`;

  const applyTheme = (mode) => {
    const m = mode || window.Native.getThemeMode?.() || localStorage.getItem('folio_theme') || 'system';
    const propKeys = ['--bg', '--fg', '--muted', '--tile', '--tile-border', '--accent', '--on-primary', '--pill-bg', '--gear-bg', '--nav-track', '--nav-border', '--nav-shadow', '--nav-pill', '--nav-active-fg', '--nav-inactive-fg'];
    for (const k of propKeys) home.style.removeProperty(k);
    if (m === 'dynamic') {
      let dyn = {};
      try { dyn = JSON.parse(window.Native.getDynamicColors?.() || '{}'); } catch {}
      if (dyn && dyn.bg) {
        home.dataset.theme = dyn.dark ? 'dynamic-dark' : 'dynamic-light';
        home.style.setProperty('--bg', dyn.bg);
        home.style.setProperty('--fg', dyn.text);
        home.style.setProperty('--muted', dyn.muted);
        home.style.setProperty('--tile', dyn.surface);
        home.style.setProperty('--tile-border', dyn.border);
        home.style.setProperty('--accent', dyn.primary);
        home.style.setProperty('--on-primary', dyn.onPrimary);
        home.style.setProperty('--pill-bg', dyn.surface2);
        home.style.setProperty('--gear-bg', dyn.surface2);
        home.style.setProperty('--nav-track', dyn.surface2);
        home.style.setProperty('--nav-border', dyn.border);
        home.style.setProperty('--nav-shadow', '0 10px 28px #00000033');
        home.style.setProperty('--nav-pill', dyn.primary);
        home.style.setProperty('--nav-active-fg', dyn.onPrimary);
        home.style.setProperty('--nav-inactive-fg', dyn.muted);
      } else {
        home.dataset.theme = 'system';
      }
    } else {
      home.dataset.theme = m;
    }
    window.__folioRefreshUiTheme?.(m);
    window.__folioRefreshIframeTheme?.();
  };
  window.__folioApplyHomeTheme = applyTheme;
  applyTheme(initTheme);

  const vp = home.querySelector('.fx-vp');
  const nav = home.querySelector('nav');
  const track = home.querySelector('.fx-track');
  const navPill = nav.querySelector('.nav-pill');
  const navBtns = [...nav.querySelectorAll('button[data-tab]')];
  const loadRecent = () => home.dispatchEvent(new CustomEvent('folio:recent'));
  const syncPill = () => {
    const active = nav.querySelector('button[data-tab].sel') || navBtns[0];
    if (!active) return;
    const baseLeft = 6;
    const offset = Math.max(0, active.offsetLeft - baseLeft);
    const width = active.offsetWidth || 132;
    navPill.style.width = `${width}px`;
    navPill.style.transform = `translateX(${offset}px)`;
  };
  const setTab = (key) => {
    const isRecent = key === 'saved';
    home.classList.toggle('recent', isRecent);
    navBtns[0].classList.toggle('sel', !isRecent);
    navBtns[1].classList.toggle('sel', isRecent);
    requestAnimationFrame(syncPill);
    if (isRecent) loadRecent();
  };
  home._setTab = setTab;
  requestAnimationFrame(syncPill);
  addEventListener('resize', () => requestAnimationFrame(syncPill));
  document.fonts?.ready?.then(() => requestAnimationFrame(syncPill)).catch(() => {});

  let scrub = null;
  const setScrubbing = (on) => {
    nav.classList.toggle('scrub', on);
    nav.classList.toggle('scrubbing', on);
    track.classList.toggle('scrub', on);
  };
  nav.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (e.target.closest?.('.fx-plus')) return;
    scrub = { id: e.pointerId, x0: e.clientX, moved: false, loaded: false, p: home.classList.contains('recent') ? 1 : 0 };
  });
  const handleScrubMove = (clientX, pointerId) => {
    if (!scrub || (pointerId !== undefined && pointerId !== scrub.id)) return;
    if (!scrub.moved && Math.abs(clientX - scrub.x0) < 5) return;
    if (!scrub.moved) {
      scrub.moved = true;
      if (pointerId !== undefined) nav.setPointerCapture?.(pointerId);
      setScrubbing(true);
      if (!scrub.loaded) { scrub.loaded = true; loadRecent(); }
    }
    const r = nav.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (clientX - r.left - 72) / 58));
    scrub.p = p;
    navPill.style.width = '132px';
    navPill.style.transform = `translateX(${(p * 58).toFixed(2)}px)`;
    navBtns[0].classList.toggle('sel', p < 0.5);
    navBtns[1].classList.toggle('sel', p >= 0.5);
    track.style.transform = `translateX(${(-50 * p).toFixed(2)}%)`;
  };
  nav.addEventListener('pointermove', (e) => handleScrubMove(e.clientX, e.pointerId));
  nav.addEventListener('touchmove', (e) => {
    if (e.touches?.[0]) handleScrubMove(e.touches[0].clientX);
  }, { passive: true });
  const endScrub = (e) => {
    if (!scrub || (e?.pointerId !== undefined && e.pointerId !== scrub.id)) {
      setScrubbing(false);
      return;
    }
    const wasMoved = scrub.moved;
    const p = scrub.p;
    scrub = null;
    setScrubbing(false);
    if (!wasMoved) return;
    track.style.transform = '';
    setTab(p >= 0.5 ? 'saved' : 'home');
    nav._skipClick = Date.now();
  };
  nav.addEventListener('pointerup', endScrub);
  nav.addEventListener('pointercancel', endScrub);
  nav.addEventListener('touchend', () => endScrub());
  nav.addEventListener('touchcancel', () => endScrub());

  // Full-page horizontal swipe anywhere on Home / Recent viewport.
  let pageSwipe = null;
  let lastPageSwipeAt = 0;
  vp.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    if (home.classList.contains('on') || window.__folioSheetOpen?.()) return;
    if (e.target?.closest?.('nav,.rec-row')) return;
    pageSwipe = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      dx: 0,
      t0: Date.now(),
      locked: null,
      loaded: false,
      p0: home.classList.contains('recent') ? 1 : 0,
      p: home.classList.contains('recent') ? 1 : 0,
    };
  }, true);
  vp.addEventListener('pointermove', (e) => {
    if (!pageSwipe || e.pointerId !== pageSwipe.id) return;
    if (home.classList.contains('on') || window.__folioSheetOpen?.()) {
      setScrubbing(false);
      track.style.transform = '';
      syncPill();
      pageSwipe = null;
      return;
    }
    const dx = e.clientX - pageSwipe.x0;
    const dy = e.clientY - pageSwipe.y0;
    pageSwipe.dx = dx;
    if (pageSwipe.locked === 'v') return;
    if (pageSwipe.locked === null) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        pageSwipe.locked = 'h';
        setScrubbing(true);
        if (!pageSwipe.loaded) { pageSwipe.loaded = true; loadRecent(); }
      } else if (Math.abs(dy) > 12) {
        pageSwipe.locked = 'v';
        return;
      } else {
        return;
      }
    }
    const w = Math.max(1, vp.clientWidth || window.innerWidth || 360);
    const p = Math.max(0, Math.min(1, pageSwipe.p0 - dx / w));
    pageSwipe.p = p;
    track.style.transform = `translateX(${(-50 * p).toFixed(2)}%)`;
    navPill.style.width = '132px';
    navPill.style.transform = `translateX(${(p * 58).toFixed(2)}px)`;
    navBtns[0].classList.toggle('sel', p < 0.5);
    navBtns[1].classList.toggle('sel', p >= 0.5);
  }, { passive: true, capture: true });
  const endPageSwipe = (e) => {
    if (!pageSwipe || (e?.pointerId !== undefined && e.pointerId !== pageSwipe.id)) return;
    const sw = pageSwipe;
    pageSwipe = null;
    if (sw.locked !== 'h') return;
    setScrubbing(false);
    track.style.transform = '';
    const dt = Math.max(1, Date.now() - sw.t0);
    const fast = Math.abs(sw.dx) / dt > 0.35;
    let target = sw.p0 >= 0.5 ? 'saved' : 'home';
    if (Math.abs(sw.dx) > 48 || fast) {
      target = sw.dx < 0 ? 'saved' : 'home';
    }
    setTab(target);
    lastPageSwipeAt = Date.now();
  };
  vp.addEventListener('pointerup', endPageSwipe, true);
  vp.addEventListener('pointercancel', endPageSwipe, true);
  vp.addEventListener('click', (e) => {
    if (Date.now() - lastPageSwipeAt < 220) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  // Offline Quote of the Day + 5-tap / long-press easter egg.
  const QUOTES = [
    ['Simplicity is about subtracting the obvious and adding the meaningful.', 'John Maeda'],
    ['Clear writing is clear thinking made visible.', 'William Zinsser'],
    ['Perfection is achieved not when there is nothing more to add, but when there is nothing left to take away.', 'Antoine de Saint-Exupéry'],
    ['First solve the problem. Then, write the code.', 'John Johnson'],
    ['Easy reading is damn hard writing.', 'Nathaniel Hawthorne'],
    ['Focus is a matter of deciding what things you are not going to do.', 'John Carmack'],
    ['Details are not the details. They make the design.', 'Charles Eames'],
    ['Make it work, make it right, make it fast.', 'Kent Beck'],
    ['The secret of getting ahead is getting started.', 'Mark Twain'],
    ['Craft is what happens when you care even when nobody is checking.', 'Anonymous'],
    ['A blank page is only intimidating until the first honest sentence.', ''],
    ['Small daily refinements build enduring work.', ''],
    ['Write to be understood, not to sound impressive.', ''],
    ['Measure twice, cut once, ship cleanly.', 'Proverb'],
    ['Silence the noise so the work can speak.', ''],
    ['Clarity is kindness in every spreadsheet and every paragraph.', ''],
    ['Good tools stay out of your way until the exact moment you need them.', ''],
    ['The discipline of finishing turns ideas into artifacts.', ''],
    ['Every great draft started as an imperfect sketch.', ''],
    ['Constraints sharpen creativity more than endless options ever could.', ''],
    ['Build things you genuinely want to use every day.', ''],
    ['Patience with tiny rough edges separates usable from memorable.', ''],
    ['Do less, better.', 'Dieter Rams'],
    ['Attention is the rarest and purest form of generosity.', 'Simone Weil'],
    ['One clean hour of deep work beats five fragmented ones.', ''],
    ['Think on paper; the page keeps you honest.', ''],
    ['Complexity is easy; clarity takes stubbornness.', ''],
    ['Ship thoughtfully, listen closely, iterate calmly.', ''],
    ['Your future self thanks you for naming files properly.', 'Proverb'],
    ['Momentum grows from finishing the smallest step right in front of you.', ''],
    ['Reliable software feels boring in the best possible way.', ''],
    ['Every word that does not add meaning dilutes the rest.', ''],
    ['Respect the reader’s time.', ''],
    ['Start simple; earn every layer you add.', ''],
    ['Tools belong to the user, even offline in airplane mode.', 'FolioOffice'],
    ['A calm workspace makes room for sharp ideas.', ''],
  ];
  const nowQ = new Date();
  const qDay = Math.floor((nowQ - new Date(nowQ.getFullYear(), 0, 0)) / 86400000);
  let qIdx = (nowQ.getFullYear() * 366 + qDay) % QUOTES.length;
  const qNode = home.querySelector('.qotd');
  const qTxt = qNode.querySelector('.q-txt');
  const qBy = qNode.querySelector('.q-by');
  const showQuote = (text, by, fade = false) => {
    const applyQ = () => {
      qTxt.textContent = `“${text}”`;
      qBy.textContent = by ? `— ${by}` : '';
    };
    if (!fade) return applyQ();
    qNode.classList.add('fade');
    setTimeout(() => { applyQ(); qNode.classList.remove('fade'); }, 160);
  };
  showQuote(QUOTES[qIdx][0], QUOTES[qIdx][1], false);
  let qTapCount = 0;
  let qTapAt = 0;
  let qHoldTimer = 0;
  let qHeld = false;
  const triggerEgg = () => {
    qTapCount = 0;
    const msg = 'Built with stubbornness & late-night patches';
    showQuote(msg, 'FolioOffice', true);
    window.__folioToast?.(`${msg} — FolioOffice`);
  };
  qNode.addEventListener('pointerdown', () => {
    qHeld = false;
    clearTimeout(qHoldTimer);
    qHoldTimer = setTimeout(() => { qHeld = true; triggerEgg(); }, 550);
  });
  qNode.addEventListener('pointerup', () => clearTimeout(qHoldTimer));
  qNode.addEventListener('pointercancel', () => clearTimeout(qHoldTimer));
  qNode.onclick = (e) => {
    e.stopPropagation();
    if (qHeld) { qHeld = false; return; }
    const now = Date.now();
    qTapCount = now - qTapAt < 1800 ? qTapCount + 1 : 1;
    qTapAt = now;
    if (qTapCount >= 5) return triggerEgg();
    qIdx = (qIdx + 1) % QUOTES.length;
    showQuote(QUOTES[qIdx][0], QUOTES[qIdx][1], true);
  };

  home.onclick = (e) => {
    const t = e.target.closest('button,.shade');
    if (!t) return;
    if (t.dataset.tab) {
      if (nav._skipClick && Date.now() - nav._skipClick < 250) return;
      home.classList.remove('on');
      return setTab(t.dataset.tab);
    }
    if (t.matches('.fab')) return home.classList.toggle('on');
    home.classList.remove('on');
    run[t.dataset.k]?.();
  };
  home.append(input);
  const findContinue = () => [...document.querySelectorAll('button,a')].find((e) => !home.contains(e) && !e.hidden && /continue editing/i.test(e.textContent));
  let added = false;
  let obs;
  const sync = () => { if (!added && findContinue()) {
    added = true;
    obs?.disconnect();
    home.querySelector('main').append(Object.assign(document.createElement('button'), { className: 'row', textContent: '↩ Continue editing', onclick: () => findContinue()?.click() }));
  } };
  document.body.append(home);

  const pill = home.querySelector('.pill');
  const pillTxt = pill.querySelector('.txt');
  const checkOnline = () => {
    let online = navigator.onLine;
    try { if (typeof window.Native?.isOnline === 'function') online = !!window.Native.isOnline(); } catch {}
    return online;
  };
  const setNetPill = (online) => {
    const isOn = !!online;
    pill.classList.toggle('online', isOn);
    pillTxt.textContent = isOn ? 'Online' : 'Offline';
  };
  window.__folioNet = setNetPill;
  const syncNet = () => setNetPill(checkOnline());
  syncNet();
  addEventListener('online', syncNet);
  addEventListener('offline', syncNet);
  addEventListener('focus', syncNet);
  document.addEventListener('visibilitychange', syncNet);
  sync();
  if (!added) {
    obs = new MutationObserver(sync);
    obs.observe(document.body, { childList: true, subtree: true, attributes: true });
  }

  setTimeout(() => {
    for (const u of [
      '/editor',
      '/editor.html',
      '/sdkjs/common/wasm/x2t/x2t.wasm.br',
      '/sdkjs/common/wasm/x2t/x2t.js',
      '/web-apps/apps/api/documents/api.js',
    ]) {
      fetch(u, { cache: 'force-cache', priority: 'low' }).catch(() => {});
    }
  }, 1500);

  // Silent background update check on launch when online.
  const badge = home.querySelector('.gear .badge');
  const banner = home.querySelector('.upd-banner');
  const bannerTitle = banner.querySelector('.upd-title');
  const bannerSub = banner.querySelector('.upd-sub');
  const bannerProg = banner.querySelector('.upd-prog');
  const bannerFill = bannerProg.querySelector('span');
  const bannerBtn = banner.querySelector('.upd-btn');
  const bannerClose = banner.querySelector('.upd-x');
  let bannerDismissed = false;
  bannerClose.onclick = (e) => { e.stopPropagation(); bannerDismissed = true; banner.hidden = true; };

  window.__folioApplyHomeUpdateState = (res) => {
    if (res?.status === 'update') {
      window.__folioLatestUpdate = res;
      badge.hidden = false;
      if (!bannerDismissed) {
        bannerTitle.textContent = `Update available: v${res.latest}`;
        bannerSub.textContent = `Current version: v${res.current || window.Native.appVersion?.() || '0.5.2'}`;
        banner.hidden = false;
      }
      const dlUrl = res.url || 'https://github.com/Shadow0004/FolioOffice/releases/latest';
      const fileName = `FolioOffice-v${res.latest}.apk`;
      bannerBtn.onclick = (e) => {
        e.stopPropagation();
        window.__folioStartUpdateDownload?.(dlUrl, fileName);
      };
    } else if (res?.status === 'latest') {
      window.__folioLatestUpdate = res;
      badge.hidden = true;
      banner.hidden = true;
    }
  };

  window.__folioApplyBannerProgress = (pct, state, msg) => {
    if (banner.hidden && bannerDismissed) return;
    if (state === 'downloading') {
      banner.hidden = false;
      bannerBtn.disabled = true;
      bannerProg.hidden = false;
      if (pct >= 0) {
        bannerProg.classList.remove('indet');
        bannerFill.style.width = `${Math.max(4, pct)}%`;
      } else {
        bannerProg.classList.add('indet');
        bannerFill.style.width = '45%';
      }
      bannerSub.textContent = msg || 'Downloading update…';
    } else if (state === 'ready' || state === 'installed' || state === 'permission') {
      bannerBtn.disabled = false;
      bannerProg.hidden = true;
      bannerSub.textContent = msg || 'Installer ready';
    } else if (state === 'error') {
      bannerBtn.disabled = false;
      bannerProg.hidden = true;
      bannerSub.textContent = msg || 'Update download failed';
    }
  };

  setTimeout(() => {
    if (checkOnline() && window.Native?.checkUpdate && !window.__folioUpdate) {
      window.__folioUpdate = (res) => window.__folioApplyHomeUpdateState?.(res);
      window.Native.checkUpdate();
    }
  }, 450);
});

// Saved documents page: hide the website header and footer.
addEventListener('DOMContentLoaded', () => {
  if (location.pathname.startsWith('/history'))
    document.head.insertAdjacentHTML('beforeend', '<style>header.bar,footer.foot{display:none!important}main{padding-top:24px}</style>');
});

// Folio controls: theme-aware sheets, deduped Recent, in-app updater, Save/Save As, live-sync Type box.
addEventListener('DOMContentLoaded', () => {
  if (!window.Native) return;
  const el = (tag, props, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    if (kids.length) node.append(...kids);
    return node;
  };

  const uiStyle = el('style', { id: 'folio-ui-vars' });
  document.head.append(uiStyle);
  const refreshUiTheme = (modeOverride) => {
    const mode = modeOverride || window.Native.getThemeMode?.() || localStorage.getItem('folio_theme') || 'system';
    const sysDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
    let dyn = null;
    if (mode === 'dynamic') {
      try { dyn = JSON.parse(window.Native.getDynamicColors?.() || '{}'); } catch {}
      if (!dyn?.bg) dyn = null;
    }
    const dark = dyn ? !!dyn.dark : (mode === 'dark' ? true : mode === 'light' ? false : sysDark);
    const accent = dyn?.primary || window.Native.accent?.() || '#6750a4';
    const onPri = dyn?.onPrimary || (dark ? '#15131c' : '#ffffff');
    const sheetBg = dyn?.surface || (dark ? '#1b1a22' : '#ffffff');
    const sheetFg = dyn?.text || (dark ? '#ffffff' : '#15131c');
    const sheetCard = dyn?.surface2 || (dark ? '#ffffff14' : '#0000000b');
    const sheetBorder = dyn?.border || (dark ? '#ffffff1f' : '#00000018');
    const barBg = dyn?.surface || (dark ? '#1b1a22f2' : '#fffffff2');
    const barFg = dyn?.text || (dark ? '#ffffff' : '#15131c');
    const barBorder = dyn?.border || (dark ? '#ffffff1f' : '#00000018');
    const muted = dyn?.muted || (dark ? '#9ca3af' : '#6b7280');
    uiStyle.textContent = `:root{--fx-accent:${accent};--fx-on-pri:${onPri};--fx-bg:${sheetBg};--fx-fg:${sheetFg};--fx-card:${sheetCard};--fx-border:${sheetBorder};--fx-bar-bg:${barBg};--fx-bar-fg:${barFg};--fx-bar-border:${barBorder};--surface:${sheetBg};--surface2:${sheetCard};--text:${sheetFg};--muted:${muted};--border:${sheetBorder};--primary:${accent}}`;
  };
  window.__folioRefreshUiTheme = refreshUiTheme;
  window.__folioThemeRefresh = () => {
    refreshUiTheme();
    window.__folioApplyHomeTheme?.();
    window.__folioRefreshIframeTheme?.();
  };
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => window.__folioThemeRefresh?.());
  } catch {}
  refreshUiTheme();

  document.head.append(el('style', { textContent: `
  .fx-bar{position:fixed;left:0;right:0;bottom:14px;margin-inline:auto;width:fit-content;z-index:2147483644;display:flex;align-items:center;gap:3px;padding:5px;border-radius:32px;background:var(--fx-bar-bg);border:1px solid var(--fx-bar-border);color:var(--fx-bar-fg);box-shadow:0 12px 32px #0006;max-width:calc((100vw - 16px) / var(--fx-z,1));overflow-x:auto;scrollbar-width:none;-ms-overflow-style:none;zoom:var(--fx-z,1)}
  .fx-bar::-webkit-scrollbar{display:none}
  .fx-bar button{flex:none;min-width:36px;height:42px;padding:0 6px;border:0;border-radius:21px;background:none;color:var(--fx-bar-fg);font:600 17px system-ui;transition:transform .12s,background .12s}
  .fx-bar button:active{transform:scale(.94);background:var(--fx-card)}
  .fx-bar .main{background:var(--fx-accent);color:var(--fx-on-pri);padding:0 13px;font-size:13.5px;white-space:nowrap}
  .fx-scrim{position:fixed;inset:0;z-index:2147483647;background:#0009;display:flex;align-items:flex-end;justify-content:center;pointer-events:auto;animation:fxFade .18s both}
  .fx-sheet{position:relative;width:100%;max-height:85vh;overflow-y:auto;padding:18px 16px calc(28px + env(safe-area-inset-bottom));border-radius:28px 28px 0 0;background:var(--fx-bg);color:var(--fx-fg);border-top:1px solid var(--fx-border);box-shadow:0 -10px 40px #0007;font:15px system-ui;zoom:var(--fx-z,1)}
  .fx-sheet .fx-rich{box-sizing:border-box;width:100%;min-height:112px;max-height:220px;overflow:auto;border:1px solid var(--fx-border);border-radius:18px;padding:14px;background:var(--fx-card);color:var(--fx-fg);font:16px/1.45 system-ui;outline:none}
  .fx-sheet .fx-rich:focus{border-color:var(--fx-accent)}
  .fx-sheet .fx-rich:empty::before{content:attr(data-placeholder);opacity:.5;pointer-events:none}
  .fx-sheet .fx-fmt{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px}
  .fx-sheet .fx-fmt button{min-width:40px;height:38px;margin:0;padding:0 10px;border-radius:12px;font-size:15px}
  .fx-sheet .fx-fmt button.on{background:var(--fx-accent);color:var(--fx-on-pri)}
  .fx-sheet .fx-sz{display:inline-flex;align-items:center;border-radius:12px;background:var(--fx-card);border:1px solid var(--fx-border);overflow:hidden}
  .fx-sheet .fx-sz button{min-width:32px;height:36px;margin:0;padding:0 8px;border-radius:0;background:none;font-size:15px}
  .fx-sheet .fx-sz span{min-width:38px;text-align:center;font-size:12.5px;font-weight:700}
  .fx-sheet .fx-font{height:38px;border:1px solid var(--fx-border);border-radius:12px;padding:0 10px;background:var(--fx-card);color:var(--fx-fg);font:600 13px system-ui;outline:none}
  .fx-sheet button{border:0;border-radius:18px;padding:12px 16px;margin:8px 8px 0 0;background:var(--fx-card);color:var(--fx-fg);font:600 14px system-ui}
  .fx-sheet button:disabled{opacity:.5}
  .fx-sheet .sub{margin:4px 0 14px;opacity:.7;font-size:13px}
  .fx-sheet .lbl{margin:12px 0 8px;opacity:.75;font-size:12px;font-weight:600;letter-spacing:.03em;text-transform:uppercase}
  .fx-sheet .seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:5px;padding:4px;border-radius:18px;background:var(--fx-card);border:1px solid var(--fx-border);margin-bottom:14px}
  .fx-sheet .seg button{margin:0;padding:10px 4px;border-radius:14px;background:none;font-size:12.5px;font-weight:600;color:var(--fx-fg);opacity:.72}
  .fx-sheet .seg button.on{background:var(--fx-accent);color:var(--fx-on-pri);opacity:1}
  .fx-sheet .stat{margin:12px 0 6px;font-size:14px}
  .fx-sheet .act{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
  .fx-sheet .act button{margin:0}
  .fx-sheet .act-col{display:flex;flex-direction:column;gap:8px;margin-top:14px}
  .fx-sheet .act-col button{width:100%;margin:0;padding:13px 16px;text-align:center}
  .fx-sheet .act-col button.danger{background:#ef444424;color:#ef4444}
  .fx-sheet .pri{background:var(--fx-accent);color:var(--fx-on-pri)}
  .fx-prog{position:relative;height:4px;border-radius:99px;overflow:hidden;background:color-mix(in srgb,var(--fx-accent) 22%,transparent);pointer-events:none}
  .fx-prog .fill{position:absolute;inset:0 auto 0 0;width:45%;border-radius:99px;background:var(--fx-accent);transition:width .16s ease}
  .fx-prog.indet .fill{width:45%;animation:fxSlide 1.25s cubic-bezier(.4,0,.2,1) infinite}
  .fx-prog.top{position:fixed;left:0;right:0;top:0;z-index:2147483647;transition:opacity .3s ease;zoom:var(--fx-z,1)}
  .fx-prog.out{opacity:0}
  .fx-toast{position:fixed;left:0;right:0;bottom:74px;margin-inline:auto;width:fit-content;max-width:calc((100vw - 24px) / var(--fx-z,1));z-index:2147483647;padding:10px 18px;border-radius:99px;background:var(--fx-bg);color:var(--fx-fg);border:1px solid var(--fx-border);box-shadow:0 8px 24px #0006;font:600 13.5px system-ui;white-space:nowrap;animation:fxFade .18s both;zoom:var(--fx-z,1)}
  @keyframes fxFade{from{opacity:0}}
  @keyframes fxSlide{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}` }));

  let sheet, scrim, onScrim;
  let sheetKind = '';
  let activeSheetProgress = null;
  const close = () => {
    sheet?.remove();
    scrim?.remove();
    sheet = scrim = onScrim = null;
    sheetKind = '';
    activeSheetProgress = null;
  };
  const show = (kindName, ...nodes) => {
    close();
    sheetKind = kindName || '';
    scrim = el('div', {
      className: 'fx-scrim',
      onclick: (e) => { if (e.target === scrim) (onScrim ? onScrim() : close()); },
    });
    sheet = el('div', { className: 'fx-sheet', onclick: (e) => e.stopPropagation() });
    sheet.append(...nodes);
    scrim.append(sheet);
    document.body.append(scrim);
  };
  window.__folioSheetOpen = () => !!sheet;
  window.__folioSheet = { show, close, el, setOnScrim: (fn) => { onScrim = fn; } };

  let toastTimer = 0;
  let toastNode = null;
  const showToast = (msg) => {
    clearTimeout(toastTimer);
    toastNode?.remove();
    toastNode = el('div', { className: 'fx-toast', textContent: msg });
    document.body.append(toastNode);
    toastTimer = setTimeout(() => { toastNode?.remove(); toastNode = null; }, 2600);
  };
  window.__folioToast = showToast;

  window.__folioBack = () => {
    if (sheet) { close(); return true; }
    const f = document.getElementById('folio');
    if (f?.classList.contains('on')) { f.classList.remove('on'); return true; }
    if (f?.classList.contains('recent')) { f._setTab?.('home'); return true; }
    return false;
  };

  const fmtTime = (ms) => {
    if (!ms) return '';
    const dt = new Date(ms);
    const now = new Date();
    const time = dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    if (dt.toDateString() === now.toDateString()) return `Today, ${time}`;
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (dt.toDateString() === yest.toDateString()) return `Yesterday, ${time}`;
    return `${dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${time}`;
  };

  const pruneHistoryIds = (ids) => new Promise((resolve) => {
    if (!ids?.length) return resolve();
    try {
      const req = indexedDB.open('document-history');
      req.onerror = () => resolve();
      req.onsuccess = () => {
        const db = req.result;
        const stores = ['docs', 'blobs', 'handles'].filter((s) => db.objectStoreNames.contains(s));
        if (!stores.length) { db.close(); return resolve(); }
        try {
          const tx = db.transaction(stores, 'readwrite');
          const idSet = new Set(ids);
          if (stores.includes('docs')) {
            const ds = tx.objectStore('docs');
            for (const id of idSet) ds.delete(id);
          }
          if (stores.includes('handles')) {
            const hs = tx.objectStore('handles');
            for (const id of idSet) hs.delete(id);
          }
          if (stores.includes('blobs')) {
            const bs = tx.objectStore('blobs');
            if (bs.indexNames.contains('by_docId')) {
              const idx = bs.index('by_docId');
              for (const id of idSet) {
                const kr = idx.getAllKeys(IDBKeyRange.only(id));
                kr.onsuccess = () => { for (const k of kr.result || []) bs.delete(k); };
              }
            }
          }
          tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); resolve(); };
        } catch { db.close(); resolve(); }
      };
    } catch { resolve(); }
  });

  const fmtBytes = (b) => {
    const n = Number(b);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 102400) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1048576) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1048576).toFixed(1)} MB`;
  };

  const payloadBytes = (snap) => {
    if (!snap) return 0;
    if (Number(snap.byteLength) > 0) return Number(snap.byteLength);
    const b = snap.bytes;
    if (!b) return 0;
    if (typeof b.size === 'number' && b.size > 0) return b.size;
    if (typeof b.byteLength === 'number' && b.byteLength > 0) return b.byteLength;
    if (typeof b === 'string') return Math.floor(b.length * 0.75);
    return 0;
  };

  // Recent files: deduplicated by normalized filename, newest first, with timestamps, file sizes, and format chips.
  const recent = async () => {
    const pdfs = await window.__folioPdfs();
    const list = document.querySelector('#folio .fx-recent .fx-list');
    if (!list) return;
    const render = (...nodes) => { list.replaceChildren(...nodes); };
    const none = () => render(el('p', { className: 'empty', textContent: 'No recent files yet.' }));
    const req = indexedDB.open('document-history');
    req.onupgradeneeded = () => req.transaction.abort();
    const pdfOnly = () => (pdfs.length ? render(...pdfs.map((d) => el('button', { className: 'row rec-row', onclick: () => window.__folioOpenPdf(d.file) },
      el('span', { className: 'rec-info' }, el('b', { textContent: d.title })), el('span', { className: 'rec-badge rec-pdf', textContent: 'PDF' })))) : none());
    req.onerror = pdfOnly;
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('docs')) { db.close(); return pdfOnly(); }
      const stores = db.objectStoreNames.contains('blobs') ? ['docs', 'blobs'] : ['docs'];
      const tx = db.transaction(stores, 'readonly');
      const docsStore = tx.objectStore('docs');
      const blobsStore = stores.includes('blobs') ? tx.objectStore('blobs') : null;
      const all = docsStore.getAll();
      all.onerror = () => { db.close(); none(); };
      all.onsuccess = async () => {
        const docs = [...(all.result || []), ...pdfs];
        if (!docs.length) { db.close(); return none(); }
        const tsOf = (d) => Math.max(Number(d.updatedAt) || 0, Number(d.lastOpenedAt) || 0, Number(d.createdAt) || 0);
        const sorted = [...docs].sort((x, y) => tsOf(y) - tsOf(x));
        const kept = [];
        const dupMap = new Map();
        const byNorm = new Map();
        for (const d of sorted) {
          const norm = String(d.title || d.id || '').trim().toLowerCase();
          if (!byNorm.has(norm)) {
            byNorm.set(norm, d);
            kept.push(d);
            dupMap.set(norm, []);
          } else {
            dupMap.get(norm).push(d.id);
          }
        }
        const sizes = new Map();
        if (blobsStore && blobsStore.indexNames.contains('by_docId')) {
          const byDocIdx = blobsStore.index('by_docId');
          await Promise.all(kept.map((d) => new Promise((res) => {
            if (Number(d.size) > 0) { sizes.set(d.id, Number(d.size)); return res(); }
            try {
              const cr = byDocIdx.openCursor(IDBKeyRange.only(d.id), 'prev');
              cr.onsuccess = () => {
                const sz = payloadBytes(cr.result?.value);
                if (sz > 0) sizes.set(d.id, sz);
                res();
              };
              cr.onerror = () => res();
            } catch { res(); }
          })));
        }
        db.close();
        const rows = kept.map((d) => {
          const title = d.title || 'Untitled';
          const ext = String(d.ext || title.split('.').pop() || 'doc').replace(/^\./, '').toUpperCase();
          const ts = tsOf(d);
          const timeTxt = fmtTime(ts);
          const sizeTxt = fmtBytes(sizes.get(d.id) || Number(d.size) || 0);
          const subTxt = sizeTxt ? (timeTxt ? `${timeTxt} · ${sizeTxt}` : sizeTxt) : timeTxt;
          const norm = String(title).trim().toLowerCase();
          const btn = el('button', { className: 'row rec-row' },
            el('span', { className: 'rec-info' },
              el('b', { textContent: title }),
              el('small', { textContent: subTxt }),
            ),
            el('span', { className: `rec-badge rec-${ext.toLowerCase()}`, textContent: ext }),
          );
          btn.onclick = async () => {
            if (d.file) return window.__folioOpenPdf(d.file);
            const dups = dupMap.get(norm) || [];
            if (dups.length) await Promise.race([pruneHistoryIds(dups), new Promise((r) => setTimeout(r, 150))]);
            location.href = '/editor?locale=en&saved=' + encodeURIComponent(d.id);
          };
          return btn;
        });
        render(...rows);
      };
    };
  };
  document.getElementById('folio')?.addEventListener('folio:recent', recent);

  window.__folioStartUpdateDownload = (url, fileName) => {
    if (window.Native.downloadAndInstallUpdate) {
      window.Native.downloadAndInstallUpdate(url, fileName);
    } else {
      window.Native.openUrl?.(url);
    }
  };
  window.__folioUpdateProgress = (pct, state, msg) => {
    window.__folioApplyBannerProgress?.(pct, state, msg);
    activeSheetProgress?.(pct, state, msg);
  };

  const settings = () => {
    const ver = window.Native.appVersion?.() || '0.5.2';
    const curTheme = window.Native.getThemeMode?.() || localStorage.getItem('folio_theme') || 'system';
    const seg = el('div', { className: 'seg' });
    const themeBtns = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark'], ['dynamic', 'Dynamic']].map(([mode, label]) => {
      const btn = el('button', { textContent: label, className: curTheme === mode ? 'on' : '' });
      btn.onclick = () => {
        themeBtns.forEach((b) => b.classList.remove('on'));
        btn.classList.add('on');
        try { localStorage.setItem('folio_theme', mode); } catch {}
        window.Native.setThemeMode?.(mode);
        refreshUiTheme(mode);
        window.__folioApplyHomeTheme?.(mode);
        window.__folioRefreshIframeTheme?.();
      };
      seg.append(btn);
      return btn;
    });

    const stat = el('p', { className: 'stat', textContent: 'Checking for updates…' });
    const fill = el('span', { className: 'fill' });
    const prog = el('div', { className: 'fx-prog indet' }, fill);
    const checkBtn = el('button', { textContent: 'Check for updates' });
    const dlBtn = el('button', { className: 'pri', hidden: true, textContent: 'Download & Install' });
    const closeBtn = el('button', { textContent: 'Close', onclick: close });
    const act = el('div', { className: 'act' }, checkBtn, dlBtn, closeBtn);
    const autoSeg = el('div', { className: 'seg' });
    [['0', 'Manual'], ['1', 'Automatic']].forEach(([v, label]) => {
      const b = el('button', { textContent: label, className: (window.__folioAuto() ? '1' : '0') === v ? 'on' : '' });
      b.onclick = () => {
        try { localStorage.setItem('folio_auto_type', v); } catch {}
        autoSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      };
      autoSeg.append(b);
    });
    setTimeout(() => [seg, autoSeg].forEach(window.__folioSlide));
    show('settings',
      el('b', { textContent: `FolioOffice v${ver}` }),
      el('p', { className: 'sub', textContent: 'Editor runs 100% offline' }),
      el('div', { className: 'lbl', textContent: 'Personalization · Appearance' }),
      seg,
      el('div', { className: 'lbl', textContent: 'Type box opening' }),
      autoSeg,
      prog,
      stat,
      act,
    );

    activeSheetProgress = (pct, state, msg) => {
      if (!sheet || sheetKind !== 'settings') return;
      if (state === 'downloading') {
        prog.hidden = false;
        dlBtn.disabled = true;
        checkBtn.disabled = true;
        if (pct >= 0) {
          prog.classList.remove('indet');
          fill.style.width = `${Math.max(4, pct)}%`;
        } else {
          prog.classList.add('indet');
          fill.style.width = '45%';
        }
        stat.textContent = msg || 'Downloading update…';
      } else {
        prog.hidden = true;
        dlBtn.disabled = false;
        checkBtn.disabled = false;
        stat.textContent = msg || stat.textContent;
      }
    };

    const renderRes = (res) => {
      window.__folioApplyHomeUpdateState?.(res);
      if (!sheet || sheetKind !== 'settings') return;
      prog.hidden = true;
      checkBtn.disabled = false;
      if (res?.status === 'update') {
        const url = res.url || 'https://github.com/Shadow0004/FolioOffice/releases/latest';
        const fileName = `FolioOffice-v${res.latest}.apk`;
        stat.textContent = `Update available: v${res.latest}`;
        dlBtn.textContent = `Download & Install v${res.latest}`;
        dlBtn.onclick = () => window.__folioStartUpdateDownload(url, fileName);
        dlBtn.hidden = false;
      } else if (res?.status === 'latest') {
        stat.textContent = "You're up to date";
        dlBtn.hidden = true;
      } else {
        stat.textContent = res?.error ? `Could not check for updates (${res.error})` : 'Could not check for updates';
      }
    };

    const runCheck = () => {
      if (!sheet) return;
      prog.hidden = false;
      prog.classList.add('indet');
      fill.style.width = '45%';
      dlBtn.hidden = true;
      checkBtn.disabled = true;
      stat.textContent = 'Checking for updates…';
      window.__folioUpdate = renderRes;
      if (window.Native.checkUpdate) window.Native.checkUpdate();
      else renderRes({ status: 'error', error: 'Unavailable' });
    };
    checkBtn.onclick = runCheck;
    if (window.__folioLatestUpdate) renderRes(window.__folioLatestUpdate);
    else runCheck();
  };

  addEventListener('click', (e) => {
    if (e.target.closest?.('#folio [data-k="settings"]')) { e.stopPropagation(); settings(); }
  }, true);

  if (!location.pathname.startsWith('/editor')) return;

  const prog = el('div', { className: 'fx-prog top indet' }, el('span', { className: 'fill' }));
  document.body.append(prog);
  const find = (win = window) => {
    try {
      const api = win.Asc?.editor || win.editor;
      if (api?.asc_enterText) return api;
      for (const f of win.document.querySelectorAll('iframe')) { const found = find(f.contentWindow); if (found) return found; }
    } catch {}
  };
  let progDone = false;
  const hideProg = () => {
    if (progDone) return;
    progDone = true;
    clearInterval(progPoll);
    clearTimeout(progGuard);
    prog.classList.add('out');
    setTimeout(() => prog.remove(), 320);
  };
  const progPoll = setInterval(() => { if (find()) hideProg(); }, 250);
  const progGuard = setTimeout(hideProg, 25000);
  if (find()) hideProg();

  const insideEditor = (name, win = window) => {
    try {
      if ((win.location?.pathname || '').includes(name)) return true;
      for (const f of win.document.querySelectorAll('iframe')) {
        if (insideEditor(name, f.contentWindow)) return true;
      }
    } catch {}
    return false;
  };

  const kind = () => {
    if (insideEditor('pdfeditor')) return 'pdf';
    if (insideEditor('presentationeditor')) return 'presentation';
    if (insideEditor('spreadsheeteditor')) return 'spreadsheet';
    return 'document';
  };

  const docDisplayName = (fallback) => {
    try {
      const frame = document.querySelector('iframe[name="frameEditor"]');
      const fTitle = frame?.contentDocument?.title?.replace(/\s+-\s+(Document|Spreadsheet|Presentation|ONLYOFFICE).*$/i, '')?.trim();
      if (fTitle && fTitle !== 'Document Editor') return fTitle;
    } catch {}
    return fallback || 'Untitled';
  };

  const upsertHistoryFromStream = async (fileName, buffer, markDiskSaved = true) => {
    try {
      const bytes = new Uint8Array(buffer);
      const req = indexedDB.open('document-history', 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('docs')) {
          const ds = db.createObjectStore('docs', { keyPath: 'id' });
          ds.createIndex('by_updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('blobs')) {
          const bs = db.createObjectStore('blobs', { keyPath: ['docId', 'rev'] });
          bs.createIndex('by_docId', 'docId');
        }
        const bs = req.transaction.objectStore('blobs');
        if (!bs.indexNames.contains('by_docId_rev_byteLength')) {
          bs.createIndex('by_docId_rev_byteLength', ['docId', 'rev', 'byteLength']);
        }
        if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles', { keyPath: 'docId' });
      };
      req.onsuccess = () => {
        const db = req.result;
        const stores = ['docs', 'blobs'].filter((s) => db.objectStoreNames.contains(s));
        if (stores.length < 2) { db.close(); return; }
        const url = new URL(location.href);
        const paramId = url.searchParams.get('saved');
        const title = (fileName || 'Untitled').trim() || 'Untitled';
        const titleLower = title.toLowerCase();
        const ext = (/\.([a-z0-9]+)$/i.exec(title)?.[1] || 'docx').toLowerCase();
        const tx = db.transaction(stores, 'readwrite');
        const docsStore = tx.objectStore('docs');
        const blobsStore = tx.objectStore('blobs');
        const allReq = docsStore.getAll();
        allReq.onsuccess = () => {
          const allDocs = allReq.result || [];
          let existing = paramId ? allDocs.find((d) => d.id === paramId) : allDocs.find((d) => (d.titleLower || String(d.title || '').toLowerCase()) === titleLower);
          const now = Date.now();
          const id = existing?.id || paramId || (crypto.randomUUID?.() || `doc-${now.toString(36)}`);
          const rev = existing ? (existing.nextRev || 0) : 0;
          const nextDoc = existing ? {
            ...existing,
            title,
            titleLower,
            ext,
            size: bytes.byteLength,
            totalBytes: (existing.totalBytes || 0) + bytes.byteLength,
            updatedAt: now,
            lastOpenedAt: now,
            ...(markDiskSaved ? { savedToDiskAt: now } : {}),
            revCount: (existing.revCount || 0) + 1,
            nextRev: rev + 1,
          } : {
            id,
            title,
            titleLower,
            ext,
            origin: url.searchParams.get('new') ? 'new' : 'local',
            size: bytes.byteLength,
            totalBytes: bytes.byteLength,
            createdAt: now,
            updatedAt: now,
            lastOpenedAt: now,
            ...(markDiskSaved ? { savedToDiskAt: now } : {}),
            revCount: 1,
            nextRev: 1,
          };
          blobsStore.put({ docId: id, rev, savedAt: now, bytes, byteLength: bytes.byteLength });
          docsStore.put(nextDoc);
          if (!paramId) {
            url.searchParams.set('saved', id);
            url.searchParams.delete('open');
            try { history.replaceState(null, '', url); } catch {}
          }
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => db.close();
      };
    } catch {}
  };

  let lastStreamAt = 0;
  let lastExplicitSaveAt = 0;
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || data.type !== 'onlyoffice-file-stream' || !(data.buffer instanceof ArrayBuffer)) return;
    lastStreamAt = Date.now();
    window.__folioLastStreamAt = lastStreamAt;
    const isManual = lastStreamAt < (window.__folioManualSaveUntil || 0);
    if (!isManual) window.__folioSuppressDownloadUntil = lastStreamAt + 5000;
    const savedName = data.fileName || docDisplayName('document.' + (data.fileType || 'docx'));
    void upsertHistoryFromStream(savedName, data.buffer, isManual);
    if (isManual && Date.now() - lastExplicitSaveAt < 10000) {
      showToast('Saved ' + savedName);
    }
  });

  const triggerManualSave = () => {
    window.__folioManualSaveUntil = Date.now() + 15000;
    const api = find();
    api?.asc_closeCellEditor?.();
    lastExplicitSaveAt = Date.now();
    const startedAt = lastExplicitSaveAt;
    setTimeout(() => {
      if (lastStreamAt >= startedAt) return;
      (find() || api)?.asc_Save?.();
    }, 85);
  };

  const call = (...names) => {
    const api = find();
    const name = api && names.find((n) => typeof api[n] === 'function');
    if (name) api[name]();
  };
  const state = {};
  const mark = (word, cell) => () => {
    const api = find();
    if (!api) return;
    state[word] = !state[word];
    (api[cell] || api[word])?.call(api, state[word]);
  };

  const current = (api) => {
    try {
      const type = kind();
      if (type === 'spreadsheet') return api.asc_getCellInfo?.()?.asc_getText?.() || '';
      if (type === 'presentation') api.asc_EditSelectAll?.();
      return api.asc_GetSelectedText?.() || '';
    } catch { return ''; }
  };

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cleanHtml = (root) => {
    const walk = (node) => {
      if (node.nodeType === 3) return esc(node.nodeValue || '');
      if (node.nodeType !== 1) return '';
      const tag = node.localName;
      if (tag === 'br') return '<br>';
      let inner = [...node.childNodes].map(walk).join('');
      if (tag === 'b' || tag === 'strong') return `<b>${inner}</b>`;
      if (tag === 'i' || tag === 'em') return `<i>${inner}</i>`;
      if (tag === 'u') return `<u>${inner}</u>`;
      if (tag === 'font') {
        const s = [];
        const face = node.getAttribute('face');
        if (face) s.push(`font-family:${esc(face)}`);
        if (node.style?.fontSize) s.push(`font-size:${esc(node.style.fontSize)}`);
        if (node.style?.fontFamily) s.push(`font-family:${esc(node.style.fontFamily)}`);
        return s.length ? `<span style="${s.join(';')}">${inner}</span>` : inner;
      }
      if (tag === 'span' && node.style) {
        const st = node.style;
        if (st.textDecorationLine?.includes('underline') || st.textDecoration?.includes('underline')) inner = `<u>${inner}</u>`;
        if (st.fontStyle === 'italic') inner = `<i>${inner}</i>`;
        if (st.fontWeight === 'bold' || parseInt(st.fontWeight, 10) >= 600) inner = `<b>${inner}</b>`;
        const extra = [];
        if (st.fontFamily) extra.push(`font-family:${esc(st.fontFamily)}`);
        if (st.fontSize) extra.push(`font-size:${esc(st.fontSize)}`);
        if (extra.length) inner = `<span style="${extra.join(';')}">${inner}</span>`;
      }
      if (tag === 'div' || tag === 'p') return `\n${inner.replace(/<br>$/, '')}`;
      return inner;
    };
    return [...root.childNodes].map(walk).join('').replace(/^\n/, '').replace(/\n/g, '<br>');
  };

  const insertPlain = (api, text) => {
    if (api.pluginMethod_PasteText) api.pluginMethod_PasteText(text);
    else api.asc_enterText([...text].map((c) => c.codePointAt(0)));
  };

  const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
  const FONTS = [
    ['Sans', 'Roboto'],
    ['Serif', 'Georgia'],
    ['Calibri', 'Calibri'],
    ['Arial', 'Arial'],
    ['Times New Roman', 'Times New Roman'],
    ['Mono', 'Courier New'],
  ];

  const applyFontFamily = (api, family) => {
    if (!api || !family) return;
    try {
      if (kind() === 'spreadsheet') api.asc_setCellFontName?.(family);
      else api.put_TextPrFontName?.(family);
    } catch {}
  };

  const applyFontSize = (api, pt) => {
    if (!api || !pt) return;
    try {
      if (kind() === 'spreadsheet') api.asc_setCellFontSize?.(pt);
      else api.put_TextPrFontSize?.(pt);
    } catch {}
  };

  const applyMarkStates = (api, states) => {
    if (!api) return;
    const isSse = kind() === 'spreadsheet';
    try {
      if (states.bold !== undefined) (isSse ? api.asc_setCellBold : api.put_TextPrBold)?.call(api, states.bold);
      if (states.italic !== undefined) (isSse ? api.asc_setCellItalic : api.put_TextPrItalic)?.call(api, states.italic);
      if (states.underline !== undefined) (isSse ? api.asc_setCellUnderline : api.put_TextPrUnderline)?.call(api, states.underline);
    } catch {}
  };

  let userPinched = false;
  let autoZoomDone = false;
  const triggerAutoZoom = (api) => {
    if (!api || userPinched || autoZoomDone) return;
    autoZoomDone = true;
    try {
      const k = kind();
      if (k === 'spreadsheet') {
        const z = api.asc_getZoom?.();
        if (typeof z !== 'number' || z < 1.15) api.asc_setZoom?.(1.25);
      } else {
        api.zoomFitToWidth?.();
      }
    } catch {}
  };

  let lastTypeClosedAt = 0;
  const compose = () => {
    if (kind() !== 'spreadsheet' && kind() !== 'pdf') return window.__folioType?.(find(), kind());
    if (sheetKind === 'type') return;
    const api = find();
    if (!api) return;
    const type = kind();
    if (type === 'pdf') return;
    if (type === 'spreadsheet') return window.__folioGrid?.(api, true);
    triggerAutoZoom(api);

    const old = current(api);
    let initialPt = 12;
    let initialFont = '';
    try {
      const tp = api.get_TextProps?.()?.get_TextPr?.();
      const fp = type === 'spreadsheet' ? api.asc_getFontSize?.() : tp?.get_FontSize?.();
      if (typeof fp === 'number' && fp >= 6) initialPt = Math.round(fp);
      const ff = type === 'spreadsheet' ? api.asc_getFontName?.() : tp?.get_FontFamily?.()?.get_Name?.();
      if (ff) initialFont = String(ff);
    } catch {}

    let curPt = initialPt;
    let curFont = initialFont;

    const box = el('div', { className: 'fx-rich', contentEditable: 'true', role: 'textbox', spellcheck: true });
    box.setAttribute('aria-multiline', 'true');
    box.setAttribute('autocorrect', 'on');
    box.setAttribute('autocapitalize', 'sentences');
    box.dataset.placeholder = type === 'presentation' ? 'Tap slide text or start typing…' : type === 'spreadsheet' ? 'Enter cell value or =formula…' : 'Type text here (live syncs)…';
    box.style.fontSize = Math.min(24, Math.max(13, curPt + 3)) + 'px';
    if (curFont) box.style.fontFamily = curFont;
    if (old) box.textContent = old;

    const refocusBox = () => {
      if (!sheet || sheetKind !== 'type' || !box.isConnected) return;
      if (document.activeElement !== box) {
        try { box.focus({ preventScroll: true }); } catch { box.focus(); }
      }
    };

    const fmtRow = el('div', { className: 'fx-fmt' });
    const fmtBtns = [['bold', '<b>B</b>', 'Bold'], ['italic', '<i>I</i>', 'Italic'], ['underline', '<u>U</u>', 'Underline']].map(([cmd, html, label]) => {
      const b = el('button', { innerHTML: html, type: 'button' });
      b.setAttribute('aria-label', label);
      b.onpointerdown = (e) => e.preventDefault();
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => {
        refocusBox();
        document.execCommand(cmd, false);
        syncFmt();
        const activeApi = find() || api;
        const on = (() => { try { return document.queryCommandState(cmd); } catch { return false; } })();
        applyMarkStates(activeApi, { [cmd]: on });
        refocusBox();
      };
      fmtRow.append(b);
      return [cmd, b];
    });

    const szLabel = el('span', { textContent: `${curPt}pt` });
    const stepSize = (dir) => {
      const idx = FONT_SIZES.findIndex((x) => x >= curPt);
      const baseIdx = idx === -1 ? FONT_SIZES.length - 1 : idx;
      const nextIdx = Math.max(0, Math.min(FONT_SIZES.length - 1, baseIdx + dir));
      curPt = FONT_SIZES[nextIdx];
      szLabel.textContent = `${curPt}pt`;
      box.style.fontSize = Math.min(24, Math.max(13, curPt + 3)) + 'px';
      applyFontSize(find() || api, curPt);
      refocusBox();
    };
    const szMinus = el('button', { type: 'button', textContent: '−', 'aria-label': 'Decrease font size' });
    const szPlus = el('button', { type: 'button', textContent: '+', 'aria-label': 'Increase font size' });
    szMinus.onpointerdown = szPlus.onpointerdown = (e) => e.preventDefault();
    szMinus.onclick = () => stepSize(-1);
    szPlus.onclick = () => stepSize(1);
    fmtRow.append(el('div', { className: 'fx-sz' }, szMinus, szLabel, szPlus));

    const fontSel = el('select', { className: 'fx-font', 'aria-label': 'Font family' });
    fontSel.append(el('option', { value: '', textContent: 'Font' }));
    for (const [label, family] of FONTS) {
      fontSel.append(el('option', { value: family, textContent: label, selected: curFont.toLowerCase() === family.toLowerCase() }));
    }
    fontSel.onchange = () => {
      curFont = fontSel.value;
      box.style.fontFamily = curFont || '';
      if (curFont) applyFontFamily(find() || api, curFont);
      setTimeout(refocusBox, 30);
    };
    fmtRow.append(fontSel);

    const syncFmt = () => {
      for (const [cmd, b] of fmtBtns) {
        let on = false;
        try { on = document.queryCommandState(cmd); } catch {}
        b.classList.toggle('on', on);
      }
    };
    box.onkeyup = box.onmouseup = syncFmt;

    let syncedText = old || '';
    let replacedInitial = !old;
    let wordSyncOps = 0;
    let ssePushed = false;
    let syncTimer = 0;

    const applyFontAndMarks = (activeApi) => {
      if (curFont) applyFontFamily(activeApi, curFont);
      if (curPt !== initialPt) applyFontSize(activeApi, curPt);
      const states = {};
      for (const [cmd] of fmtBtns) {
        try { states[cmd] = document.queryCommandState(cmd); } catch {}
      }
      applyMarkStates(activeApi, states);
    };

    const syncNow = (isFinal = false) => {
      clearTimeout(syncTimer);
      const activeApi = find() || api;
      if (!activeApi) return;
      const plain = box.innerText.replace(/\r/g, '').replace(/\n$/, '');
      const hasFormat = !!box.querySelector('b,strong,i,em,u,font,span') ||
        /font-weight\s*:\s*(bold|[6-9]\d\d)|font-style\s*:\s*italic|text-decoration[^;]*underline/i.test(box.innerHTML);

      if (!isFinal && type === 'spreadsheet' && plain.startsWith('=')) return;

      if (type === 'presentation') {
        if (!plain && !isFinal) return;
        if (plain === syncedText && !isFinal) return;
        if (!plain && isFinal && !old) return;
        activeApi.asc_EditSelectAll?.();
        applyFontAndMarks(activeApi);
        if (hasFormat && !plain.startsWith('=') && activeApi.pluginMethod_PasteHtml) {
          activeApi.pluginMethod_PasteHtml(cleanHtml(box));
        } else {
          insertPlain(activeApi, plain || ' ');
        }
        syncedText = plain;
      } else if (type === 'spreadsheet') {
        if (plain === syncedText && (!isFinal || !ssePushed)) {
          if (isFinal && !ssePushed && plain && plain !== old) {
            applyFontAndMarks(activeApi);
            insertPlain(activeApi, plain);
            ssePushed = true;
            syncedText = plain;
          }
          if (!isFinal) refocusBox();
          return;
        }
        if (ssePushed) { activeApi.asc_Undo?.(); ssePushed = false; }
        if (plain || isFinal) {
          applyFontAndMarks(activeApi);
          if (plain) {
            insertPlain(activeApi, plain);
            ssePushed = true;
          }
          syncedText = plain;
        }
      } else {
        if (!isFinal && plain === syncedText) { refocusBox(); return; }
        if (isFinal && hasFormat && wordSyncOps > 0 && activeApi.pluginMethod_PasteHtml) {
          while (wordSyncOps > 0) { activeApi.asc_Undo?.(); wordSyncOps--; }
          applyFontAndMarks(activeApi);
          activeApi.pluginMethod_PasteHtml(cleanHtml(box));
          wordSyncOps++;
          syncedText = plain;
        } else if (!replacedInitial) {
          if (plain === old && !isFinal) return;
          replacedInitial = true;
          applyFontAndMarks(activeApi);
          if (hasFormat && isFinal && activeApi.pluginMethod_PasteHtml) {
            activeApi.pluginMethod_PasteHtml(cleanHtml(box));
          } else if (plain) {
            insertPlain(activeApi, plain);
          }
          wordSyncOps++;
          syncedText = plain;
        } else if (plain.startsWith(syncedText)) {
          const delta = plain.slice(syncedText.length);
          if (delta) {
            applyFontAndMarks(activeApi);
            insertPlain(activeApi, delta);
            wordSyncOps++;
            syncedText = plain;
          }
        } else {
          while (wordSyncOps > 0) { activeApi.asc_Undo?.(); wordSyncOps--; }
          if (plain) {
            applyFontAndMarks(activeApi);
            if (hasFormat && isFinal && activeApi.pluginMethod_PasteHtml) {
              activeApi.pluginMethod_PasteHtml(cleanHtml(box));
            } else {
              insertPlain(activeApi, plain);
            }
            wordSyncOps++;
          }
          syncedText = plain;
        }
      }
      if (!isFinal) {
        refocusBox();
        requestAnimationFrame(refocusBox);
      }
    };

    box.oninput = () => {
      syncFmt();
      const plain = box.innerText.replace(/\r/g, '').replace(/\n$/, '');
      const immediate = /[\s.,!?;:]$/.test(plain);
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => syncNow(false), immediate ? 45 : 250);
    };

    const commit = () => {
      clearTimeout(syncTimer);
      syncNow(true);
      lastTypeClosedAt = Date.now();
      close();
    };

    const cancel = () => {
      clearTimeout(syncTimer);
      const activeApi = find() || api;
      if (activeApi) {
        if (type === 'spreadsheet' && ssePushed) activeApi.asc_Undo?.();
        else while (wordSyncOps > 0) { activeApi.asc_Undo?.(); wordSyncOps--; }
      }
      lastTypeClosedAt = Date.now();
      close();
    };

    const doneBtn = el('button', { className: 'pri', textContent: 'Done', onclick: commit });
    const cancelBtn = el('button', { textContent: 'Cancel', onclick: cancel });
    const act = el('div', { className: 'act' }, doneBtn, cancelBtn);
    show('type', box, fmtRow, act);
    onScrim = commit;
    refocusBox();
    if (old) {
      const range = document.createRange();
      range.selectNodeContents(box);
      range.collapse(false);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    syncFmt();
  };

  // Auto-open Type box on canvas cursor tap + hook Save / Save As inside iframes without blocking toolbar More menus.
  let lastAuto = 0;
  const hookedWins = new WeakSet();
  const attachIframeHooks = (win) => {
    try {
      const d = win?.document;
      if (!d) return;
      if (!hookedWins.has(win)) {
        hookedWins.add(win);
        let down = null;
        let maxTouch = 0;
        d.addEventListener('touchstart', (e) => {
          maxTouch = Math.max(maxTouch, e.touches?.length || 1);
          if ((e.touches?.length || 0) >= 2) userPinched = true;
        }, { passive: true, capture: true });
        d.addEventListener('pointerdown', (e) => {
          down = { x: e.clientX, y: e.clientY };
          maxTouch = 1;
        }, { passive: true, capture: true });
        d.addEventListener('pointerup', (e) => {
          const prev = down;
          down = null;
          if (!prev || maxTouch > 1 || sheet || document.getElementById('fx-type')) return;
          if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 12) return;
          const t = e.target;
          if (!t || t.closest?.('.toolbar,.box-tabs,.box-controls,.more-box,.more-container,.menubar,#file-menu-panel,.modals-mask,.modals-container,.dropdown-menu,.asc-window,.statusbar,#left-menu,#right-menu,.left-menu,.thumbnails,#id_thumbnails,.ruler,button,a,input,select')) return;
          if (!t.closest?.('canvas,#id_viewer,[contenteditable],#area_id')) return;
          if (Date.now() - lastAuto < 650 || Date.now() - lastTypeClosedAt < 800 || Date.now() - (window.__folioClosed || 0) < 900) return;
          setTimeout(() => {
            if (sheet || document.getElementById('fx-type') || Date.now() - lastTypeClosedAt < 800 || Date.now() - (window.__folioClosed || 0) < 900) return;
            const api = find();
            if (!api) return;
            const k = kind();
            if (k === 'pdf' || k === 'spreadsheet') return; // sheets are watched by cell address
            if (k === 'presentation') {
              const actEl = d.activeElement;
              if (!(actEl?.tagName === 'TEXTAREA' || d.querySelector('[class*=caret]')) && (api.can_AddHyperlink?.() ?? false) === false) return;
            }
            lastAuto = Date.now();
            if (wide && kind() === 'document' && !userPinched) scheduleWordFit(250);
            if (window.__folioAuto()) compose();
          }, 210);
        }, { passive: true, capture: true });

        // Hook File -> Save, Toolbar Save, Ctrl+S, and File -> Save Copy as / Download as.
        d.addEventListener('click', (e) => {
          const elTarget = e.target;
          if (!elTarget?.closest) return;
          if (elTarget.closest('#fm-btn-save, #slot-btn-save, #slot-btn-dt-save')) {
            window.__folioMarkSaveAs?.(false);
            triggerManualSave();
          } else if (elTarget.closest('#fm-btn-save-copy, #fm-btn-download, #slot-hbtn-download, #panel-saveas, #panel-save-copy')) {
            find()?.asc_closeCellEditor?.();
            window.__folioManualSaveUntil = Date.now() + 15000;
            window.__folioMarkSaveAs?.(true);
          }
        }, true);
        d.addEventListener('keydown', (e) => {
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && String(e.key).toLowerCase() === 's') {
            window.__folioMarkSaveAs?.(false);
            triggerManualSave();
          }
        }, true);
      }
      d.querySelectorAll('iframe').forEach((f) => {
        if (!f.dataset.fxHooks) {
          f.dataset.fxHooks = '1';
          f.addEventListener('load', () => attachIframeHooks(f.contentWindow));
        }
        attachIframeHooks(f.contentWindow);
      });
    } catch {}
  };
  attachIframeHooks(window);
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const n of m.addedNodes) {
        if (n.nodeType === 1 && (n.localName === 'iframe' || n.querySelector?.('iframe'))) {
          attachIframeHooks(window);
          return;
        }
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Pictures: shrink large photos, then paste into the document.
  const picker = el('input', { type: 'file', accept: 'image/*', hidden: true });
  picker.onchange = async () => {
    const file = picker.files[0]; picker.value = '';
    const api = find();
    if (!file || !api) return;
    try {
      const img = await createImageBitmap(file);
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      const canvas = el('canvas', { width: img.width * scale, height: img.height * scale });
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
      api.pluginMethod_PasteHtml(`<img src="${url}" width="${Math.min(400, canvas.width)}">`);
    } catch { alert('Could not add that picture'); }
  };
  document.body.append(picker);

  const bar = el('div', { className: 'fx-bar' });
  for (const [label, html, run, cls] of [
    ['Undo', '↶', () => call('asc_Undo', 'Undo')],
    ['Redo', '↷', () => call('asc_Redo', 'Redo')],
    ['Bold', '<b>B</b>', mark('put_TextPrBold', 'asc_setCellBold')],
    ['Italic', '<i>I</i>', mark('put_TextPrItalic', 'asc_setCellItalic')],
    ['Underline', '<u>U</u>', mark('put_TextPrUnderline', 'asc_setCellUnderline')],
    ['Picture', '🖼', () => picker.click()],
    ['Typing box', '⌨ Type', compose, 'main'],
  ]) {
    const b = el('button', { innerHTML: html, onclick: run, className: cls || '' });
    b.setAttribute('aria-label', label);
    b.onpointerdown = (e) => e.preventDefault();
    bar.append(b);
  }
  document.body.append(bar);

  // Word portrait landscape-width layout, cursor/keyboard/resize Fit-to-Width, and silent recovery saves.
  let wide = false;
  let fitTimer = 0;
  const scheduleWordFit = (delay = 250) => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      if (kind() === 'document' && !userPinched) find()?.zoomFitToWidth?.();
    }, delay);
  };

  let widenPoll = 0;
  const widenWord = () => {
    if (wide || !['documenteditor', 'spreadsheeteditor', 'presentationeditor', 'pdfeditor'].some((n) => insideEditor(n))) return;
    if (!find()) return;
    clearInterval(widenPoll);
    widenPoll = 0;
    const phone = Math.min(window.innerWidth || 0, document.documentElement.clientWidth || window.innerWidth || 0) || 390;
    if (phone >= 640) return;
    wide = true;
    let vp = document.querySelector('meta[name="viewport"]');
    if (!vp) {
      vp = document.createElement('meta');
      vp.name = 'viewport';
      document.head.prepend(vp);
    }
    const k = (phone / 720).toFixed(4);
    vp.setAttribute('content', `width=720, initial-scale=${k}, minimum-scale=${k}, maximum-scale=${k}, user-scalable=no`);
    const z = Math.max(1, 720 / phone);
    document.documentElement.style.setProperty('--fx-z', z.toFixed(4));
    scheduleWordFit(350);
    setTimeout(() => { if (!userPinched) find()?.zoomFitToWidth?.(); }, 800);
  };
  widenPoll = setInterval(widenWord, 400);
  setTimeout(() => { clearInterval(widenPoll); widenPoll = 0; }, 25000);
  widenWord();

  window.visualViewport?.addEventListener('resize', () => {
    if (wide) scheduleWordFit(200);
  });
  addEventListener('resize', () => {
    if (wide) scheduleWordFit(250);
  });

  const runBackgroundRecovery = (closeCell) => {
    if (Date.now() < (window.__folioManualSaveUntil || 0)) return false;
    const api = find();
    if (!api || kind() === 'pdf') return false;
    if (closeCell) api.asc_closeCellEditor?.();
    api.asc_Save?.();
    return true;
  };
  window.__folioFlushRecovery = () => runBackgroundRecovery(true);
  setInterval(() => {
    if (!document.hidden) runBackgroundRecovery(false);
  }, 20000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) runBackgroundRecovery(true);
  });
  addEventListener('pagehide', () => runBackgroundRecovery(true));
});

// Spreadsheet typing box: 3x4 grid following selected cell, formula bar single-line mode & auto-suggestions.
addEventListener('DOMContentLoaded', () => {
  if (!window.Native || !location.pathname.startsWith('/editor')) return;
  const walk = (test, w = window) => {
    try {
      const r = test(w);
      if (r) return r;
      for (const f of w.document.querySelectorAll('iframe')) {
        const x = walk(test, f.contentWindow);
        if (x) return x;
      }
    } catch {}
  };
  const getWin = () => walk((w) => w.location.pathname.includes('spreadsheeteditor') && (w.Asc?.editor || w.editor) && w);
  const getApi = () => {
    const w = getWin();
    return w ? (w.Asc?.editor || w.editor) : null;
  };
  const ref = (a) => String(a.asc_getActiveRangeStr?.() || '').replace(/\$/g, '').split(/[:!]/).pop();
  const col = (name) => [...name].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const letters = (i) => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
  const SIG = { SUM: 'number1, number2, …', AVERAGE: 'number1, number2, …', COUNT: 'value1, value2, …', MIN: 'number1, number2, …', MAX: 'number1, number2, …', IF: 'condition, if_true, if_false', VLOOKUP: 'value, table, column, exact?', SUMIF: 'range, criteria, sum_range', COUNTIF: 'range, criteria', ROUND: 'number, digits' };
  const FN = 'SUM AVERAGE COUNT COUNTA COUNTIF COUNTIFS SUMIF SUMIFS SUMPRODUCT MIN MAX IF IFS IFERROR AND OR NOT VLOOKUP HLOOKUP XLOOKUP INDEX MATCH ROUND ROUNDUP ROUNDDOWN ABS INT MOD POWER SQRT PRODUCT MEDIAN LEFT RIGHT MID LEN TRIM UPPER LOWER CONCAT CONCATENATE TEXT TODAY NOW DATE YEAR MONTH DAY RANK STDEV VAR PMT'.split(' ');
  const cache = {};
  let box;
  let last = '';
  let dismissed = '';
  let bar = false;

  const value = (a, r, c) => {
    try {
      const v = a.wbModel?.getActiveWs?.()?.getRange3?.(r, c, r, c)?.getValueWithFormat?.();
      if (v !== undefined) return v;
    } catch {}
    return cache[letters(c) + (r + 1)] || '';
  };
  const hide = () => { box?.remove(); box = null; };
  const isVis = (el, w) => {
    if (!el) return false;
    const cs = w.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 12 && r.height > 12 && r.right > 0 && r.bottom > 0 && r.left < w.innerWidth && r.top < w.innerHeight;
  };
  const isMenuOpen = () => !!walk((w) => {
    const d = w.document;
    if (!d) return false;
    const panels = d.querySelectorAll('#file-menu-panel, #file-menu, .box-file-menu, .file-menu-panel, #panel-download, #panel-print, #panel-saveas, #panel-save-copy, .more-container, .menu-panel, .box-menu, .dropdown-menu, .modal-dialog, .asc-window, .modals-mask');
    for (const p of panels) {
      if (isVis(p, w)) return true;
    }
    return false;
  });
  const flushQuietly = () => {
    const a = getApi();
    const field = box?.querySelector('input');
    if (!a || !field || field.value === field.dataset.old) return;
    if (box.dataset.home) { a.asc_findCell?.(box.dataset.home); delete box.dataset.home; }
    writeCellValue(a, field.value, ref(a));
  };

  const closeParens = (raw) => {
    const t = String(raw ?? '').trim();
    if (!t.startsWith('=')) return raw;
    let open = 0;
    let inStr = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (ch === '"') inStr = !inStr;
      else if (!inStr) {
        if (ch === '(') open++;
        else if (ch === ')' && open > 0) open--;
      }
    }
    return open > 0 ? t + ')'.repeat(open) : raw;
  };

  const writeCellValue = (api, val, cellRef) => {
    if (!api) return val;
    val = closeParens(val);
    if (val) {
      api.pluginMethod_PasteText?.(val);
    } else {
      const cleanOpt = getWin()?.Asc?.c_oAscCleanOptions?.Text ?? 1;
      api.asc_emptyCells?.(cleanOpt);
    }
    if (cellRef) cache[cellRef] = val;
    api.asc_closeCellEditor?.();
    return val;
  };

  const render = (a) => {
    if (!box && !window.__folioManual && !window.__folioAuto()) return;
    if (isMenuOpen()) return;
    const at = ref(a);
    const m = /^([A-Z]+)(\d+)$/.exec(at);
    if (!m) return;
    const c = col(m[1]);
    const r = m[2] - 1;
    const info = a.asc_getCellInfo?.();
    const text = info?.asc_getText?.() ?? '';
    cache[at] = text;

    if (!box) {
      box = document.createElement('div');
      box.id = 'fx-grid';
      box.innerHTML = `<style>
      #fx-grid{position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:12px 12px calc(14px + env(safe-area-inset-bottom));border-radius:24px 24px 0 0;background:var(--surface,#1b1a22);color:var(--text,#fff);border-top:1px solid var(--border,#ffffff26);font:14px system-ui;box-shadow:0 -8px 30px #000a}
      #fx-grid table{width:100%;table-layout:fixed;border-collapse:collapse;margin-bottom:8px}
      #fx-grid td,#fx-grid th{border:1px solid var(--border,#ffffff26);height:30px;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
      #fx-grid th{color:var(--muted,#9ca3af);font-weight:600;text-align:center}
      #fx-grid th:first-child{width:36px}
      #fx-grid td.on{outline:2px solid var(--primary,#22c55e);outline-offset:-2px;background:color-mix(in srgb,var(--primary,#22c55e) 18%,transparent)}
      #fx-grid input{box-sizing:border-box;width:100%;height:46px;border:1px solid var(--border,#ffffff26);border-radius:14px;padding:0 14px;background:var(--surface2,#ffffff14);color:var(--text,#fff);font:16px system-ui;outline:none}
      #fx-grid input:focus{border-color:var(--primary,#22c55e)}
      #fx-grid .s{display:flex;gap:6px;overflow-x:auto;margin-bottom:6px;scrollbar-width:none}
      #fx-grid .s::-webkit-scrollbar{display:none}
      #fx-grid .acts{display:flex;gap:6px;margin-top:8px}
      #fx-grid button{flex:none;border:0;border-radius:14px;padding:9px 14px;background:var(--surface2,#ffffff14);color:var(--text,#fff);font:600 13px system-ui}
      #fx-grid button.ok{background:var(--primary,#22c55e);color:var(--fx-on-pri,#fff)}</style>
      <div class="g"></div><div class="s"></div><form><input enterkeyhint="next" autocomplete="off" autocorrect="off" autocapitalize="none"></form><div class="acts"><button type="button" class="ok" data-x="ok">Enter ↵</button><button type="button" data-x="close">Close</button></div>`;
      document.body.append(box);

      const input = box.querySelector('input');
      const tips = box.querySelector('.s');
      const commit = (down) => {
        const api = getApi();
        if (!api) return;
        if (box.dataset.home) { api.asc_findCell(box.dataset.home); delete box.dataset.home; }
        const now = ref(api);
        const n = /^([A-Z]+)(\d+)$/.exec(now);
        if (input.value !== input.dataset.old) {
          input.value = writeCellValue(api, input.value, now);
        }
        if (down && n) api.asc_findCell?.(n[1] + (+n[2] + 1));
        setTimeout(() => {
          const nextApi = getApi();
          if (!nextApi || isMenuOpen()) return;
          last = ref(nextApi);
          render(nextApi);
        }, 120);
      };

      const hint = box.insertBefore(Object.assign(document.createElement('small'), { style: 'display:block;color:var(--primary,#86efac);font-weight:600;margin:0 0 6px' }), box.querySelector('form'));
      let anchor = '';
      // While writing a formula, tapping cells adds A1, then a second tap extends it to A1:A100.
      const point = (id) => {
        const open = anchor && input.value.endsWith(anchor);
        if (open && id !== anchor) { input.value += ':' + id; anchor = ''; }
        else { input.value += (/[A-Z]\d+$/.test(input.value) ? ',' : '') + id; anchor = id; }
        input.oninput();
      };
      box.addEventListener('pointerdown', (e) => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
      box.point = (range) => { if (!input.value.startsWith('=')) return false; input.value = input.value.replace(/[A-Z]+\d+(:[A-Z]+\d+)?$/, '') + range; input.oninput(); return true; };
      box.flush = () => { if (input.value !== input.dataset.old) commit(false); };
      box.querySelector('form').onsubmit = (e) => { e.preventDefault(); commit(true); };
      input.oninput = () => {
        const api = getApi(), on = box.querySelector('td.on');
        if (on) on.textContent = input.value;
        if (input.value.startsWith('=')) box.dataset.home ||= ref(api); else delete box.dataset.home;
        const sig = /([A-Z]+)\([^()]*$/.exec(input.value.toUpperCase());
        hint.textContent = sig && SIG[sig[1]] ? sig[1] + '(' + SIG[sig[1]] + ')' : '';
        const q = input.value.startsWith('=') && /[=+\-*\/(,]([A-Za-z]*)$/.exec(input.value);
        const prefix = q ? q[1].toUpperCase() : '';
        const list = q ? FN.filter((f) => f.startsWith(prefix)).slice(0, 12) : [];
        tips.replaceChildren(...list.map((f) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = f;
          b.onpointerdown = (e) => e.preventDefault();
          b.onclick = () => {
            input.value = input.value.slice(0, input.value.length - q[1].length) + f + '(';
            tips.replaceChildren();
            input.focus({ preventScroll: true });
          };
          return b;
        }));
      };

      box.onclick = (e) => {
        const api = getApi();
        const t = e.target;
        if (t.dataset.x === 'ok') commit(true);
        else if (t.dataset.x === 'close') { dismissed = api ? ref(api) : ''; hide(); }
        else if (t.dataset.ref && input.value.startsWith('=')) point(t.dataset.ref, e);
        else if (t.dataset.ref && api) {
          const cur = ref(api);
          if (input.value !== input.dataset.old) {
            input.value = writeCellValue(api, input.value, cur);
          }
          api.asc_findCell?.(t.dataset.ref);
          setTimeout(() => {
            const nextApi = getApi();
            if (!nextApi) return;
            last = ref(nextApi);
            render(nextApi);
            input.focus({ preventScroll: true });
          }, 120);
        }
      };
    }

    const grid = box.querySelector('.g');
    grid.replaceChildren();
    if (!bar) {
      const table = document.createElement('table');
      const c0 = 0, cols = Math.max(8, c + 4), rows = Math.max(40, r + 15);
      const r0 = 0;
      const head = table.insertRow();
      head.append(document.createElement('th'));
      for (let x = c0; x < cols; x++) {
        head.append(Object.assign(document.createElement('th'), { textContent: letters(x) }));
      }
      for (let y = r0; y < rows; y++) {
        const row = table.insertRow();
        row.append(Object.assign(document.createElement('th'), { textContent: y + 1 }));
        for (let x = c0; x < cols; x++) {
          const cell = row.insertCell();
          const id = letters(x) + (y + 1);
          cell.textContent = value(a, y, x);
          cell.dataset.ref = id;
          if (id === at) cell.className = 'on';
        }
      }
      grid.append(table);
    }
    const input = box.querySelector('input');
    input.value = input.dataset.old = text;
    input.placeholder = at;
    box.querySelector('.s').replaceChildren();
  };

  window.__folioGrid = (a) => {
    window.__folioManual = true; setTimeout(() => { window.__folioManual = false; });
    dismissed = '';
    bar = false;
    render(a);
    box?.querySelector('input')?.focus({ preventScroll: true });
  };

  const hooked = new WeakSet();
  setInterval(() => {
    walk((w) => {
      if (hooked.has(w.document)) return;
      hooked.add(w.document);
      w.document.addEventListener('focusin', (e) => {
        bar = e.target?.id === 'ce-cell-content';
        if (bar) {
          const a = getApi();
          if (a) render(a);
        }
      });
      w.document.addEventListener('click', (e) => {
        if (!e.target?.closest?.('#slot-hbtn-file, #file-menu-panel, .ribtab, .more-box, .dropdown-toggle, [data-tab="file"], #fm-btn-download, #fm-btn-print, #fm-btn-save-copy')) return;
        setTimeout(() => {
          if (box && isMenuOpen()) { flushQuietly(); hide(); }
        }, 40);
      }, true);
    });
    if (window.__folioSheetOpen?.() || isMenuOpen()) {
      if (box) { flushQuietly(); hide(); }
      return;
    }
    const a = getApi();
    if (!a) return;
    const at = ref(a);
    const full = String(a.asc_getActiveRangeStr?.() || '').replace(/\$/g, '').split('!').pop();
    if (box?.dataset.home && full && full !== box.dataset.seen && full !== box.dataset.home) { box.dataset.seen = full; last = at; box.point?.(full); return; }
    if (!at || at === last) return;
    const field = box?.querySelector('input');
    if (field && field.value !== field.dataset.old) { a.asc_findCell(last); box.flush(); a.asc_findCell(at); }
    const first = !last;
    last = at;
    if (first || at === dismissed) return;
    bar = false;
    render(a);
    box?.querySelector('input')?.focus({ preventScroll: true });
  }, 350);
});

// One Type box for Word and PowerPoint: load the paragraph or text box, replace it once.
(() => {
  let box;
  window.__folioType = (api, type) => {
    if (box || !api) return;
    let old = '', replace = false;
    try {
      if (type === 'presentation') { api.asc_EditSelectAll(); old = api.asc_GetSelectedText() || ''; replace = !!old; }
      else {
        old = api.asc_GetSelectedText() || '';
        if (!old) {
          const para = api.WordControl.m_oLogicDocument.GetCurrentParagraph();
          para.SelectThisElement(1);
          old = api.asc_GetSelectedText() || '';
        }
        replace = !!old;
      }
    } catch {}
    old = old.replace(/[\r\n]+$/, '');
    box = document.createElement('div'); box.id = 'fx-type';
    box.innerHTML = '<style>#fx-type{position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;justify-content:flex-end;background:#0006;font:15px system-ui}#fx-type .c{box-sizing:border-box;width:100%;max-height:85%;overflow:auto;padding:12px 12px calc(16px + env(safe-area-inset-bottom));border-radius:24px 24px 0 0;border-top:1px solid var(--border,#ffffff26);background:var(--surface,#1b1a22);color:var(--text,#fff);box-shadow:0 -8px 30px #000a;zoom:var(--fx-z,1)}#fx-type textarea{box-sizing:border-box;width:100%;height:120px;border:1px solid var(--border,#ffffff26);border-radius:18px;padding:12px;background:var(--surface2,#ffffff14);color:var(--text,#fff);font:16px/1.45 system-ui;outline:none}#fx-type textarea:focus{border-color:var(--primary,#5b4bd6)}#fx-type .r{display:flex;gap:6px;margin-top:8px;align-items:center}#fx-type button,#fx-type select{height:38px;min-width:38px;border:0;border-radius:12px;background:var(--surface2,#ffffff14);color:var(--text,#fff);font:600 14px system-ui}#fx-type select{flex:1;min-width:0;border:1px solid var(--border,#ffffff26);padding:0 8px}#fx-type option{background:var(--surface,#1b1a22);color:var(--text,#fff)}#fx-type button.on,#fx-type button.ok{background:var(--primary,#5b4bd6);color:var(--fx-on-pri,#fff)}</style><div class="c"><textarea></textarea><div class="r"><button data-f="put_TextPrBold"><b>B</b></button><button data-f="put_TextPrItalic"><i>I</i></button><button data-f="put_TextPrUnderline"><u>U</u></button><button data-s="-1">−</button><span></span><button data-s="1">+</button><select><option value="">Font</option><option>Arial</option><option>Calibri</option><option>Times New Roman</option><option>Courier New</option></select></div><div class="r"><button class="ok" data-x="ok" style="flex:1">Done</button><button data-x="no">Cancel</button></div></div>';
    document.body.append(box);
    const area = box.querySelector('textarea'), label = box.querySelector('span'), marks = {};
    let size = 0;
    try { size = api.getTextProps?.()?.get_TextPr?.()?.get_FontSize?.() || 0; } catch {}
    label.textContent = size || '–';
    area.value = old; area.focus();
    const end = (save) => {
      const text = area.value, changed = text !== old || Object.keys(marks).length;
      box.remove(); box = null; window.__folioClosed = Date.now();
      if (!save || !changed || !text) return;
      if (text !== old || replace) api.pluginMethod_PasteText(text);
    };
    box.onpointerdown = (e) => { if (e.target.closest('button')) e.preventDefault(); };
    box.onclick = (e) => {
      if (e.target === box) return end(true);
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.x) return end(b.dataset.x === 'ok');
      if (b.dataset.f) { const f = b.dataset.f; marks[f] = !marks[f]; api[f]?.(marks[f]); b.classList.toggle('on', marks[f]); }
      if (b.dataset.s) { size = Math.max(6, (size || 12) + +b.dataset.s); label.textContent = size; api.put_TextPrFontSize?.(size); }
    };
    box.querySelector('select').onchange = (e) => api.put_TextPrFontName?.(e.target.value);
  };
  addEventListener('DOMContentLoaded', () => {
    if (!location.pathname.startsWith('/editor')) return;
    // Open on a tap in the page. Touch events still arrive when the editor swallows pointer events.
    const hooked = new WeakSet();
    const hook = (w) => {
      try {
        const d = w.document;
        if (!hooked.has(d)) {
          hooked.add(d);
          let from;
          d.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? e.touches[0] : null; }, { capture: true, passive: true });
          d.addEventListener('touchend', (e) => {
            const t = e.changedTouches[0];
            if (!from || Math.hypot(t.clientX - from.clientX, t.clientY - from.clientY) > 12) return;
            if (!e.target.closest?.('#id_viewer_overlay,#id_target_cursor,#area_id,#id_viewer') || Date.now() - (window.__folioClosed || 0) < 900) return;
            setTimeout(() => {
              const api = w.Asc?.editor || w.editor;
              const kind = /presentation/.test(w.location.pathname) ? 'presentation' : /documenteditor/.test(w.location.pathname) ? 'document' : '';
              if (api && kind && window.__folioAuto()) window.__folioType(api, kind);
            }, 300);
          }, { capture: true, passive: true });
        }
        d.querySelectorAll('iframe').forEach((f) => hook(f.contentWindow));
      } catch {}
    };
    setInterval(() => hook(window), 700);
  });
})();

// Keep the floating toolbar out of the way of the File menu and the PDF viewer.
addEventListener('DOMContentLoaded', () => {
  if (!location.pathname.startsWith('/editor')) return;
  const look = (w) => {
    try {
      if (/pdfeditor/.test(w.location.pathname)) return true;
      const menu = w.document.getElementById('file-menu-panel');
      if (menu && menu.getBoundingClientRect().width > 0 && w.getComputedStyle(menu).display !== 'none') return true;
      return [...w.document.querySelectorAll('iframe')].some((f) => look(f.contentWindow));
    } catch { return false; }
  };
  setInterval(() => {
    const bar = document.querySelector('.fx-bar');
    if (bar) bar.style.display = look(window) || /\.pdf$/i.test(document.title) ? 'none' : '';
  }, 300);
});

// Scale the Excel typing grid like the other panels in the wide layout.
addEventListener('DOMContentLoaded', () => document.head.insertAdjacentHTML('beforeend', '<style>#fx-grid{zoom:var(--fx-z,1)}</style>'));

// Type box opens by itself only if the person chooses that in Settings.
window.__folioAuto = () => { try { return localStorage.getItem('folio_auto_type') === '1'; } catch { return false; } };
// Sliding pill for the choices in Settings (supports both tap and touch-scrubbing).
window.__folioSlide = (seg) => {
  const pill = document.createElement('i'); pill.className = 'slide'; seg.prepend(pill);
  const btns = [...seg.querySelectorAll('button')];
  const move = (target) => {
    const on = target || seg.querySelector('button.on');
    if (on) Object.assign(pill.style, { width: on.offsetWidth + 'px', height: on.offsetHeight + 'px', transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)` });
  };
  let drag = null;
  let skipClickUntil = 0;
  const hitAt = (clientX) => {
    let best = btns[0], bestDist = Infinity;
    for (const b of btns) {
      const r = b.getBoundingClientRect();
      const d = Math.abs(clientX - (r.left + r.width / 2));
      if (d < bestDist) { bestDist = d; best = b; }
    }
    return best;
  };
  seg.addEventListener('pointerdown', (e) => {
    if (e.button && e.button !== 0) return;
    drag = { id: e.pointerId, x0: e.clientX, moved: false, hit: seg.querySelector('button.on') || btns[0] };
  });
  seg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id || !btns.length) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 6) return;
    if (!drag.moved) {
      drag.moved = true;
      seg.setPointerCapture?.(e.pointerId);
      seg.classList.add('scrub');
    }
    const r = seg.getBoundingClientRect();
    const first = btns[0], last = btns[btns.length - 1];
    const hit = hitAt(e.clientX);
    drag.hit = hit;
    const w = hit.offsetWidth;
    const tx = Math.max(first.offsetLeft, Math.min(last.offsetLeft + last.offsetWidth - w, (e.clientX - r.left) - w / 2));
    Object.assign(pill.style, { width: w + 'px', height: hit.offsetHeight + 'px', transform: `translate(${tx.toFixed(1)}px, ${hit.offsetTop}px)` });
    btns.forEach((b) => b.classList.toggle('on', b === hit));
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    seg.classList.remove('scrub');
    if (!d.moved) return;
    skipClickUntil = Date.now() + 260;
    d.hit?.click();
    requestAnimationFrame(() => move(d.hit));
  };
  seg.addEventListener('pointerup', endDrag);
  seg.addEventListener('pointercancel', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    seg.classList.remove('scrub');
    move();
  });
  seg.addEventListener('click', (e) => {
    if (e.isTrusted && Date.now() < skipClickUntil) { e.preventDefault(); e.stopPropagation(); return; }
  }, true);
  seg.addEventListener('click', () => {
    setTimeout(() => move());
  });
  move();
  requestAnimationFrame(() => move());
};
addEventListener('DOMContentLoaded', () => {
  document.head.insertAdjacentHTML('beforeend', '<style>.seg{position:relative;touch-action:none;user-select:none}.seg .slide{position:absolute;left:0;top:0;border-radius:14px;background:var(--fx-accent,var(--accent,#5b4bd6));transition:transform .28s cubic-bezier(.3,1.3,.5,1),width .28s}.seg.scrub .slide{transition:none!important}.seg button{position:relative;z-index:1}.seg .slide~button.on{background:transparent!important;color:var(--fx-on-pri,#fff)!important}</style>');
  if (!location.pathname.startsWith('/editor')) return;
  // "More" with the keyboard open: close the keyboard first, then open the menu.
  const hooked = new WeakSet();
  const hook = (w) => {
    try {
      const d = w.document;
      if (!hooked.has(d)) {
        hooked.add(d);
        d.addEventListener('touchstart', (e) => {
          const more = e.target.closest?.('.btn-more, .btn-more-vertical, [id*="btn-more"]');
          const view = window.visualViewport;
          const kbdOpen = !!view && (view.height < window.innerHeight * 0.82 || view.height * view.scale <= screen.height * 0.7);
          if (!more || !kbdOpen) return;
          e.preventDefault(); e.stopPropagation();
          d.activeElement?.blur(); document.activeElement?.blur();
          setTimeout(() => more.click(), 600);
        }, { capture: true, passive: false });
      }
      d.querySelectorAll('iframe').forEach((f) => hook(f.contentWindow));
    } catch {}
  };
  setInterval(() => hook(window), 800);
});

// PDFs are view-only, so the editor keeps no history for them. Keep the last ten here.
(() => {
  const open = (name, store) => new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const done = (tx) => new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
  window.__folioPdfs = async () => {
    try {
      const db = await open('folio-pdfs', 'files');
      const req = db.transaction('files').objectStore('files').getAll();
      await done(req.transaction); db.close();
      return req.result.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    } catch { return []; }
  };
  const remember = async (file) => {
    const db = await open('folio-pdfs', 'files');
    const tx = db.transaction('files', 'readwrite'), files = tx.objectStore('files');
    files.put({ id: 'pdf:' + file.name, title: file.name, ext: 'pdf', size: file.size, updatedAt: Date.now(), file }, file.name);
    const all = files.getAll();
    all.onsuccess = () => all.result.sort((a, b) => b.updatedAt - a.updatedAt).slice(10).forEach((d) => files.delete(d.title));
    await done(tx); db.close();
  };
  window.__folioOpenPdf = async (file) => {
    try {
      await remember(file);
      const db = await open('document-handoff', 'files');
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').put(file, 'pending');
      await done(tx); db.close();
      location.href = '/editor?locale=en&open=local';
    } catch { alert('Could not open the PDF'); }
  };
  // Record a picked PDF before the normal open handler moves to the editor.
  const recorded = new WeakSet();
  addEventListener('change', (e) => {
    const input = e.target, file = input?.type === 'file' && input.files?.[0];
    if (!file || !/\.pdf$/i.test(file.name) || recorded.has(e)) return;
    e.stopImmediatePropagation();
    remember(file).catch(() => {}).then(() => {
      const again = new Event('change', { bubbles: true });
      recorded.add(again);
      input.dispatchEvent(again);
    });
  }, true);
})();

addEventListener('DOMContentLoaded', () => {
  if (!window.Native) return;
  const css = (t) => document.head.insertAdjacentHTML('beforeend', `<style>${t}</style>`);
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const walk = (test, w = window) => {
    try {
      const r = test(w); if (r) return r;
      for (const f of w.document.querySelectorAll('iframe')) { const x = walk(test, f.contentWindow); if (x) return x; }
    } catch {}
  };

  if (location.pathname.startsWith('/editor')) {
    // Slim docked toolbar. The full ribbon stays tucked away until More is tapped.
    css(`#fx-grid .g{max-height:34vh;overflow:auto;margin-bottom:8px}#fx-grid table{width:max-content!important;margin:0!important}#fx-grid td{min-width:84px;max-width:84px}
    .fx-bar{left:0!important;right:0!important;bottom:0!important;transform:none!important;max-width:none!important;width:auto!important;border-radius:16px 16px 0 0!important;overflow-x:auto;justify-content:flex-start!important}
    .fx-bar button{flex:none}`);
    const api = () => walk((w) => w.Asc?.editor || w.editor);
    let ribbon = false, align = 0;
    const apply = (forceResize = false) => walk((w) => {
      const d = w.document;
      if (d.getElementById('toolbar')) {
        let st = d.getElementById('fx-slim');
        if (!st) d.head.append(st = Object.assign(d.createElement('style'), { id: 'fx-slim' }));
        const want = ribbon ? '' : '#toolbar .box-panels,.toolbar .box-panels{height:0!important;min-height:0!important;overflow:hidden!important;padding:0!important;border:0!important}';
        if (st.textContent !== want || forceResize) {
          st.textContent = want;
          w.dispatchEvent(new Event('resize'));
        }
      }
    });
    setInterval(() => {
      apply();
      const bar = document.querySelector('.fx-bar');
      if (!bar || bar.dataset.slim) return;
      bar.dataset.slim = '1';
      const add = (label, name, run) => {
        const b = make('button', { innerHTML: label, onclick: run });
        b.setAttribute('aria-label', name); b.onpointerdown = (e) => e.preventDefault();
        bar.append(b); return b;
      };
      add('≡', 'Change alignment', () => { const a = api(); align = (align + 1) % 4; const v = [1, 2, 0, 3][align]; a?.put_PrAlign?.(v); a?.asc_setCellAlign?.(['left', 'center', 'right', 'justify'][align]); });
      add('•', 'Bulleted list', () => api()?.put_ListType?.(0, 1));
      add('A−', 'Smaller text', () => { api()?.FontSizeOut?.(); api()?.asc_decreaseFontSize?.(); });
      add('A+', 'Larger text', () => { api()?.FontSizeIn?.(); api()?.asc_increaseFontSize?.(); });
      add('⋯', 'Show all tools', () => { ribbon = !ribbon; apply(true); });
    }, 600);
    // Double tap zooms only the page, sheet or slide; toolbars stay the same size.
    let big = false, last = 0;
    const hooked = new WeakSet();
    const hook = (w) => {
      try {
        const d = w.document;
        if (!hooked.has(d)) {
          hooked.add(d);
          d.addEventListener('touchend', (e) => {
            if (!e.target.closest?.('#id_viewer_overlay,#id_target_cursor,#area_id,#ws-canvas-graphic-overlay')) return;
            const now = Date.now();
            if (window.__folioTapZoom && now - last < 350) {
              const a = w.Asc?.editor || w.editor; big = !big;
              if (a?.asc_setZoom) a.asc_setZoom(big ? 1.75 : 1);
              else if (big) a?.zoom?.(180);
              else (a?.zoomFitToWidth || a?.zoomFitToPage)?.call(a);
              last = 0;
            } else last = now;
          }, { capture: true, passive: true });
        }
        d.querySelectorAll('iframe').forEach((f) => hook(f.contentWindow));
      } catch {}
    };
    setInterval(() => hook(window), 800);
    return;
  }

  // Home: one centred navigation bar with + inside it.
  css(`#folio .fab,#folio .cam{display:none!important}
  #folio nav{left:50%!important;transform:translateX(-50%);width:max-content}
  #folio nav .fx-plus{color:var(--nav-inactive-fg,var(--fg,#fff))!important;font:300 30px system-ui;width:54px;height:54px}
  #folio .dial{right:auto!important;left:50%;transform:translateX(-50%);align-items:stretch!important}
  .rec-row{touch-action:pan-y;transition:transform .2s}.rec-row.pinned{outline:2px solid var(--accent,#8b7cff)}`);
  const read = () => { try { return JSON.parse(localStorage.getItem('folio_pins')) || []; } catch { return []; } };
  window.__folioForget = (name) => { forget(name); document.querySelectorAll('#folio .rec-row').forEach((r) => { if (title(r) === name) r.remove(); }); };
  const title = (row) => row.querySelector('b')?.textContent || '';
  const forget = (name) => ['document-history', 'folio-pdfs'].forEach((dbName) => {
    const req = indexedDB.open(dbName);
    req.onupgradeneeded = () => req.transaction.abort();
    req.onsuccess = () => {
      const db = req.result, store = dbName === 'folio-pdfs' ? 'files' : 'docs';
      if (!db.objectStoreNames.contains(store)) return db.close();
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).openCursor().onsuccess = (e) => { const c = e.target.result; if (!c) return; if (c.value.title === name) c.delete(); c.continue(); };
      tx.oncomplete = () => db.close();
    };
  });
  const sort = () => {
    const pins = read();
    const rows = [...document.querySelectorAll('#folio .rec-row')];
    rows.forEach((r) => r.classList.toggle('pinned', pins.includes(title(r))));
    rows.filter((r) => pins.includes(title(r))).reverse().forEach((r) => r.parentNode.prepend(r));
  };
  const togglePin = (name) => {
    const pins = read();
    try { localStorage.setItem('folio_pins', JSON.stringify(pins.includes(name) ? pins.filter((p) => p !== name) : [...pins, name])); } catch {}
    sort();
  };
  const openRowSheet = (row) => {
    const api = window.__folioSheet;
    if (!api) return;
    const name = title(row);
    const isPinned = read().includes(name);
    let stillDown = true;
    let guardUntil = 0;
    const lift = () => { stillDown = false; guardUntil = Date.now() + 260; };
    addEventListener('touchend', lift, { once: true, capture: true });
    addEventListener('touchcancel', lift, { once: true, capture: true });
    const pinBtn = api.el('button', {
      className: 'pri',
      textContent: isPinned ? 'Unpin' : 'Pin',
      onclick: () => { togglePin(name); api.close(); },
    });
    const remBtn = api.el('button', {
      className: 'danger',
      textContent: 'Delete file',
      onclick: () => { api.close(); window.Native.confirmDelete(name); },
    });
    const cancelBtn = api.el('button', {
      textContent: 'Cancel',
      onclick: api.close,
    });
    api.show('recent-action',
      api.el('b', { textContent: name, style: 'word-break:break-word' }),
      api.el('p', { className: 'sub', textContent: isPinned ? 'Pinned to top of Recent' : 'Recent document' }),
      api.el('div', { className: 'act-col' }, pinBtn, remBtn, cancelBtn),
    );
    api.setOnScrim(() => { if (!stillDown && Date.now() >= guardUntil) api.close(); });
  };
  let from, held, skip = false;
  addEventListener('touchstart', (e) => {
    const row = e.target.closest?.('#folio .rec-row');
    if (!row) return;
    skip = false;
    from = { row, x: e.touches[0].clientX, y: e.touches[0].clientY };
    held = setTimeout(() => {
      skip = true; from = null;
      openRowSheet(row);
    }, 600);
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!from) return;
    const dx = e.touches[0].clientX - from.x, dy = e.touches[0].clientY - from.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(held);
    if (Math.abs(dx) > Math.abs(dy)) { from.row.style.transform = `translateX(${dx}px)`; window.__folioHint(from.row, dx); e.stopPropagation(); }
  }, { capture: true, passive: true });
  addEventListener('touchend', (e) => {
    clearTimeout(held);
    if (!from) return;
    const { row, x } = from, dx = e.changedTouches[0].clientX - x; from = null;
    row.style.transform = ''; window.__folioHint();
    if (Math.abs(dx) < 90) return;
    skip = true; e.stopPropagation();
    if (dx < 0) window.Native.confirmDelete(title(row)); else togglePin(title(row));
  }, true);
  addEventListener('click', (e) => { if (skip && e.target.closest?.('.rec-row')) { e.preventDefault(); e.stopPropagation(); skip = false; } }, true);
  setInterval(() => {
    const first = document.querySelector('#folio .fx-list');
    if (first && !first.dataset.watched) { first.dataset.watched = '1'; new MutationObserver((m, o) => { o.disconnect(); sort(); o.observe(first, { childList: true }); }).observe(first, { childList: true }); sort(); }
  }, 500);
});

addEventListener('DOMContentLoaded', () => {
  if (!window.Native) return;
  const css = (t) => document.head.insertAdjacentHTML('beforeend', `<style>${t}</style>`);
  const get = (k, d) => { try { return +localStorage.getItem(k) || d; } catch { return d; } };
  css(`#folio .fab{display:grid!important;left:calc(50% + 78px)!important;right:auto!important;width:58px!important;height:58px!important;border-radius:50%!important;bottom:25px!important}
  #folio .dial{left:auto!important;right:24px!important;transform:none!important;align-items:flex-end!important}
  #folio nav{left:calc(50% - 34px)!important}
  #folio .top-r .pill.online .dot{animation:fx-breathe 2.4s ease-in-out infinite}
  @keyframes fx-breathe{0%,100%{box-shadow:0 0 2px #22c55e;opacity:.45}50%{box-shadow:0 0 10px 4px #22c55eaa;opacity:1}}
  .fx-hint{position:fixed;z-index:2147483647;display:grid;place-items:center;border-radius:22px;color:#fff;font:700 13px system-ui;pointer-events:none}`);
  // Icon and word in the gap a swiped row leaves behind.
  let hint;
  window.__folioHint = (row, dx) => {
    hint?.remove(); hint = null;
    if (!row || Math.abs(dx) < 16) return;
    const box = row.getBoundingClientRect(), width = Math.min(Math.abs(dx), box.width);
    hint = document.createElement('div'); hint.className = 'fx-hint';
    hint.textContent = dx < 0 ? '\u{1F5D1} Delete' : '\u{1F4CC} Pin';
    if (dx > 0 && row.classList.contains('pinned')) hint.textContent = '\u{1F4CC} Unpin';
    Object.assign(hint.style, { top: box.top + 'px', height: box.height + 'px', width: width + 'px', overflow: 'hidden', whiteSpace: 'nowrap', background: dx < 0 ? '#dc2626' : '#6d5bd6', opacity: Math.min(1, Math.abs(dx) / 90), left: (dx < 0 ? box.right - dx - width : box.left - dx) + 'px' });
    (document.getElementById('folio') || document.body).append(hint);
  };
  // Settings: sizes for the editor's ribbon and side panels.
  new MutationObserver(() => {
    const sheet = [...document.querySelectorAll('.fx-sheet')].find((n) => n.textContent.includes('Type box opening'));
    if (!sheet || sheet.querySelector('.fx-size')) return;
    const anchor = sheet.querySelector('.act');
    for (const [label, key] of [['Ribbon size', 'folio_ribbon'], ['Side panel size', 'folio_side']]) {
      const row = document.createElement('label'); row.className = 'fx-size'; row.style.cssText = 'display:block;margin:12px 0';
      row.innerHTML = `${label}: <b>${get(key, 100)}%</b><input type="range" min="70" max="160" step="10" value="${get(key, 100)}" style="width:100%">`;
      row.querySelector('input').oninput = (e) => { row.querySelector('b').textContent = e.target.value + '%'; try { localStorage.setItem(key, e.target.value); } catch {} };
      anchor ? sheet.insertBefore(row, anchor) : sheet.append(row);
    }
  }).observe(document.body, { childList: true, subtree: true });

  if (!location.pathname.startsWith('/editor')) return;
  const walk = (test, w = window) => {
    try {
      const r = test(w); if (r) return r;
      for (const f of w.document.querySelectorAll('iframe')) { const x = walk(test, f.contentWindow); if (x) return x; }
    } catch {}
  };
  const ribbon = get('folio_ribbon', 100) / 100, side = get('folio_side', 100) / 100;
  let slides = false, ready = false;
  setInterval(() => {
    walk((w) => {
      const d = w.document;
      if (!d.getElementById('toolbar') || d.getElementById('fx-size')) return;
      d.head.append(Object.assign(d.createElement('style'), { id: 'fx-size', textContent: `#toolbar{zoom:${ribbon}}#left-menu,#right-menu{zoom:${side}}` }));
      w.dispatchEvent(new w.Event('resize'));
    });
    // Slide list starts closed and opens from the toolbar.
    const api = walk((w) => /presentationeditor/.test(w.location.pathname) && w.Asc?.editor);
    const bar = document.querySelector('.fx-bar');
    if (!api?.ShowThumbnails || !bar) return;
    if (!ready) { ready = true; setTimeout(() => api.ShowThumbnails(slides), 1200); }
    if (bar.querySelector('.fx-slides')) return;
    const b = Object.assign(document.createElement('button'), { className: 'fx-slides', textContent: '\u25A4 Slides' });
    b.onpointerdown = (e) => e.preventDefault();
    b.onclick = () => { slides = !slides; api.ShowThumbnails(slides); };
    bar.prepend(b);
  }, 700);
});

// Toolbar fits the screen, and text can be selected by touch.
addEventListener('DOMContentLoaded', () => {
  if (!window.Native || !location.pathname.startsWith('/editor')) return;
  document.head.insertAdjacentHTML('beforeend', '<style>.fx-bar{flex-wrap:wrap!important;overflow:visible!important;justify-content:center!important;row-gap:2px}.fx-bar button{flex:1 0 13%!important;min-width:0!important;padding:0!important;height:40px!important}.fx-bar .main,.fx-bar .fx-slides{flex:0 0 auto!important;padding:0 12px!important;white-space:nowrap!important}</style>');
  const TEXT = '#id_viewer_overlay,#id_target_cursor,#area_id';
  // The editor counts quick mouse clicks: two select a word, three a paragraph.
  const clicks = (w, el, x, y, n) => {
    const o = { bubbles: true, cancelable: true, view: w, clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    for (let i = 1; i <= n; i++) {
      el.dispatchEvent(new w.PointerEvent('pointerdown', { ...o, buttons: 1, detail: i }));
      el.dispatchEvent(new w.PointerEvent('pointerup', { ...o, buttons: 0, detail: i }));
    }
  };
  const hooked = new WeakSet();
  let big = false, editor;
  const hook = (w) => {
    try {
      const d = w.document;
      if (w.Asc?.editor) editor = w.Asc.editor;
      if (!hooked.has(d)) {
        hooked.add(d);
        let start, timer, held = false, last = 0;
        d.addEventListener('touchstart', (e) => {
          clearTimeout(timer); held = false;
          const t = e.touches[0], el = e.target;
          start = e.touches.length === 1 && el.closest?.(TEXT) ? { x: t.clientX, y: t.clientY, el } : null;
          if (start) timer = setTimeout(() => { held = true; clicks(w, start.el, start.x, start.y, 3); }, 550);
        }, { capture: true, passive: true });
        d.addEventListener('touchmove', (e) => {
          const t = e.touches[0];
          if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 12) { clearTimeout(timer); start = null; }
        }, { capture: true, passive: true });
        d.addEventListener('touchend', (e) => {
          clearTimeout(timer);
          if (!start) return;
          if (held) { e.preventDefault(); e.stopPropagation(); return; }
          const now = Date.now(), at = start;
          if (now - last < 350) { setTimeout(() => clicks(w, at.el, at.x, at.y, 2), 80); last = 0; } else last = now;
        }, { capture: true, passive: false });
      }
      d.querySelectorAll('iframe').forEach((f) => hook(f.contentWindow));
    } catch {}
  };
  setInterval(() => {
    hook(window);
    const bar = document.querySelector('.fx-bar');
    if (!bar || bar.querySelector('.fx-zoom')) return;
    const b = Object.assign(document.createElement('button'), { className: 'fx-zoom', textContent: '\u{1F50D}', ariaLabel: 'Zoom the page' });
    b.onpointerdown = (e) => e.preventDefault();
    b.onclick = () => {
      big = !big;
      if (editor?.asc_setZoom) editor.asc_setZoom(big ? 1.75 : 1);
      else if (big) editor?.zoom?.(180);
      else (editor?.zoomFitToWidth || editor?.zoomFitToPage)?.call(editor);
    };
    bar.append(b);
  }, 700);
});
