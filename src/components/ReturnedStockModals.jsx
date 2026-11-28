import React from "react";
import SaleLinkInput, { saleDateIso } from "./SaleLinkInput";

/* Returned Stock — physical check + explanation.
   ReturnCheckModal: the admin ticks the returned items he could NOT find in the office → staff are asked to explain each one.
   ExplainMissingReturnModal: staff say what happened to it (resold / handed over / lost) — the return's Stock Status is then updated. */

const inp = { width: "100%", padding: "9px 12px", borderRadius: 9, border: "1.5px solid #e2e8f0", fontSize: 13, fontFamily: "inherit", outline: "none", boxSizing: "border-box" };
const lbl = { display: "block", fontSize: 11, fontWeight: 700, color: "#374151", marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.05em" };
const shade = { position: "fixed", inset: 0, zIndex: 320, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const dayText = (raw) => {
  if (!raw) return "";
  try { return new Date(raw).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); } catch { return String(raw); }
};

export function ReturnCheckModal({ rows, askedIds = [], onClose, onSubmit }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [checkedOn, setCheckedOn] = React.useState(todayIso);
  const [missing, setMissing] = React.useState({});
  const [q, setQ] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const shown = rows.filter(r => !q.trim() || `${r.customer} ${r.item}`.toLowerCase().includes(q.trim().toLowerCase()));
  const picked = rows.filter(r => missing[r.id]);
  const present = rows.filter(r => !missing[r.id] && !askedIds.includes(r.id));   // not ticked = seen on the shelf → verified
  const submit = async () => {
    if (saving || !checkedOn || checkedOn > todayIso) return;
    setSaving(true);
    await onSubmit(picked, present, checkedOn);
    setSaving(false);
  };
  return (
    <div style={shade}>
      <div style={{ background: "white", borderRadius: 16, width: "100%", maxWidth: 560, maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 24px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "16px 20px 10px" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a", flex: 1 }}>🔍 Check returned stock</div>
            <button onClick={onClose} style={{ border: "none", background: "transparent", fontSize: 18, cursor: "pointer", color: "#94a3b8" }}>✕</button>
          </div>
          <div style={{ fontSize: 12, color: "#64748b", lineHeight: 1.45, margin: "4px 0 10px" }}>
            These are the {rows.length} returned item{rows.length !== 1 ? "s" : ""} the system says are <b>in the office</b>. Look for each one on the shelf and <b>tick the ones you could not find</b> — staff will be asked to explain those. Every item you leave unticked is saved as <b>✓ verified in stock</b> on the date below.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <span style={{ ...lbl, margin: 0 }}>Checked on</span>
            <input type="date" max={todayIso} value={checkedOn} onChange={e => setCheckedOn(e.target.value)} style={{ ...inp, width: "auto" }} />
          </div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search customer or item…" style={inp} />
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: "0 20px" }}>
          {shown.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>Nothing to check.</div>}
          {shown.map(r => {
            const asked = askedIds.includes(r.id);
            const on = !!missing[r.id];
            return (
              <label key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", marginBottom: 6, borderRadius: 10, cursor: asked ? "default" : "pointer",
                border: "1.5px solid " + (on ? "#fca5a5" : "#e5eaf1"), background: on ? "#fef2f2" : asked ? "#f8fafc" : "white", opacity: asked ? 0.6 : 1 }}>
                <input type="checkbox" disabled={asked} checked={on} onChange={e => setMissing(m => ({ ...m, [r.id]: e.target.checked }))} style={{ width: 18, height: 18, accentColor: "#dc2626", flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 800, color: "#0f172a", textTransform: "uppercase" }}>{r.item || "—"}</div>
                  <div style={{ fontSize: 11, color: "#64748b" }}>
                    <span style={{ textTransform: "uppercase" }}>{r.customer || "—"}</span>{r.receivedDate ? " · received " + dayText(r.receivedDate) : ""}
                  </div>
                </div>
                {asked ? <span style={{ fontSize: 10.5, fontWeight: 800, color: "#b91c1c" }}>already asked</span> : on ? <span style={{ fontSize: 11, fontWeight: 800, color: "#b91c1c" }}>Not found</span> : <span style={{ fontSize: 11, fontWeight: 700, color: "#166534" }}>✓ Here</span>}
              </label>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 10, padding: "12px 20px 16px", borderTop: "1px solid #f1f5f9" }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px 0", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
          <button onClick={submit} disabled={saving || (!picked.length && !present.length)}
            style={{ flex: 1.8, padding: "10px 0", borderRadius: 9, border: "none", background: picked.length ? "#b91c1c" : "#166534", color: "white", fontWeight: 800, fontSize: 13, cursor: saving ? "default" : "pointer", opacity: saving || (!picked.length && !present.length) ? 0.5 : 1, fontFamily: "inherit" }}>
            {saving ? "Saving…" : picked.length
              ? "Save check — " + present.length + " verified, ask staff about " + picked.length
              : "Save check — all " + present.length + " verified ✓"}
          </button>
        </div>
      </div>
    </div>
  );
}

const OUTCOMES = [
  { id: "resold", label: "Resold to a customer", who: "Who bought it", needWho: true },
  { id: "handed", label: "Handed over to someone", who: "Handed over to", needWho: true },
  { id: "lost",   label: "Lost / damaged / cannot find", who: "Details (optional)", needWho: false },
];

export function ExplainMissingReturnModal({ request, ret, who = "", isAdmin = false, sales = [], onClose, onSave, onFound }) {
  const today = new Date().toISOString().slice(0, 10);
  const [outcome, setOutcome] = React.useState("resold");
  const [name, setName] = React.useState("");
  const [saleId, setSaleId] = React.useState("");   // the sale it was resold in (when "Resold to a customer" and one is picked)
  const [date, setDate] = React.useState(today);
  const [staff, setStaff] = React.useState(who);
  const [note, setNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const O = OUTCOMES.find(o => o.id === outcome) || OUTCOMES[0];
  const canSave = date && date <= today && staff.trim() && (!O.needWho || name.trim()) && (outcome !== "lost" || name.trim() || note.trim());
  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    await onSave({ outcome, who: name.trim(), happenedOn: date, explanation: note.trim(), by: staff.trim(), saleId: outcome === "resold" ? saleId : "" });
    setSaving(false);
  };
  return (
    <div style={shade}>
      <div style={{ background: "white", borderRadius: 16, padding: 22, maxWidth: 400, width: "94%", maxHeight: "92vh", overflowY: "auto", boxShadow: "0 24px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>⚠ Returned item not found</div>
        <div style={{ padding: "9px 12px", borderRadius: 10, background: "#fef2f2", border: "1px solid #fecaca", fontSize: 12, color: "#7f1d1d", lineHeight: 1.5, marginBottom: 14 }}>
          <b style={{ textTransform: "uppercase" }}>{request.itemName || (ret && ret.item) || "Item"}</b> — returned by <span style={{ textTransform: "uppercase" }}>{request.customer || (ret && ret.customer) || "—"}</span>
          {ret && ret.receivedDate ? <> (received {dayText(ret.receivedDate)})</> : null}.<br />
          The system says it is in the office, but it was not found{request.askedBy ? " when " + request.askedBy + " checked" : " in the stock check"}{request.askedAt ? " on " + dayText(request.askedAt) : ""}. Please tell us what happened to it.
        </div>
        <div style={{ marginBottom: 12 }}>
          <label style={lbl}>What happened</label>
          <select value={outcome} onChange={e => { setOutcome(e.target.value); setSaleId(""); }} style={inp}>
            {OUTCOMES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </div>
        <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
          <div style={{ flex: 1.3 }}>
            <label style={lbl}>{O.who}</label>
            {outcome === "resold"
              ? <SaleLinkInput sales={sales} value={name} onChange={setName} linkedId={saleId} style={inp} placeholder="Name — type to find the sale"
                  onPick={x => { setSaleId(x ? x.id : ""); const d = x ? saleDateIso(x.date) : ""; if (d && d <= today) setDate(d); }} />
              : <input value={name} onChange={e => setName(e.target.value)} placeholder={O.needWho ? "Name" : ""} style={inp} />}
          </div>
          <div style={{ flex: 1 }}>
            <label style={lbl}>Date</label>
            <input type="date" max={today} value={date} onChange={e => setDate(e.target.value)} style={inp} />
          </div>
        </div>
        <div style={{ marginBottom: 12 }}>
          <label style={lbl}>Your name</label>
          <input value={staff} onChange={e => setStaff(e.target.value)} placeholder="Staff name" style={inp} />
        </div>
        <div style={{ marginBottom: 16 }}>
          <label style={lbl}>Note{outcome === "lost" ? " (say what you know)" : " (optional)"}</label>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Sold at the counter, forgot to update" style={inp} />
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px 0", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Later</button>
          <button onClick={save} disabled={!canSave || saving}
            style={{ flex: 1.4, padding: "10px 0", borderRadius: 9, border: "none", background: "#b91c1c", color: "white", fontWeight: 700, fontSize: 13, cursor: canSave && !saving ? "pointer" : "default", opacity: canSave && !saving ? 1 : 0.55, fontFamily: "inherit" }}>
            {saving ? "Saving…" : "Save explanation"}
          </button>
        </div>
        {onFound && (
          <button onClick={onFound} style={{ marginTop: 10, width: "100%", padding: "7px 0", borderRadius: 9, border: "1px dashed #cbd5e1", background: "transparent", color: "#64748b", fontWeight: 700, fontSize: 11.5, cursor: "pointer", fontFamily: "inherit" }}>
            {isAdmin ? "It was found in the office — cancel this request" : "I found it in the office — close this request"}
          </button>
        )}
      </div>
    </div>
  );
}

/* Verify one returned item (or a few) as seen in stock, on a date you choose (today by default). */
export function VerifyStockModal({ title, who = "", onClose, onSave }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const [date, setDate] = React.useState(todayIso);
  const [saving, setSaving] = React.useState(false);
  const ok = date && date <= todayIso;
  return (
    <div style={shade}>
      <div style={{ background: "white", borderRadius: 16, padding: 22, maxWidth: 340, width: "92%", boxShadow: "0 24px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "#0f172a", marginBottom: 6 }}>✓ Verified in stock</div>
        <div style={{ fontSize: 12, color: "#475569", lineHeight: 1.5, marginBottom: 12 }}>
          <b style={{ textTransform: "uppercase" }}>{title}</b><br />I saw this item in the office. It is saved with the date{who ? " and your name (" + who + ")" : ""}, so it can be checked again later.
        </div>
        <label style={lbl}>Date checked</label>
        <input type="date" max={todayIso} value={date} onChange={e => setDate(e.target.value)} style={{ ...inp, marginBottom: 16 }} />
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px 0", borderRadius: 9, border: "1px solid #e2e8f0", background: "white", color: "#374151", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>Cancel</button>
          <button disabled={!ok || saving} onClick={async () => { setSaving(true); await onSave(date); setSaving(false); }}
            style={{ flex: 1.4, padding: "10px 0", borderRadius: 9, border: "none", background: "#166534", color: "white", fontWeight: 800, fontSize: 13, cursor: ok && !saving ? "pointer" : "default", opacity: ok && !saving ? 1 : 0.5, fontFamily: "inherit" }}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}
