export const getMode = () => { try { return localStorage.getItem("circle-mode") || "system"; } catch { return "system"; } };
export const resolve = m => (m === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : m);
export const initTheme = () => { document.documentElement.dataset.theme = resolve(getMode()); };
// Circular "ripple" reveal from the toggle button using the View Transitions API (falls back to an instant swap).
export function setMode(mode, evt) {
  try { localStorage.setItem("circle-mode", mode); } catch {}
  const apply = () => { document.documentElement.dataset.theme = resolve(mode); };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";
  if (!document.startViewTransition || calm || !evt) return apply();
  const x = evt.clientX, y = evt.clientY, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(apply).ready.then(() => document.documentElement.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
    { duration: 700, easing: "cubic-bezier(.4,0,.2,1)", pseudoElement: "::view-transition-new(root)" }));
}
