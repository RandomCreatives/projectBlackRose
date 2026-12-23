import assert from "node:assert/strict";
import {
  menuCategoryView,
  menuViewHref,
  resolveAdminMenuView,
  UNCATEGORISED_MENU_VIEW,
} from "./admin-menu-navigation";

const categories = [{ id: "cocktails" }, { id: "wine & spirits" }, { id: "uncategorised" }];

assert.deepEqual(resolveAdminMenuView(categories, 2), { kind: "category", id: "cocktails" });
assert.deepEqual(resolveAdminMenuView(categories, 2, menuCategoryView("wine & spirits")), {
  kind: "category",
  id: "wine & spirits",
});
assert.deepEqual(resolveAdminMenuView(categories, 2, UNCATEGORISED_MENU_VIEW), {
  kind: "uncategorised",
});
assert.deepEqual(resolveAdminMenuView(categories, 2, menuCategoryView("uncategorised")), {
  kind: "category",
  id: "uncategorised",
});
assert.deepEqual(resolveAdminMenuView(categories, 0, UNCATEGORISED_MENU_VIEW), {
  kind: "category",
  id: "cocktails",
});
assert.deepEqual(resolveAdminMenuView(categories, 2, "category:deleted"), {
  kind: "category",
  id: "cocktails",
});
assert.deepEqual(resolveAdminMenuView(categories, 2, ["category:wine & spirits"]), {
  kind: "category",
  id: "cocktails",
});
assert.deepEqual(resolveAdminMenuView([], 3), { kind: "uncategorised" });
assert.deepEqual(resolveAdminMenuView([], 0), { kind: "empty" });
assert.deepEqual(resolveAdminMenuView([], 0, "category:deleted"), { kind: "empty" });

const view = menuCategoryView("wine & spirits/?#ምግብ");
const link = new URL(menuViewHref(view), "https://example.test");
assert.equal(link.pathname, "/admin/menu");
assert.equal(link.searchParams.get("view"), view);
assert.equal(link.hash, "#menu-category-content");

console.log("Admin menu navigation tests passed.");
