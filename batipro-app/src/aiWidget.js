/* ============================================================================
   Assistant IA — module réutilisable (réponses statiques, ou config.respond asynchrone)
   Autonome : injecte son propre CSS, indépendant du framework CSS de l'app.
   mountAiWidget(config) crée le FAB + le panneau (chat + recommandations) et
   renvoie une fonction de démontage. Le même moteur sert dans toutes les apps —
   seule la `config` métier change. Le branchement d'un vrai LLM se fera dans
   reply()/send() (remplacer la réponse simulée par un appel backend).
============================================================================ */
const PREFIX = "aiw";

function hexA(hex, a) {
  let h = (hex || "#6366f1").replace("#", "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
  return `rgba(${r},${g},${b},${a})`;
}
function esc(s) {
  return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function mountAiWidget(config = {}) {
  if (typeof document === "undefined") return () => {};
  // évite le double-montage (StrictMode, navigations)
  const existing = document.getElementById(PREFIX);
  if (existing) return () => existing.remove();

  const ACCENT = config.accent || "#6366f1";
  const ACCENT2 = config.accent2 || "#4338ca";
  const APP = config.app || "NgoluApp";
  const RECO = config.reco || [];
  const PROMPTS = config.prompts || [];
  const REPLIES = config.replies || [];
  const GREET = config.greeting ||
    `Bonjour 👋 Je suis ton assistant IA. Je peux analyser ${APP} et te proposer des pistes pour améliorer ton projet. Pose-moi une question, ou ouvre l’onglet Recommandations.`;

  /* ---------- CSS ---------- */
  const css = `
#${PREFIX},#${PREFIX} *{box-sizing:border-box;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;}
#${PREFIX}{--ai:${ACCENT};--ai2:${ACCENT2};}
.${PREFIX}-fab{position:fixed;right:22px;bottom:22px;width:58px;height:58px;border:none;border-radius:50%;cursor:pointer;z-index:99998;background:linear-gradient(135deg,var(--ai),var(--ai2));box-shadow:0 14px 30px -8px rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;transition:transform .18s;}
.${PREFIX}-fab:hover{transform:translateY(-2px) scale(1.04);}
.${PREFIX}-ping{position:absolute;inset:0;border-radius:50%;background:linear-gradient(135deg,var(--ai),var(--ai2));opacity:.5;animation:${PREFIX}ping 2.4s cubic-bezier(0,0,.2,1) infinite;z-index:-1;}
@keyframes ${PREFIX}ping{0%{transform:scale(1);opacity:.5}70%,100%{transform:scale(1.7);opacity:0}}
.${PREFIX}-badge{position:absolute;top:-3px;right:-3px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;}
.${PREFIX}-ov{position:fixed;inset:0;background:rgba(15,23,42,.38);backdrop-filter:blur(2px);z-index:99998;opacity:0;pointer-events:none;transition:opacity .25s;}
#${PREFIX}.open .${PREFIX}-ov{opacity:1;pointer-events:auto;}
.${PREFIX}-panel{position:fixed;top:0;right:0;height:100%;width:400px;max-width:94vw;background:#fff;z-index:99999;display:flex;flex-direction:column;box-shadow:-24px 0 60px -20px rgba(15,23,42,.4);transform:translateX(104%);transition:transform .32s cubic-bezier(.4,0,.2,1);}
#${PREFIX}.open .${PREFIX}-panel{transform:translateX(0);}
.${PREFIX}-head{padding:16px 16px 12px;background:linear-gradient(135deg,var(--ai),var(--ai2));color:#fff;display:flex;align-items:center;justify-content:space-between;}
.${PREFIX}-head-l{display:flex;align-items:center;gap:10px;}
.${PREFIX}-logo{width:34px;height:34px;border-radius:11px;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;}
.${PREFIX}-title{font-weight:700;font-size:15px;}.${PREFIX}-sub{font-size:11px;opacity:.85;}
.${PREFIX}-x{background:rgba(255,255,255,.16);border:none;color:#fff;width:30px;height:30px;border-radius:9px;cursor:pointer;display:flex;align-items:center;justify-content:center;}
.${PREFIX}-x:hover{background:rgba(255,255,255,.28);}
.${PREFIX}-tabs{display:flex;gap:4px;padding:8px;background:#f1f5f9;border-bottom:1px solid #e2e8f0;}
.${PREFIX}-tab{flex:1;border:none;background:transparent;padding:8px;border-radius:9px;font-size:13px;font-weight:600;color:#64748b;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;}
.${PREFIX}-tab.is-on{background:#fff;color:#0f172a;box-shadow:0 1px 3px rgba(15,23,42,.08);}
.${PREFIX}-pill{background:var(--ai);color:#fff;font-size:10px;font-weight:700;min-width:17px;height:17px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;padding:0 4px;}
.${PREFIX}-pane{flex:1;min-height:0;display:none;flex-direction:column;}.${PREFIX}-pane.is-on{display:flex;}
.${PREFIX}-msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#f8fafc;}
.${PREFIX}-msg{max-width:84%;padding:10px 12px;border-radius:14px;font-size:13.5px;line-height:1.5;white-space:pre-wrap;}
.${PREFIX}-msg.bot{background:#fff;border:1px solid #e7ecf2;color:#0f172a;border-bottom-left-radius:5px;align-self:flex-start;}
.${PREFIX}-msg.me{background:linear-gradient(135deg,var(--ai),var(--ai2));color:#fff;border-bottom-right-radius:5px;align-self:flex-end;}
.${PREFIX}-msg.typing{color:#94a3b8;font-style:italic;}
.${PREFIX}-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px 0;background:#f8fafc;}
.${PREFIX}-chip{border:1px solid #d8e0ea;background:#fff;color:#334155;font-size:12px;padding:6px 10px;border-radius:999px;cursor:pointer;line-height:1.2;}
.${PREFIX}-chip:hover{border-color:var(--ai);color:var(--ai);}
.${PREFIX}-input{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #e7ecf2;background:#fff;}
.${PREFIX}-input input{flex:1;border:1px solid #d8e0ea;border-radius:12px;padding:10px 12px;font-size:13.5px;outline:none;}
.${PREFIX}-input input:focus{border-color:var(--ai);box-shadow:0 0 0 3px ${hexA(ACCENT, 0.14)};}
.${PREFIX}-mic{border:none;border-radius:12px;width:42px;cursor:pointer;background:#e2e8f0;display:flex;align-items:center;justify-content:center;margin-right:6px;}
.${PREFIX}-mic.on{background:#ef4444;animation:${PREFIX}-pulse 1.2s infinite;}
@keyframes ${PREFIX}-pulse{50%{opacity:.6}}
.${PREFIX}-send{border:none;border-radius:12px;width:42px;cursor:pointer;background:linear-gradient(135deg,var(--ai),var(--ai2));display:flex;align-items:center;justify-content:center;}
.${PREFIX}-foot{font-size:10.5px;color:#94a3b8;text-align:center;padding:6px 10px 10px;background:#fff;}
.${PREFIX}-recolist{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:#f8fafc;}
.${PREFIX}-rc{background:#fff;border:1px solid #e7ecf2;border-radius:14px;padding:12px 13px;}
.${PREFIX}-rc-h{display:flex;align-items:center;gap:9px;margin-bottom:5px;}
.${PREFIX}-rc-ic{width:30px;height:30px;border-radius:9px;background:${hexA(ACCENT, 0.12)};display:flex;align-items:center;justify-content:center;font-size:15px;flex:none;}
.${PREFIX}-rc-t{font-weight:600;font-size:13.5px;color:#0f172a;flex:1;}
.${PREFIX}-rc-tag{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--ai);background:${hexA(ACCENT, 0.1)};padding:2px 7px;border-radius:999px;}
.${PREFIX}-rc-x{font-size:12.5px;color:#475569;line-height:1.5;}
.${PREFIX}-rc-act{margin-top:9px;display:flex;gap:7px;}
.${PREFIX}-acts{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 6px;align-self:flex-start;}
.${PREFIX}-rc-btn:disabled{opacity:.45;cursor:default;}
.${PREFIX}-rc-btn{font-size:12px;font-weight:600;border:none;border-radius:9px;padding:6px 11px;cursor:pointer;background:linear-gradient(135deg,var(--ai),var(--ai2));color:#fff;}
.${PREFIX}-rc-btn.ghost{background:#fff;border:1px solid #d8e0ea;color:#475569;}
.${PREFIX}-fab{-webkit-touch-callout:none;}
.${PREFIX}-fab.mini{width:36px;height:36px;opacity:.65;}
.${PREFIX}-fab.mini:hover{opacity:1;}
.${PREFIX}-fab.mini svg{width:16px;height:16px;}
.${PREFIX}-fab.mini .${PREFIX}-badge{top:0;right:0;min-width:8px;width:8px;height:8px;padding:0;font-size:0;border-width:1px;}
.${PREFIX}-fab.mini.tuck-l{border-radius:0 18px 18px 0;}
.${PREFIX}-fab.mini.tuck-r{border-radius:18px 0 0 18px;}
.${PREFIX}-fab{touch-action:none;user-select:none;-webkit-user-select:none;transition:transform .18s,left .22s,top .22s,border-radius .22s,width .22s,height .22s,opacity .22s;}
.${PREFIX}-fab.drag{transition:none;cursor:grabbing;}
.${PREFIX}-fab.tuck-l{border-radius:0 29px 29px 0;}
.${PREFIX}-fab.tuck-r{border-radius:29px 0 0 29px;}
.${PREFIX}-fab.tuck-l .${PREFIX}-ping,.${PREFIX}-fab.tuck-r .${PREFIX}-ping{display:none;}
@media(prefers-reduced-motion:reduce){.${PREFIX}-fab{transition:none;}.${PREFIX}-ping{animation:none;}}
@media(max-width:480px){.${PREFIX}-panel{width:100vw;}.${PREFIX}-fab{right:16px;bottom:80px;}}`;

  const st = document.createElement("style");
  st.setAttribute("data-aiw", "1");
  st.textContent = css;
  document.head.appendChild(st);

  /* ---------- SVG ---------- */
  const SP = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.6L18.5 9.4l-4.7 1.9L12 16l-1.8-4.7L5.5 9.4l4.7-1.8L12 3z"/><path d="M19 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8z"/></svg>';
  const XI = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  const MIC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#334155" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg>';
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const SEND = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>';

  /* ---------- DOM ---------- */
  const root = document.createElement("div");
  root.id = PREFIX;
  root.innerHTML =
    `<button class="${PREFIX}-fab" aria-label="Assistant IA" data-fab><span class="${PREFIX}-ping"></span>${SP}` +
      (RECO.length ? `<span class="${PREFIX}-badge">${RECO.length}</span>` : "") + "</button>" +
    `<div class="${PREFIX}-ov" data-ov></div>` +
    `<aside class="${PREFIX}-panel" role="dialog" aria-label="Assistant IA">` +
      `<div class="${PREFIX}-head"><div class="${PREFIX}-head-l"><span class="${PREFIX}-logo">${SP}</span>` +
        `<div><div class="${PREFIX}-title">Assistant IA</div><div class="${PREFIX}-sub">${esc(APP)}</div></div></div>` +
        `<button class="${PREFIX}-x" data-x>${XI}</button></div>` +
      `<div class="${PREFIX}-tabs"><button class="${PREFIX}-tab is-on" data-tab="chat">Assistant</button>` +
        `<button class="${PREFIX}-tab" data-tab="reco">Recommandations${RECO.length ? ` <span class="${PREFIX}-pill">${RECO.length}</span>` : ""}</button></div>` +
      `<section class="${PREFIX}-pane is-on" data-pane="chat">` +
        `<div class="${PREFIX}-msgs" data-msgs></div>` +
        `<div class="${PREFIX}-chips" data-chips></div>` +
        `<form class="${PREFIX}-input" data-form><input data-text placeholder="Pose ta question…" autocomplete="off"/>${SR ? `<button class="${PREFIX}-mic" type="button" data-mic aria-label="Dicter la question">${MIC}</button>` : ""}<button class="${PREFIX}-send" type="submit" aria-label="Envoyer">${SEND}</button></form>` +
        `<div class="${PREFIX}-foot">${esc(config.footer || "Maquette — réponses simulées · branchement LLM à venir")}</div>` +
      `</section>` +
      `<section class="${PREFIX}-pane" data-pane="reco"><div class="${PREFIX}-recolist" data-recolist></div></section>` +
    `</aside>`;
  document.body.appendChild(root);

  const msgs = root.querySelector("[data-msgs]");
  const chips = root.querySelector("[data-chips]");
  const input = root.querySelector("[data-text]");
  const rl = root.querySelector("[data-recolist]");

  function renderReco(list) {
    rl.innerHTML = (list || []).map((r) =>
      `<div class="${PREFIX}-rc"><div class="${PREFIX}-rc-h"><span class="${PREFIX}-rc-ic">${esc(r.icon || "💡")}</span>` +
      `<span class="${PREFIX}-rc-t">${esc(r.title)}</span>${r.tag ? `<span class="${PREFIX}-rc-tag">${esc(r.tag)}</span>` : ""}</div>` +
      `<div class="${PREFIX}-rc-x">${esc(r.text)}</div>` +
      `<div class="${PREFIX}-rc-act"><button class="${PREFIX}-rc-btn" data-ask="${esc(r.title)}">Demander à l’IA</button>` +
      `<button class="${PREFIX}-rc-btn ghost" data-ignore>Ignorer</button></div></div>`
    ).join("") || `<div style="color:#94a3b8;font-size:13px;text-align:center;padding:24px">Aucune recommandation pour le moment.</div>`;
    const n = (list || []).length;
    root.querySelectorAll(`.${PREFIX}-pill`).forEach((p) => { p.textContent = String(n); p.style.display = n ? "" : "none"; });
  }
  renderReco(RECO);
  // Recommandations réelles (lecture API) : remplacent les statiques une fois chargées.
  if (typeof config.loadReco === "function") {
    Promise.resolve().then(() => config.loadReco()).then((list) => { if (Array.isArray(list)) renderReco(list); }).catch(() => {});
  }

  chips.innerHTML = PROMPTS.map((p) => `<button class="${PREFIX}-chip">${esc(p)}</button>`).join("");

  /* ---------- Logique ---------- */
  function open(tab) { root.classList.add("open"); if (tab) setTab(tab); const b = root.querySelector(`.${PREFIX}-badge`); if (b) b.style.display = "none"; setTimeout(() => input && input.focus(), 350); }
  function close() { root.classList.remove("open"); }
  function setTab(name) {
    root.querySelectorAll(`.${PREFIX}-tab`).forEach((t) => t.classList.toggle("is-on", t.dataset.tab === name));
    root.querySelectorAll(`.${PREFIX}-pane`).forEach((p) => p.classList.toggle("is-on", p.dataset.pane === name));
  }
  function add(text, who) { const d = document.createElement("div"); d.className = `${PREFIX}-msg ${who}`; d.textContent = text; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d; }
  function reply(q) {
    const lc = (q || "").toLowerCase();
    const found = REPLIES.find((r) => (r.k || []).some((k) => lc.indexOf(k) !== -1));
    return found ? found.a
      : `Bonne question. D’après les données de ${APP}, voici ce que je te suggère :\n\n• je repère les écarts par rapport à tes objectifs,\n• je te propose 1 à 2 actions concrètes pour améliorer ton projet.\n\nOuvre l’onglet « Recommandations » pour les pistes prioritaires du moment.`;
  }
  // Actions proposées (ex. « Confirmer l'envoi ») : une seule série active à la fois.
  let pendingActs = null, pendingList = null;
  function disarm() { if (pendingActs) { pendingActs.querySelectorAll("button").forEach((b) => { b.disabled = true; }); pendingActs = null; pendingList = null; } }
  const YES = /^(oui|ouais|ok|okay|d accord|daccord|vas y|go|confirme|confirmer|je confirme|valide|envoie|enregistre|c est bon|parfait)\b/;
  const NO = /^(non|annule|annuler|stop|laisse|pas maintenant|attends)\b/;
  function plainLc(q) { return String(q || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim(); }
  function addActions(actions) {
    const bar = document.createElement("div"); bar.className = `${PREFIX}-acts`;
    actions.forEach((a) => {
      const b = document.createElement("button"); b.type = "button";
      b.className = `${PREFIX}-rc-btn${a.ghost ? " ghost" : ""}`; b.textContent = a.label;
      b.addEventListener("click", () => runAction(a, bar));
      bar.appendChild(b);
    });
    msgs.appendChild(bar); msgs.scrollTop = msgs.scrollHeight; pendingActs = bar; pendingList = actions;
  }
  function runAction(a, bar) {
    if (bar !== pendingActs) return; // anti double-clic / action périmée
    disarm(); add(a.label, "me");
    const t = add("Traitement…", "bot typing");
    Promise.resolve().then(() => {
      // Action de navigation : { label, go: "/domus/..." } → ouvre l'écran (config.navigate sinon URL).
      if (a.go) { if (typeof config.navigate === "function") config.navigate(a.go); else window.location.assign(a.go); return a.goText || "J’ouvre l’écran."; }
      return typeof a.run === "function" ? a.run() : "Annulé : rien n’a été fait.";
    })
      .catch((e) => `L’action a échoué : ${e && e.message ? e.message : "erreur inconnue"}`)
      .then((res) => { t.remove(); showAnswer(res); });
  }
  // Réponse = texte, ou { text, actions:[{ label, run, ghost }] }.
  function showAnswer(res) {
    const r = res && typeof res === "object" ? res : { text: String(res || "") };
    typeOut(add("", "bot"), String(r.text || ""), () => { if (Array.isArray(r.actions) && r.actions.length) addActions(r.actions); });
  }
  function send(q) {
    q = (q || input.value || "").trim(); if (!q) return;
    // « oui » / « non » tapés = clic sur Confirmer / Annuler de la dernière proposition.
    if (pendingList && pendingActs) {
      const lc = plainLc(q);
      const yes = YES.test(lc) && lc.split(" ").length <= 4;
      const no = NO.test(lc) && lc.split(" ").length <= 4;
      if (yes || no) {
        const act = yes ? pendingList.find((a) => !a.ghost) : pendingList.find((a) => a.ghost);
        if (act) { input.value = ""; runAction(act, pendingActs); return; }
      }
    }
    disarm(); add(q, "me"); input.value = "";
    const t = add("L’assistant réfléchit…", "bot typing");
    // config.respond(q) : réponse asynchrone (lecture des API de l'app) ; sinon réponses statiques.
    const answer = typeof config.respond === "function"
      ? Promise.resolve().then(() => config.respond(q)).catch(() => "Je n’ai pas pu lire les données pour le moment. Vérifie ta connexion et réessaie.")
      : new Promise((res) => setTimeout(() => res(reply(q)), 620));
    answer.then((res) => { t.remove(); showAnswer(res); });
  }
  function typeOut(node, text, done) {
    let i = 0; node.classList.remove("typing");
    (function tick() {
      node.textContent = text.slice(0, i); msgs.scrollTop = msgs.scrollHeight;
      if (i < text.length) { i += Math.max(2, Math.round(text.length / 90)); setTimeout(tick, 14); }
      else { node.textContent = text; if (done) done(); }
    })();
  }

  /* ---------- Bulle déplaçable / languette ---------- */
  const fab = root.querySelector("[data-fab]");
  let FAB = 58, VIS = 28; const MARGIN = 16, TH = 6, EDGE = 4;
  const KEY = PREFIX + ":" + APP + ":fab";
  let fs = null, suppress = false, tapT = 0, lastTap = 0;
  try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && (v.side === "l" || v.side === "r") && isFinite(v.yr)) fs = { side: v.side, yr: +v.yr, tuck: !!v.tuck, mini: !!v.mini }; } catch (e) { fs = null; }
  function saveFab() { try { localStorage.setItem(KEY, JSON.stringify(fs)); } catch (e) {} }
  function applyMini(m) { fab.classList.toggle("mini", m); FAB = m ? 36 : 58; VIS = m ? 18 : 28; }
  function toggleMini() {
    if (!fs) { const r = fab.getBoundingClientRect(); fs = { side: r.left + FAB / 2 < window.innerWidth / 2 ? "l" : "r", yr: r.top / window.innerHeight, tuck: false, mini: false }; }
    fs.mini = !fs.mini; applyMini(fs.mini); placeFab(); saveFab();
  }
  fab.addEventListener("contextmenu", (e) => e.preventDefault());
  function insets() {
    const p = document.createElement("div");
    p.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
    root.appendChild(p); const c = getComputedStyle(p);
    const r = { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 };
    p.remove(); return r;
  }
  function yBounds() {
    const i = insets(), bm = (window.innerWidth <= 480 ? 80 : 22) + i.b;
    const min = MARGIN + i.t, max = Math.max(min, window.innerHeight - FAB - bm);
    return { min, max, i };
  }
  function setPos(x, y) { fab.style.right = "auto"; fab.style.bottom = "auto"; fab.style.left = x + "px"; fab.style.top = y + "px"; }
  function placeFab() {
    if (!fs) return;
    const b = yBounds(), vw = window.innerWidth;
    const y = Math.min(b.max, Math.max(b.min, fs.yr * window.innerHeight));
    const x = fs.tuck ? (fs.side === "l" ? -(FAB - VIS) : vw - VIS) : (fs.side === "l" ? MARGIN + b.i.l : vw - FAB - MARGIN - b.i.r);
    fab.classList.toggle("tuck-l", fs.tuck && fs.side === "l");
    fab.classList.toggle("tuck-r", fs.tuck && fs.side === "r");
    setPos(x, y);
  }
  let drag = null;
  fab.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const r = fab.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false, lt: 0, longDone: false };
    drag.lt = setTimeout(() => { if (drag && !drag.moved) { drag.longDone = true; toggleMini(); } }, 500);
    try { fab.setPointerCapture(e.pointerId); } catch (err) {}
  });
  fab.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved) { if (Math.hypot(dx, dy) < TH) return; drag.moved = true; clearTimeout(drag.lt); fab.classList.add("drag"); fab.classList.remove("tuck-l", "tuck-r"); }
    const b = yBounds();
    setPos(Math.min(window.innerWidth - VIS, Math.max(-(FAB - VIS), drag.ox + dx)), Math.min(b.max, Math.max(b.min, drag.oy + dy)));
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; clearTimeout(d.lt);
    try { fab.releasePointerCapture(e.pointerId); } catch (err) {}
    if (!d.moved) { if (d.longDone) { suppress = true; setTimeout(() => { suppress = false; }, 80); } return; }
    suppress = true; setTimeout(() => { suppress = false; }, 80);
    fab.classList.remove("drag");
    const r = fab.getBoundingClientRect(), vw = window.innerWidth;
    const side = r.left + FAB / 2 < vw / 2 ? "l" : "r";
    const tuck = r.left < EDGE || r.right > vw - EDGE;
    fs = { side, yr: r.top / window.innerHeight, tuck, mini: !!(fs && fs.mini) };
    placeFab(); saveFab();
  }
  fab.addEventListener("pointerup", endDrag);
  fab.addEventListener("pointercancel", endDrag);
  function onFabClick(e) {
    if (suppress) { suppress = false; return; }
    if (e.detail === 0) { clearTimeout(tapT); lastTap = 0; if (fs && fs.tuck) { fs.tuck = false; placeFab(); saveFab(); } open(); return; }
    const now = Date.now();
    if (lastTap && now - lastTap < 350) { clearTimeout(tapT); lastTap = 0; toggleMini(); return; }
    if (fs && fs.tuck) { fs.tuck = false; lastTap = 0; placeFab(); saveFab(); return; }
    lastTap = now;
    clearTimeout(tapT); tapT = setTimeout(() => { lastTap = 0; open(); }, 350);
  }
  const onResize = () => placeFab();
  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", onResize);
  if (fs && fs.mini) applyMini(true);
  placeFab();

  /* ---------- Évènements ---------- */
  fab.addEventListener("click", onFabClick);
  root.querySelector("[data-ov]").addEventListener("click", close);
  root.querySelector("[data-x]").addEventListener("click", close);
  root.querySelectorAll(`.${PREFIX}-tab`).forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));
  root.querySelector("[data-form]").addEventListener("submit", (e) => { e.preventDefault(); send(); });
  // Dictée vocale (reconnaissance du navigateur, gratuite ; bouton masqué si non supportée).
  const micBtn = root.querySelector("[data-mic]");
  let rec = null;
  if (micBtn && SR) {
    micBtn.addEventListener("click", () => {
      if (rec) { rec.stop(); return; }
      try {
        rec = new SR(); rec.lang = config.lang || "fr-FR"; rec.interimResults = true; rec.maxAlternatives = 1;
        micBtn.classList.add("on");
        rec.onresult = (ev) => {
          const r = ev.results[ev.results.length - 1];
          input.value = Array.from(ev.results).map((x) => x[0].transcript).join(" ");
          if (r.isFinal) { const q = input.value; rec.stop(); send(q); }
        };
        rec.onerror = () => { add("Je n’ai pas pu utiliser le micro. Vérifie l’autorisation du navigateur.", "bot"); };
        rec.onend = () => { micBtn.classList.remove("on"); rec = null; };
        rec.start();
      } catch (e) { micBtn.classList.remove("on"); rec = null; }
    });
  }
  chips.addEventListener("click", (e) => { const c = e.target.closest(`.${PREFIX}-chip`); if (c) send(c.textContent); });
  rl.addEventListener("click", (e) => {
    const b = e.target.closest(`.${PREFIX}-rc-btn`); if (!b) return;
    if (b.dataset.ask != null) { setTab("chat"); send(`À propos de : ${b.dataset.ask} — que me recommandes-tu ?`); }
    else { const card = b.closest(`.${PREFIX}-rc`); if (card) card.style.display = "none"; }
  });
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  add(GREET, "bot");

  // API publique optionnelle
  window.AIW = { open, close, recommend: () => open("reco"), ask: (q) => { open("chat"); send(q); } };

  return function unmount() {
    document.removeEventListener("keydown", onKey);
    if (rec) { try { rec.abort(); } catch (e) { /* ignore */ } }
    clearTimeout(tapT);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("orientationchange", onResize);
    root.remove(); st.remove();
    if (window.AIW) delete window.AIW;
  };
}

