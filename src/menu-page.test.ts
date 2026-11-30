import { describe, expect, it } from "vitest";
import { menuFromHtml } from "./menu-page.js";

const cookieBanner = "<div>We use cookies to deliver the best experience. Accept</div>";

function nextJsPage(data: unknown) {
  return [
    "<html><head><title>Milk Bar Warsaw</title></head><body>",
    cookieBanner,
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`,
    "</body></html>",
  ].join("");
}

describe("menuFromHtml", () => {
  it("lists the dishes a Next.js page keeps in its embedded data", () => {
    const html = nextJsPage({
      props: {
        app: {
          place: { currency: "PLN", currencyLabel: "zł" },
          menu: [
            {
              _id: "674cb1b6c27787c40d42af47",
              name: "Olivier with Chicken",
              description: "Classic salad with chicken fillet, eggs and potatoes.",
              price: 4500,
              weight: "270",
              weightType: "g",
              allergens: [],
              media: [{ url: "https://cdn.example.com/olivier.jpeg" }],
              available: true,
            },
            {
              _id: "6b0047714e5e82824bd7b46a",
              name: "Gingerbread",
              description: "Spiced honey dough.",
              price: 2500,
              allergens: [1, 7, 8],
              available: true,
            },
            { _id: "sold-out", name: "Sold out cake", price: 3000, available: false },
          ],
        },
      },
    });

    expect(menuFromHtml(html)).toBe(
      [
        "Page title: Milk Bar Warsaw",
        "Currency: PLN",
        "Dishes found in the page data (prices may be in minor units, e.g. cents):",
        "- Olivier with Chicken | price: 4500 | weight: 270 g | Classic salad with chicken fillet, eggs and potatoes.",
        "- Gingerbread | price: 2500 | allergens: 1, 7, 8 | Spiced honey dough.",
      ].join("\n"),
    );
  });

  it("reads dishes from schema.org menu data", () => {
    const html = [
      "<html><head><title>Trattoria</title>",
      '<script type="application/ld+json">',
      JSON.stringify({
        "@type": "Menu",
        hasMenuSection: [
          {
            "@type": "MenuSection",
            hasMenuItem: [
              {
                "@type": "MenuItem",
                name: "Margherita",
                description: "Tomato, mozzarella, basil",
                offers: { price: "9.50", priceCurrency: "EUR" },
              },
            ],
          },
        ],
      }),
      "</script></head><body></body></html>",
    ].join("");

    expect(menuFromHtml(html)).toBe(
      [
        "Page title: Trattoria",
        "Currency: EUR",
        "Dishes found in the page data (prices may be in minor units, e.g. cents):",
        "- Margherita | price: 9.50 | Tomato, mozzarella, basil",
      ].join("\n"),
    );
  });

  it("lists a dish found in several places once, keeping its most detailed entry", () => {
    const html = [
      '<script type="application/ld+json">',
      JSON.stringify({ hasMenuItem: [{ name: "Olivier", offers: { price: "45.00" } }] }),
      "</script>",
      '<script id="__NEXT_DATA__" type="application/json">',
      JSON.stringify({ menu: [{ name: "Olivier", price: 4500, weight: "270", weightType: "g" }] }),
      "</script>",
    ].join("");

    expect(menuFromHtml(html)).toBe(
      [
        "Dishes found in the page data (prices may be in minor units, e.g. cents):",
        "- Olivier | price: 4500 | weight: 270 g",
      ].join("\n"),
    );
  });

  it("falls back to the visible text of a page rendered on the server", () => {
    const dishes = Array.from({ length: 40 }, (_, index) => `<li>Dish ${index + 1} — 12 €</li>`);
    const html = `<html><head><title>Bistro</title><style>li{color:red}</style></head><body><ul>${dishes.join("")}</ul><script>track()</script></body></html>`;

    expect(menuFromHtml(html)).toBe(
      `Page title: Bistro\nPage text:\n${dishes.map((_, index) => `Dish ${index + 1} — 12 €`).join(" ")}`,
    );
  });

  it("finds nothing on a page that only renders in the browser", () => {
    const html = `<html><head><title>Menu</title></head><body>${cookieBanner}<div id="root"></div><script src="/app.js"></script></body></html>`;

    expect(menuFromHtml(html)).toBeNull();
  });
});
