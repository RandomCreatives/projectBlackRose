export const UNCATEGORISED_MENU_VIEW = "uncategorised";

export type AdminMenuView =
  | { kind: "category"; id: string }
  | { kind: "uncategorised" }
  | { kind: "empty" };

/** Keep category IDs distinct from the special uncategorised view. */
export function menuCategoryView(id: string): string {
  return `category:${id}`;
}

export function menuViewHref(view: string): string {
  return `/admin/menu?view=${encodeURIComponent(view)}#menu-category-content`;
}

/** Select one existing view, including a safe fallback for stale/deleted links. */
export function resolveAdminMenuView(
  categories: readonly { id: string }[],
  uncategorisedCount: number,
  requestedView?: string | string[],
): AdminMenuView {
  if (typeof requestedView === "string") {
    const category = categories.find((item) => menuCategoryView(item.id) === requestedView);
    if (category) return { kind: "category", id: category.id };
    if (requestedView === UNCATEGORISED_MENU_VIEW && uncategorisedCount > 0) {
      return { kind: "uncategorised" };
    }
  }

  if (categories.length > 0) return { kind: "category", id: categories[0].id };
  return uncategorisedCount > 0 ? { kind: "uncategorised" } : { kind: "empty" };
}