// ── Recours LLM (Groq, offre gratuite) ──────────────────────────────────
// Si l'assistant local ne comprend pas la phrase, le backend demande au LLM de la
// reformuler en UNE commande du catalogue (HELP) de l'app. Le LLM ne voit que la
// phrase et ce catalogue : aucune donnée métier. La commande obtenue repasse par
// l'assistant local (mêmes lectures API, mêmes récapitulatifs, même « Confirmer »).
const NOT_UNDERSTOOD = /^Je n[’']ai pas compris/;
const textOf = (r) => (typeof r === "string" ? r : r && r.text) || "";
const withNote = (r, note) => (typeof r === "string" ? note + r : { ...r, text: note + textOf(r) });

export function withLlmFallback(respond, { app, catalog = "", rewrite } = {}) {
  return async (q) => {
    const first = await respond(q);
    if (typeof rewrite !== "function" || !NOT_UNDERSTOOD.test(textOf(first))) return first;
    let r = null;
    try {
      r = await rewrite({ app, question: String(q).slice(0, 500), catalog: String(catalog).slice(0, 6000) });
    } catch {
      r = null;
    }
    if (r && r.command) {
      const second = await respond(r.command);
      if (textOf(second) && !NOT_UNDERSTOOD.test(textOf(second))) return withNote(second, `J’ai compris : « ${r.command} »\n\n`);
    }
    if (r && r.reason === "quota") return withNote(first, "Le quota gratuit de l’IA est atteint pour le moment : je réponds en mode simple.\n\n");
    return first;
  };
}

export default mountAiWidget;
