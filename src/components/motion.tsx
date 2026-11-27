"use client";
import { motion, useReducedMotion, AnimatePresence } from "motion/react";
import { useEffect, useState } from "react";

export function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.35, delay, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}

export function Stagger({ children, className }: { children: React.ReactNode[]; className?: string }) {
  return (
    <div className={className}>
      {children.map((c, i) => <Reveal key={i} delay={Math.min(i * 0.06, 0.3)}>{c}</Reveal>)}
    </div>
  );
}

/** First-visit intro: the doctor's name is revealed, then the overlay slides up. ~1.5 s, skippable, never blocks content. */
export function Intro({ title, subtitle, skip }: { title: string; subtitle: string; skip: string }) {
  const reduce = useReducedMotion();
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (reduce || sessionStorage.getItem("mm_intro")) return;
      sessionStorage.setItem("mm_intro", "1");
    } catch { return; }
    setShow(true);
    const t = setTimeout(() => setShow(false), 1500);
    return () => clearTimeout(t);
  }, [reduce]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div key="intro" aria-hidden className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-paper"
          initial={{ y: 0 }} exit={{ y: "-100%" }} transition={{ duration: 0.4, ease: [0.65, 0, 0.35, 1] }}
          onClick={() => setShow(false)}>
          <motion.p initial={{ opacity: 0, y: 10, clipPath: "inset(0 0 100% 0)" }} animate={{ opacity: 1, y: 0, clipPath: "inset(0 0 0% 0)" }}
            transition={{ duration: 0.4, ease: "easeOut" }} className="text-3xl font-bold text-ink sm:text-4xl">{title}</motion.p>
          <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.35, delay: 0.3 }} className="mt-3 h-[3px] w-24 origin-center rounded bg-crimson" />
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45, duration: 0.3 }} className="mt-3 text-ink-soft">{subtitle}</motion.p>
          <button type="button" onClick={() => setShow(false)} className="btn btn-ghost btn-sm absolute bottom-8">{skip}</button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function DrawnCheck() {
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 52 52" className="h-16 w-16" aria-hidden>
      <circle cx="26" cy="26" r="24" fill="#e6f3ec" />
      <motion.path d="M15 27 l7 7 l15 -16" fill="none" stroke="#1f6f43" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"
        initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.1 }} />
    </svg>
  );
}

export function StepTransition({ stepKey, children }: { stepKey: string | number; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={stepKey} initial={reduce ? false : { opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: -12 }} transition={{ duration: 0.2 }}>
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
