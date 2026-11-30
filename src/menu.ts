export const MENU_PARTS = ["food", "drinks", "sweets", "other"] as const;
export const SHOWN_MENU_PARTS = ["food", "drinks", "sweets"] as const;

export type MenuPart = (typeof MENU_PARTS)[number];
export type ShownMenuPart = (typeof SHOWN_MENU_PARTS)[number];

export type MenuItem = {
  name: string;
  price?: string;
  details?: string;
  category: string;
  part: MenuPart;
};

export type Place = { name?: string; kind?: string; cuisine?: string };

export type Menu = { place: Place; items: MenuItem[]; missing: string[] };

export function itemsOf(menu: Menu, part: MenuPart): MenuItem[] {
  return menu.items.filter((item) => item.part === part);
}

export function partsWithItems(menu: Menu): ShownMenuPart[] {
  return SHOWN_MENU_PARTS.filter((part) => itemsOf(menu, part).length > 0);
}

export function categoriesOf(items: MenuItem[]): { name: string; items: MenuItem[] }[] {
  const categories = new Map<string, MenuItem[]>();
  for (const item of items) {
    categories.set(item.category, [...(categories.get(item.category) ?? []), item]);
  }
  return [...categories].map(([name, categoryItems]) => ({ name, items: categoryItems }));
}

export function menuAsText(menu: Menu): string {
  const placeLine = [menu.place.name, menu.place.kind, menu.place.cuisine]
    .filter(Boolean)
    .join(", ");
  const parts = MENU_PARTS.flatMap((part) => {
    const items = itemsOf(menu, part);
    if (items.length === 0) return [];
    return [
      `## ${part.toUpperCase()}`,
      ...categoriesOf(items).flatMap((category) => [
        `### ${category.name}`,
        ...category.items.map(
          (item) => `- ${[item.name, item.price, item.details].filter(Boolean).join(" | ")}`,
        ),
      ]),
    ];
  });
  return [
    ...(placeLine ? [`Place: ${placeLine}`] : []),
    ...(menu.missing.length > 0
      ? [`Parts of the menu that couldn't be read: ${menu.missing.join(", ")}.`]
      : []),
    "",
    ...parts,
  ].join("\n");
}
