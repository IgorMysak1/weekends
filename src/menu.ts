export const MENU_PARTS = ["food", "drinks", "sweets", "other"] as const;
export const SHOWN_MENU_PARTS = ["food", "drinks", "sweets"] as const;
export const MENU_VIEWS = ["fullMenu", "recommendation"] as const;

export type MenuPart = (typeof MENU_PARTS)[number];
export type MenuView = (typeof MENU_VIEWS)[number];

export type ItemJudgement = {
  alcoholic?: boolean;
  suits?: boolean;
  greatToTry?: boolean;
  special?: boolean;
  allergens?: string[];
  avoided?: string[];
};

export type MenuItem = ItemJudgement & {
  name: string;
  price?: string;
  details?: string;
  category: string;
  part: MenuPart;
  description?: string;
  note?: string;
};

export type Place = { name?: string; kind?: string; cuisine?: string };

export type Menu = {
  place: Place;
  items: MenuItem[];
  missing: string[];
  prepared?: boolean;
  judgedFor?: string;
};

export function itemsOf(menu: Menu, part: MenuPart): MenuItem[] {
  return menu.items.filter((item) => item.part === part);
}

export function categoriesOf(items: MenuItem[]): { name: string; items: MenuItem[] }[] {
  const categories = new Map<string, MenuItem[]>();
  for (const item of items) {
    categories.set(item.category, [...(categories.get(item.category) ?? []), item]);
  }
  return [...categories].map(([name, categoryItems]) => ({ name, items: categoryItems }));
}

export function hasAllergens(item: MenuItem): boolean {
  return (item.allergens?.length ?? 0) > 0;
}

export function hasAvoidedFoods(item: MenuItem): boolean {
  return (item.avoided?.length ?? 0) > 0;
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
        ...category.items.map((item) => `- ${itemLine(item)}`),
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

function itemLine(item: MenuItem): string {
  const marks = [
    ...(item.alcoholic ? ["alcoholic"] : []),
    ...(hasAllergens(item) ? [`may contain: ${item.allergens?.join(", ")}`] : []),
    ...(hasAvoidedFoods(item) ? [`has avoided food: ${item.avoided?.join(", ")}`] : []),
  ];
  return [
    item.name,
    item.price,
    item.details,
    ...(marks.length > 0 ? [`(${marks.join("; ")})`] : []),
  ]
    .filter(Boolean)
    .join(" | ");
}
