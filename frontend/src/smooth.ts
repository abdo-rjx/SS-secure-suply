import type Lenis from "lenis";

let instance: Lenis | null = null;

export function setLenis(next: Lenis | null) {
  instance = next;
}

/** Scroll to a page position through Lenis when it is active. */
export function scrollToY(y: number) {
  if (instance) {
    instance.scrollTo(y, { duration: 1.1 });
    return;
  }
  window.scrollTo({ top: y, behavior: "smooth" });
}
