import { useEffect, useRef, useState, type PropsWithChildren } from "react";
import { useStorePreferences } from "../state/storePreferencesContext";

export function ScrollReveal({ children, className = "" }: PropsWithChildren<{ className?: string }>) {
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const { preferences } = useStorePreferences();

  useEffect(() => {
    const node = element.current;
    if (!node) return;
    if (preferences.motion === "reduced" || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { threshold: 0.06, rootMargin: "0px 0px -28px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [preferences.motion]);

  const revealed = visible || preferences.motion === "reduced" || typeof window === "undefined" || !("IntersectionObserver" in window);
  return <div ref={element} className={`scroll-reveal${revealed ? " is-visible" : ""}${className ? ` ${className}` : ""}`}>{children}</div>;
}
