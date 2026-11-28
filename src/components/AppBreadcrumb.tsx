import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";

export type Crumb = { label: string; to?: string };

/** Local + global location cue (Lec3.3 navigation / where you are). */
export function AppBreadcrumb({ items, label = "Breadcrumb" }: { items: Crumb[]; label?: string }) {
  if (items.length === 0) return null;
  return (
    <nav className="sw-breadcrumb" aria-label={label}>
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {index > 0 && <ChevronRight size={16} aria-hidden="true" className="sw-breadcrumb-sep" />}
              {item.to && !last ? (
                <Link to={item.to}>{item.label}</Link>
              ) : (
                <span aria-current={last ? "page" : undefined}>{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
