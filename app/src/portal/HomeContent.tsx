// Renders the practice's home page content (see homeContent.ts). Text only: no HTML from the practice reaches the page.
import { Inline, parseHome } from "./homeContent";

const runs = (parts: Inline[]) => parts.map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a> : <span key={i}>{p.text}</span>));
const day = (iso: string) => { const d = new Date(`${iso}T12:00:00`); return isNaN(+d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }); };

export function HomeContent({ source }: { source?: string }) {
  const blocks = parseHome(source || "");
  if (!blocks.length) return null;
  return (
    <section className="px-card px-home" aria-label="From your accountant">
      {blocks.map((b, i) =>
        b.kind === "heading" ? <h2 key={i}>{b.text}</h2>
        : b.kind === "para" ? <p key={i}>{runs(b.parts)}</p>
        : b.kind === "list" ? <ul key={i}>{b.items.map((it, j) => <li key={j}>{runs(it)}</li>)}</ul>
        : (
          <div key={i} className="px-news">
            <h2>News</h2>
            <ul className="px-news-list">{b.items.map((n, j) => <li key={j}><time dateTime={n.date}>{day(n.date)}</time> {runs(n.parts)}</li>)}</ul>
          </div>
        ))}
    </section>
  );
}
