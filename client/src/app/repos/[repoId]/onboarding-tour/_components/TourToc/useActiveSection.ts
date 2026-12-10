/* useActiveSection — which section the "On this page" list marks as current: the
   topmost section (in `ids` order) whose card header is in the upper part of the
   viewport. Keeps the last value while no card is there. */
import React from "react";

/** The band below the viewport top that counts as "in view" (bottom 60% excluded). */
const ROOT_MARGIN = "0px 0px -60% 0px";

export function useActiveSection(ids: readonly string[]): string {
  const [active, setActive] = React.useState<string>(ids[0] ?? "");

  React.useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        const top = ids.find((id) => visible.has(id));
        if (top) setActive(top);
      },
      { rootMargin: ROOT_MARGIN },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids]);

  return active;
}
