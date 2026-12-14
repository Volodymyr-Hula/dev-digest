/** Helpers shared by the components of the eval dashboard route. */

/** True when a click started inside a link: the row's own navigation must not run twice. */
export function isLinkClick(target: EventTarget): boolean {
  return target instanceof Element && target.closest("a") !== null;
}
