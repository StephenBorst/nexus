// Puts a page's own class on <html> while it is open: the scope of its rules in app/styles (secondary.css).
import { useEffect } from "react";
import "@/styles/secondary.css";

export function useRouteClass(name: string) {
  useEffect(() => {
    document.documentElement.classList.add(name);
    return () => document.documentElement.classList.remove(name);
  }, [name]);
}
