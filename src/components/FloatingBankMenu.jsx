import { useRef, useState, useLayoutEffect, useEffect } from "react";
import { createPortal } from "react-dom";
import { BankMenu as InlineBankMenu } from "./BankLogos";

/* ─────────────────────────────────────────────────────────────────────────
   Floating wrapper around the bank-account picker used in the Sales table.
   The original menu is drawn INSIDE the table cell, so the narrow Date cell / row clipped it and
   some accounts could not be reached. This draws the very same menu on top of everything
   (fixed position, flips upwards near the bottom of the screen) and closes it on outside click / Esc / scroll.
   Same props as BankMenu: value, options, onPick, onClose.
   ───────────────────────────────────────────────────────────────────────── */
export default function BankMenu(props) {
  const anchorRef = useRef(null);
  const boxRef = useRef(null);
  const [pos, setPos] = useState(null);
  const onClose = props.onClose;

  const place = () => {
    const a = anchorRef.current, b = boxRef.current;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const w = b ? b.offsetWidth : 210, h = b ? b.offsetHeight : 280;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    let top = r.bottom + 4;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);   // not enough room below → open upwards
    setPos({ left, top });
  };
  useLayoutEffect(() => { place(); const t = requestAnimationFrame(place); return () => cancelAnimationFrame(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  useEffect(() => {
    const away = (e) => { if (boxRef.current && !boxRef.current.contains(e.target) && onClose) onClose(); };
    const esc = (e) => { if (e.key === "Escape" && onClose) onClose(); };
    const born = Date.now();
    const scr = (e) => { if (Date.now() - born < 400) return; if (boxRef.current && boxRef.current.contains(e.target)) return; if (onClose) onClose(); };   // ignore the scroll that opening itself can cause
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scr, true);
    window.addEventListener("resize", place);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", scr, true); window.removeEventListener("resize", place); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <span ref={anchorRef} style={{ display: "inline-block", width: 0, height: 0, verticalAlign: "top" }} />
      {createPortal(
        <div ref={boxRef} style={{ position: "fixed", zIndex: 10000, top: pos ? pos.top : 0, left: pos ? pos.left : 0, visibility: pos ? "visible" : "hidden", textAlign: "left" }}
          onClick={(e) => e.stopPropagation()}>
          <InlineBankMenu {...props} />
        </div>,
        document.body
      )}
    </>
  );
}
