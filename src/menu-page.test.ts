import { describe, expect, it } from "vitest";
import { parseMenuPage } from "./menu-page.js";

const cookieBanner = "<div>We use cookies to deliver the best experience. Accept</div>";
const pageUrl = "https://bar.example.com/en/section:wonderland/kitchen";

function nextJsPage(data: unknown, title = "Milk Bar Warsaw") {
  return [
    `<html><head><title>${title}</title></head><body>`,
    cookieBanner,
    `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`,
    "</body></html>",
  ].join("");
}

const choiceStyleData = {
  props: {
    app: {
      place: { name: "Milk Bar Warsaw", currency: "PLN", currencyLabel: "zł" },
      navigation: [
        { name: "Menu", url: "https://bar.example.com/" },
        { name: "Send feedback", url: "https://bar.example.com/feedback" },
      ],
      languages: [
        { name: "English", hurl: "en" },
        { name: "Polski", hurl: "pl" },
      ],
      sections: [
        { _id: "s1", hurl: "section:wonderland", name: "WONDERLAND" },
        { _id: "s2", hurl: "section:drinks", name: "DRINKS" },
        { _id: "s3", hurl: "section:alcohol", name: "ALCOHOL" },
      ],
      categories: [
        { _id: "c1", hurl: "kitchen", name: "KITCHEN" },
        { _id: "c2", hurl: "gingerbreads", name: "GINGERBREADS" },
      ],
      translations: [{ _id: "c1", name: "KUCHNIA" }],
      menu: [
        {
          _id: "d1",
          name: "Olivier with Chicken",
          description: "Classic salad with chicken fillet, eggs and potatoes.",
          price: 4500,
          weight: "270",
          weightType: "g",
          allergens: [],
          category: "c1",
          media: [{ url: "https://cdn.example.com/olivier.jpeg" }],
          available: true,
        },
        {
          _id: "d2",
          name: "Gingerbread",
          description: "Spiced honey dough.",
          price: 2500,
          allergens: [1, 7, 8],
          category: "c2",
          available: true,
        },
        { _id: "d3", name: "Sold out cake", price: 3000, category: "c2", available: false },
      ],
    },
  },
};

function branch(name: string, url: string) {
  return {
    "@context": "https://schema.org",
    "@type": ["LocalBusiness", "Bakery"],
    name,
    url,
    telephone: "+420773097111",
    address: { "@type": "PostalAddress", streetAddress: "Krkonošská 14" },
  };
}

describe("parseMenuPage", () => {
  it("reads the dishes a Next.js page keeps in its embedded data, with their categories", () => {
    const page = parseMenuPage(nextJsPage(choiceStyleData), pageUrl);

    expect(page.title).toBe("Milk Bar Warsaw");
    expect(page.currency).toBe("PLN");
    expect(page.dishes).toEqual([
      {
        name: "Olivier with Chicken",
        category: "KITCHEN",
        price: "4500",
        details: ["weight: 270 g", "Classic salad with chicken fillet, eggs and potatoes."],
      },
      {
        name: "Gingerbread",
        category: "GINGERBREADS",
        price: "2500",
        details: ["allergens: 1, 7, 8", "Spiced honey dough."],
      },
    ]);
  });

  it("finds the other tabs of the menu from the embedded data, and which tab the link opened", () => {
    const page = parseMenuPage(nextJsPage(choiceStyleData), pageUrl);

    expect(page.currentTab).toBe("WONDERLAND");
    expect(page.tabs).toEqual([
      { name: "DRINKS", url: "https://bar.example.com/en/section:drinks", depth: 2 },
      { name: "ALCOHOL", url: "https://bar.example.com/en/section:alcohol", depth: 2 },
      {
        name: "GINGERBREADS",
        url: "https://bar.example.com/en/section:wonderland/gingerbreads",
        depth: 3,
      },
    ]);
  });

  it("finds tabs that are plain links to sibling pages of the same site", () => {
    const html = [
      "<html><body><nav>",
      '<a href="/menu/food">Food</a>',
      '<a href="/menu/drinks"><span>Drinks</span></a>',
      '<a href="https://bar.example.com/menu/desserts">Desserts</a>',
      '<a href="/about">About us</a>',
      '<a href="https://instagram.com/bar">Instagram</a>',
      '<a href="/menu/menu.pdf">PDF</a>',
      "</nav></body></html>",
    ].join("");

    expect(parseMenuPage(html, "https://bar.example.com/menu/food").tabs).toEqual([
      { name: "Drinks", url: "https://bar.example.com/menu/drinks", depth: 2 },
      { name: "Desserts", url: "https://bar.example.com/menu/desserts", depth: 2 },
    ]);
  });

  it("doesn't take a chain's list of branches for tabs of the menu", () => {
    const html = [
      '<script type="application/ld+json">',
      JSON.stringify([
        branch("TISSE Bakery Vinohrady", "https://tisse.cz/pobocky/#tisse-krkonosska"),
        branch("TISSE Bakery Nusle", "https://tisse.cz/pobocky/#tisse-nuselska"),
      ]),
      "</script>",
    ].join("");

    expect(parseMenuPage(html, "https://tisse.cz/menu-tisse-bakery-praha/").tabs).toEqual([]);
  });

  it("reads dishes from schema.org menu data, using the menu section as the category", () => {
    const html = [
      "<html><head><title>Trattoria</title>",
      '<script type="application/ld+json">',
      JSON.stringify({
        "@type": "Restaurant",
        name: "Trattoria",
        hasMenu: {
          "@type": "Menu",
          hasMenuSection: [
            {
              "@type": "MenuSection",
              name: "Pizza",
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
        },
      }),
      "</script></head><body></body></html>",
    ].join("");

    const page = parseMenuPage(html, "https://trattoria.example.com/");

    expect(page.currency).toBe("EUR");
    expect(page.dishes).toEqual([
      {
        name: "Margherita",
        category: "Pizza",
        price: "9.50",
        details: ["Tomato, mozzarella, basil"],
      },
    ]);
  });

  it("keeps the most detailed entry of a dish found in several places", () => {
    const html = [
      '<script type="application/ld+json">',
      JSON.stringify({ hasMenuItem: [{ name: "Olivier", offers: { price: "45.00" } }] }),
      "</script>",
      '<script id="__NEXT_DATA__" type="application/json">',
      JSON.stringify({ menu: [{ name: "Olivier", price: 4500, weight: "270", weightType: "g" }] }),
      "</script>",
    ].join("");

    expect(parseMenuPage(html, pageUrl).dishes).toEqual([
      { name: "Olivier", price: "4500", details: ["weight: 270 g"] },
    ]);
  });

  it("keeps the visible text of a page rendered on the server, without scripts and styles", () => {
    const html =
      "<html><head><title>Bistro</title><style>li{color:red}</style></head><body><ul><li>Soup — 6 €</li><li>Steak &amp; fries — 21 €</li></ul><script>track()</script></body></html>";

    const page = parseMenuPage(html, "https://bistro.example.com/");

    expect(page.dishes).toEqual([]);
    expect(page.text).toBe("Soup — 6 € Steak & fries — 21 €");
  });
});
