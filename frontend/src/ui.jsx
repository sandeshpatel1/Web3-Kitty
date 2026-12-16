import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";

export const spring = { type: "spring", bounce: 0, duration: 0.45 };
export const inr = p => "₹" + (Number(p) / 100).toLocaleString("en-IN");
export const useForm = init => {
  const [v, s] = useState(init);
  return [v, k => e => s(o => ({ ...o, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value })), s];
};
export const Field = ({ label, hint, ...p }) => <label className="field"><span>{label}</span><input {...p} />{hint && <em>{hint}</em>}</label>;
export const Btn = ({ children, ghost, ...p }) => (
  <motion.button className={"btn" + (ghost ? " ghost" : "")} whileTap={{ scale: 0.96 }} whileHover={{ y: -1 }} transition={{ duration: 0.12 }} {...p}>{children}</motion.button>);

export function Logo({ small }) {
  return <span className="logo"><i className="orb" />{!small && <b>Circle</b>}</span>;
}
export function useOutside(ref, fn) {
  useEffect(() => {
    const h = e => ref.current && !ref.current.contains(e.target) && fn();
    document.addEventListener("pointerdown", h);
    return () => document.removeEventListener("pointerdown", h);
  }, []);
}
export function Dropdown({ button, children, width = 300 }) {
  const [open, setOpen] = useState(false), ref = useRef();
  useOutside(ref, () => setOpen(false));
  return (
    <div className="dd" ref={ref}>
      {button(open, () => setOpen(o => !o))}
      <AnimatePresence>{open && (
        <motion.div className="pop glass" style={{ width, transformOrigin: "top right" }} onClick={() => setOpen(false)}
          initial={{ opacity: 0, y: -10, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }}
          transition={{ type: "spring", bounce: 0.2, duration: 0.35 }}>{children}</motion.div>)}</AnimatePresence>
    </div>);
}
// Card with 3D tilt + cursor-following light (the .lit class paints the glow)
export function Tilt({ children, className = "", ...p }) {
  const x = useMotionValue(0), y = useMotionValue(0);
  const rx = useSpring(useTransform(y, [-0.5, 0.5], [6, -6]), { stiffness: 220, damping: 22 });
  const ry = useSpring(useTransform(x, [-0.5, 0.5], [-6, 6]), { stiffness: 220, damping: 22 });
  const calm = useReducedMotion() || document.documentElement.dataset.motion === "reduced";
  if (calm) return <div className={className + " lit"} {...p}>{children}</div>;
  return (
    <motion.div className={className + " lit"} style={{ rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      onPointerMove={e => { const b = e.currentTarget.getBoundingClientRect(); x.set((e.clientX - b.left) / b.width - 0.5); y.set((e.clientY - b.top) / b.height - 0.5); }}
      onPointerLeave={() => { x.set(0); y.set(0); }} {...p}>{children}</motion.div>);
}
export const Switch = ({ on, set }) => (
  <button type="button" role="switch" aria-checked={on} className={"switch" + (on ? " on" : "")} onClick={() => set(!on)}>
    <motion.i layout transition={{ type: "spring", stiffness: 500, damping: 32 }} /></button>);
export function Ring2({ pct, size = 64, stroke = 6 }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, m = size / 2;
  return (
    <svg width={size} height={size} className="pring" aria-label={`${pct}% complete`}>
      <defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--a1)" /><stop offset="1" stopColor="var(--a2)" /></linearGradient></defs>
      <circle cx={m} cy={m} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
      <motion.circle cx={m} cy={m} r={r} fill="none" stroke="url(#pg)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c}
        initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct / 100) }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} transform={`rotate(-90 ${m} ${m})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ptxt">{pct}%</text>
    </svg>);
}
export const Note = ({ err, msg }) => (
  <AnimatePresence>{(err || msg) && (
    <motion.p key={err || msg} role="status" className={err ? "err" : "ok"} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>{err || msg}</motion.p>)}</AnimatePresence>);
