// Accessibilite commune des fenetres (.modal-scrim) : focus a l ouverture et rendu au declencheur,
// Echap ferme la fenetre du dessus, aria-labelledby automatique. Copie par app (pas de lib partagee).
const SCRIM = ".modal-scrim";
const FOCUSABLE = "input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])";
const open = []; // { el, trigger }
let uid = 0;

function prepare(scrim) {
  const card = scrim.querySelector(".modal-card") || scrim.firstElementChild;
  if (!card) return;
  if (!scrim.getAttribute("role")) scrim.setAttribute("role", "dialog");
  if (!scrim.getAttribute("aria-modal")) scrim.setAttribute("aria-modal", "true");
  if (!scrim.getAttribute("aria-labelledby")) {
    const h = card.querySelector(".modal-head h1, .modal-head h2, .modal-head h3");
    if (h) { if (!h.id) h.id = `modal-title-${++uid}`; scrim.setAttribute("aria-labelledby", h.id); }
  }
  if (card.contains(document.activeElement)) return;
  const trigger = document.activeElement;
  open.push({ el: scrim, trigger });
  if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1");
  const fine = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  const field = fine ? card.querySelector(FOCUSABLE) : null; // mobile : pas de clavier force
  (field || card).focus({ preventScroll: true });
}

function sync() {
  document.querySelectorAll(SCRIM).forEach((s) => { if (!open.some((o) => o.el === s)) prepare(s); });
  for (let i = open.length - 1; i >= 0; i--) {
    if (!open[i].el.isConnected) {
      const { trigger } = open.splice(i, 1)[0];
      if (trigger && trigger.isConnected && typeof trigger.focus === "function") trigger.focus({ preventScroll: true });
    }
  }
}

function closeButton(scrim) {
  const cands = [...scrim.querySelectorAll(".modal-head button, .modal-actions button, button[aria-label]")].filter((b) => !b.disabled);
  const head = cands.find((b) => b.closest(".modal-head") && (() => { const l = (b.getAttribute("aria-label") || b.textContent || "").trim(); return !l || /^(fermer|close|×|✕|x)$/i.test(l); })());
  if (head) return head;
  return cands.find((b) => /^(annuler|fermer|retour|close|cancel)/i.test((b.textContent || "").trim())) || cands.find((b) => b.closest(".modal-head"));
}

if (typeof document !== "undefined" && !window.__modalA11y) {
  window.__modalA11y = true;
  new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const top = open[open.length - 1];
    if (!top || !top.el.isConnected) return;
    const btn = closeButton(top.el);
    if (btn) { e.preventDefault(); btn.click(); }
  });
  sync();
}
