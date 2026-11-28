import React from "react";
import { DESPATCH_SECTIONS, defaultSection, savedSection, allSavedSections, setDespatchOverrides } from "../despatchMessage";
import { dbSaveDespatchSection, dbResetDespatchSection } from "../db";
import { showAlert, showConfirm } from "./PopupHost";

/* DespatchWordingEditor — admin screen to change the wording of the "ready to despatch" WhatsApp message, section by section.
   Customer name, courier, tracking link and arrival time are filled in automatically; everything else here can be edited.
   Saved text is kept per shop (despatch_message_sections) and used for every message sent from then on.
   "Reset to original" puts the built-in wording back. `preview()` builds the full message for a sample customer. */

export default function DespatchWordingEditor({ shop, shopId: rawShopId, user, preview, onClose }) {
  const shopId = String(rawShopId || "").startsWith("ros-india") ? "ros-india" : rawShopId;   // staff see India as "ros-india-staff": same saved wording
  const accent = shop?.accent || "#be185d";
  const sections = DESPATCH_SECTIONS.filter(sec => !(sec.notFor || []).includes(shopId));
  const textFor = (key) => { const sv = savedSection(key, shopId); return (typeof sv === "string" && sv.trim()) ? sv : defaultSection(key, shopId); };
  const [current, setCurrent] = React.useState(sections[0] ? sections[0].key : "");
  const [texts, setTexts] = React.useState(() => Object.fromEntries(sections.map(sec => [sec.key, textFor(sec.key)])));
  const [busy, setBusy] = React.useState(false);
  const taRef = React.useRef(null);
  const who = user?.fullName || user?.name || user?.id || "";
  const signoff = shop?.short ? "ROS " + shop.short : "ROS";

  const isEdited = (key) => typeof savedSection(key, shopId) === "string" && savedSection(key, shopId).trim() !== "";
  const dirty = (key) => String(texts[key] || "").trim() !== String(textFor(key)).trim();
  const sec = sections.find(x => x.key === current) || sections[0];
  const orig = sec ? defaultSection(sec.key, shopId) : "";

  // Full message with the unsaved edits applied, for the preview (the saved wording is put straight back afterwards).
  const { text: previewText, hit } = React.useMemo(() => {
    const keep = allSavedSections(shopId);
    const draft = { ...keep };
    sections.forEach(x => { if (String(texts[x.key] || "").trim()) draft[x.key] = texts[x.key]; });
    let t = "";
    try { setDespatchOverrides(shopId, draft); t = preview(); } finally { setDespatchOverrides(shopId, keep); }
    const sel = sec ? String(texts[sec.key] || "").trim().split("{signoff}").join(signoff) : "";
    return { text: t, hit: sel && t.indexOf(sel) >= 0 ? [t.indexOf(sel), sel.length] : null };
    // eslint-disable-next-line
  }, [texts, current, shopId]);

  const save = async () => {
    if (!sec || busy) return;
    const body = String(texts[sec.key] || "").trim();
    if (!body) { showAlert("This section is empty. Type the wording, or press 'Reset to original' to go back to the built-in text."); return; }
    setBusy(true);
    const same = body === String(orig).trim();
    const res = same ? await dbResetDespatchSection(shopId, sec.key) : await dbSaveDespatchSection(shopId, sec.key, body, who);
    setBusy(false);
    if (res && res.error) { showAlert("Couldn't save: " + res.error + "\n\nIf this is the first time, run despatch_message_sections.sql in Supabase once."); return; }
    const map = allSavedSections(shopId);
    if (same) delete map[sec.key]; else map[sec.key] = body;
    setDespatchOverrides(shopId, map);
    setTexts(t => ({ ...t, [sec.key]: body }));
    showAlert(same ? "Saved — this section is the original wording again." : "Saved. Every despatch message sent from now on uses this wording.");
  };
  const reset = async () => {
    if (!sec || busy) return;
    if (!(await showConfirm("Put the original wording back for \"" + sec.title + "\"? Your edited version will be removed."))) return;
    setBusy(true);
    const res = isEdited(sec.key) ? await dbResetDespatchSection(shopId, sec.key) : { ok: true };
    setBusy(false);
    if (res && res.error) { showAlert("Couldn't reset: " + res.error); return; }
    const map = allSavedSections(shopId); delete map[sec.key]; setDespatchOverrides(shopId, map);
    setTexts(t => ({ ...t, [sec.key]: orig }));
  };
  const insert = (tok) => {
    const el = taRef.current; const v = String(texts[sec.key] || "");
    const a = el ? el.selectionStart : v.length, b = el ? el.selectionEnd : v.length;
    setTexts(t => ({ ...t, [sec.key]: v.slice(0, a) + tok + v.slice(b) }));
  };
  const close = async () => {
    const changed = sections.filter(x => dirty(x.key));
    if (changed.length && !(await showConfirm("You have unsaved changes in " + changed.map(x => '"' + x.title + '"').join(", ") + ". Close without saving?"))) return;
    onClose();
  };

  const isMob = typeof window !== "undefined" && window.innerWidth < 800;
  const btn = (primary, disabled) => ({ padding: "9px 16px", borderRadius: 9, border: primary ? "none" : "1px solid #e2e8f0", background: primary ? accent : "white", color: primary ? "white" : "#374151", fontWeight: 800, fontSize: 12.5, cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1, fontFamily: "inherit" });

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 330, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: isMob ? 0 : 20 }}>
      <div style={{ background: "#f4f6fa", width: "100%", maxWidth: 1080, height: isMob ? "100%" : "90vh", borderRadius: isMob ? 0 : 18, display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 30px 70px rgba(0,0,0,0.35)" }}>
        <div style={{ flexShrink: 0, padding: "14px 18px", background: "linear-gradient(135deg," + accent + "," + accent + "cc)", color: "white", display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>✉️ Despatch message wording</div>
            <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 2 }}>The message customers get when their parcel is ready to despatch · {shop?.name || shopId}. Customer name, courier, tracking and arrival time fill in automatically.</div>
          </div>
          <button onClick={close} title="Close" style={{ width: 30, height: 30, borderRadius: "50%", border: "none", background: "rgba(255,255,255,0.22)", color: "white", fontSize: 18, cursor: "pointer", lineHeight: 1, fontFamily: "inherit" }}>×</button>
        </div>

        <div style={{ flexShrink: 0, display: "flex", gap: 6, overflowX: "auto", padding: "10px 14px", background: "white", borderBottom: "1px solid #e5eaf1" }}>
          {sections.map(x => {
            const on = x.key === (sec && sec.key);
            return (
              <button key={x.key} onClick={() => setCurrent(x.key)}
                style={{ flexShrink: 0, padding: "7px 12px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap",
                  border: "1.5px solid " + (on ? accent : "#dbe3ee"), background: on ? accent + "14" : "white", color: on ? accent : "#475569" }}>
                {x.title}{dirty(x.key) ? " •" : isEdited(x.key) ? " ✎" : ""}
              </button>
            );
          })}
        </div>

        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: isMob ? "column" : "row", gap: 14, padding: 14, overflow: isMob ? "auto" : "hidden" }}>
          {sec && (
            <div style={{ flex: isMob ? "none" : "1 1 50%", minWidth: 0, display: "flex", flexDirection: "column", background: "white", border: "1px solid #e5eaf1", borderRadius: 14, padding: 14 }}>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0f172a" }}>{sec.title}
                {isEdited(sec.key) && <span style={{ marginLeft: 8, fontSize: 10.5, fontWeight: 800, color: "#1d4ed8", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 999, padding: "2px 8px" }}>edited</span>}
              </div>
              <div style={{ fontSize: 11.5, color: "#64748b", margin: "3px 0 8px" }}>{sec.hint}</div>
              <textarea ref={taRef} value={texts[sec.key] || ""} onChange={e => setTexts(t => ({ ...t, [sec.key]: e.target.value }))} spellCheck
                style={{ flex: 1, minHeight: isMob ? 240 : 0, width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: "1.5px solid #e2e8f0", fontSize: 13, lineHeight: 1.5, fontFamily: "inherit", resize: "none", outline: "none" }} />
              <div style={{ fontSize: 10.5, color: "#94a3b8", marginTop: 6, lineHeight: 1.45 }}>
                WhatsApp formatting: <b>*text*</b> is bold. This wording is also used by the Sales page "ready to despatch" message. Keep it short enough to read on a phone.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, alignItems: "center" }}>
                <button onClick={save} disabled={busy || !dirty(sec.key)} style={btn(true, busy || !dirty(sec.key))}>{busy ? "Saving…" : "Save this section"}</button>
                <button onClick={reset} disabled={busy || (!isEdited(sec.key) && !dirty(sec.key))} style={btn(false, busy || (!isEdited(sec.key) && !dirty(sec.key)))}>↺ Reset to original</button>
                {(sec.vars || []).map(v => <button key={v} onClick={() => insert(v)} title="Insert the shop name here" style={{ ...btn(false, false), padding: "7px 10px", fontFamily: "monospace" }}>{v}</button>)}
                {dirty(sec.key) && <span style={{ fontSize: 11, color: "#b45309", fontWeight: 700 }}>Not saved yet</span>}
              </div>
            </div>
          )}

          <div style={{ flex: isMob ? "none" : "1 1 50%", minWidth: 0, display: "flex", flexDirection: "column", background: "white", border: "1px solid #e5eaf1", borderRadius: 14, padding: 14 }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 8 }}>Preview of the full message (sample customer)</div>
            <div style={{ flex: 1, minHeight: isMob ? 300 : 0, overflowY: "auto", background: "#e7f6e4", border: "1px solid #cfe8cb", borderRadius: 12, padding: "12px 14px" }}>
              <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12, lineHeight: 1.5, color: "#0f172a" }}>
                {hit ? <>{previewText.slice(0, hit[0])}<mark ref={el => { if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" }); }} style={{ background: "#fde68a", padding: "0 1px", borderRadius: 3 }}>{previewText.slice(hit[0], hit[0] + hit[1])}</mark>{previewText.slice(hit[0] + hit[1])}</> : previewText}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
