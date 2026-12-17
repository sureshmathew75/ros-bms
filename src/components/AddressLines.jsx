/* One address, one line per row — used everywhere an address is shown, in every shop.
   Display only: the saved address text is never changed.
   - An address typed/pasted on several lines keeps those lines.
   - An address typed on one line with commas is broken at the commas.
   - Empty lines and stray commas are dropped. */
export const addressLines = (value) => {
  const t = String(value == null ? "" : value).replace(/\r/g, "").trim();
  if (!t) return [];
  let parts = t.split(/\n+/);
  if (parts.length === 1) parts = t.split(/\s*[,;]\s*/);
  return parts.map((p) => p.trim().replace(/[,;]+$/, "").trim()).filter(Boolean);
};

export default function AddressLines({ value, pin = false, style }) {
  const lines = addressLines(value);
  if (!lines.length) return null;
  return (
    <span style={{ display: "block", lineHeight: 1.45, ...style }}>
      {lines.map((l, i) => (
        <span key={i} style={{ display: "block" }}>{pin && i === 0 ? "📍 " : ""}{l}</span>
      ))}
    </span>
  );
}
