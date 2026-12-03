// A client with none of a kind of work (no tax return, no payroll scheme, no company record): says so, and offers to add one.
import { href, Icon } from "./bits";
import { useIndex } from "./data";

export function ClientWorkEmpty({ module, clientKey }: { module: string; clientKey: string }) {
  const idx = useIndex();
  const c = idx.clientByKey.get(clientKey) as { Title?: string; Kind?: string; CompanyNumber?: string } | undefined;
  if (!c) return <div className="page"><div className="card empty">That client couldn't be found. <a href="#/work">Back to Work</a></div></div>;
  const company = c.Kind === "Ltd" || c.Kind === "LLP" || !!c.CompanyNumber;
  const name = String(c.Title);
  const what = {
    tax: company
      ? { title: "No tax return", text: `${name} is a company, so it has no Self Assessment return. Its accounts and corporation tax are in the working papers.`, add: "Open working papers", to: href("papers", clientKey), icon: "book" as const }
      : { title: "No tax return created", text: `No tax return has been created for ${name}.`, add: "Add one", to: href("tax", clientKey), icon: "plus" as const },
    payroll: { title: "No payroll scheme", text: `${name} doesn't have a payroll scheme yet.`, add: "Add one", to: `#/payroll?add=${encodeURIComponent(clientKey)}`, icon: "plus" as const },
    cosec: { title: "No company record", text: `${name} has no company number, so there is no Co Sec record. Add the company number on the client page.`, add: "Open the client page", to: href("clients", clientKey), icon: "user" as const },
  }[module] || { title: "Nothing here", text: "There is nothing to show for this client.", add: "Client page", to: href("clients", clientKey), icon: "user" as const };
  return (
    <div className="page">
      <a className="crumb" href={href("clients", clientKey)}>{name}</a>
      <div className="card empty cwe" role="status">
        <h2 style={{ margin: "0 0 6px" }}>{what.title}</h2>
        <p style={{ margin: "0 0 14px" }}>{what.text}</p>
        <a className="btn primary" href={what.to}><Icon name={what.icon} size={16} /> {what.add}</a>
      </div>
    </div>
  );
}
