/** Time for the page itself to choose a better place, before the nearest one is used. */
export const PAUSE_MS = 100;

/** Takes the keyboard and screen readers to a place, also when nobody can press it, such as a heading. */
export function moveTo(element: HTMLElement | null | undefined, options?: FocusOptions) {
  if (element && element.tabIndex < 0 && !element.hasAttribute("tabindex")) {
    element.tabIndex = -1;
  }

  element?.focus(options);
}

/** The same for someone who lost their place, because what they pressed is gone. Someone who went elsewhere stays there. */
export function moveOnTo(element: HTMLElement | null | undefined) {
  if (document.activeElement === document.body) {
    moveTo(element);
  }
}

/** What an element is part of, the smallest first. */
export function partsAround(element: Element | null) {
  const parts: HTMLElement[] = [];

  for (let part = element?.closest<HTMLElement>("li, article, section"); part; part = part.parentElement?.closest<HTMLElement>("li, article, section")) {
    parts.push(part);
  }

  return parts;
}
