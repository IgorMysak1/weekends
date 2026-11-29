import type { Adventurousness, Diet, FoodProfile, SpiceLevel } from "./food-profile.js";

type FoodProfileFieldLabel = Exclude<keyof FoodProfile, "dietNote">;

type Translation = {
  greeting: (firstName: string) => string;
  unsupportedMessageHint: string;
  foodProfile: {
    heading: string;
    incompleteHeading: string;
    cleared: string;
    none: string;
    alcohol: string;
    noAlcohol: string;
    fields: Record<FoodProfileFieldLabel, string>;
    diets: Record<Diet, string>;
    spiceLevels: Record<SpiceLevel, string>;
    adventurousness: Record<Adventurousness, string>;
  };
};

const english: Translation = {
  greeting: (firstName) =>
    [
      `Hi, ${firstName}! I help you decide what to order.`,
      "First I'll ask a few quick questions about your tastes: your diet, allergies, foods you avoid and what you love.",
      "Then, at a restaurant, send me the menu (a link, photos, pasted text or a PDF) and I'll tell you what to order.",
    ].join("\n\n"),
  unsupportedMessageHint:
    "Sorry, I can't read that. Send me a text message, or a menu as a link, photos or a PDF.",
  foodProfile: {
    heading: "Your Food Profile:",
    incompleteHeading: "Your Food Profile isn't complete yet. Still missing:",
    cleared: "Your Food Profile is cleared. Let's start over: I'll ask about your tastes again.",
    none: "none",
    alcohol: "alcohol",
    noAlcohol: "no alcohol",
    fields: {
      diet: "Diet",
      allergies: "Allergies",
      avoid: "Foods you avoid",
      favoriteFoods: "Favourite foods",
      spiceLevel: "Spice level",
      drinks: "Drinks",
      adventurousness: "Adventurousness",
      budget: "Budget",
      notes: "Notes",
    },
    diets: {
      omnivore: "omnivore",
      vegetarian: "vegetarian",
      vegan: "vegan",
      pescatarian: "pescatarian",
      other: "other",
    },
    spiceLevels: { none: "none", mild: "mild", medium: "medium", hot: "hot" },
    adventurousness: {
      stick_to_favorites: "stick to favourites",
      balanced: "balanced",
      surprise_me: "surprise me",
    },
  },
};

const ukrainian: Translation = {
  greeting: (firstName) =>
    [
      `Привіт, ${firstName}! Я допомагаю вирішити, що замовити.`,
      "Спершу я поставлю кілька коротких запитань про твої смаки: харчування, алергії, продукти, яких ти уникаєш, і що ти любиш.",
      "Потім у ресторані надішли мені меню (посилання, фото, текст або PDF), і я підкажу, що замовити.",
    ].join("\n\n"),
  unsupportedMessageHint:
    "Вибач, я не можу це прочитати. Надішли мені текстове повідомлення або меню: посилання, фото чи PDF.",
  foodProfile: {
    heading: "Твій харчовий профіль:",
    incompleteHeading: "Твій харчовий профіль ще не заповнений. Бракує:",
    cleared: "Твій харчовий профіль очищено. Почнімо спочатку: я знову розпитаю про твої смаки.",
    none: "немає",
    alcohol: "алкоголь",
    noAlcohol: "без алкоголю",
    fields: {
      diet: "Харчування",
      allergies: "Алергії",
      avoid: "Чого уникаєш",
      favoriteFoods: "Улюблені страви",
      spiceLevel: "Гострота",
      drinks: "Напої",
      adventurousness: "Готовність до нового",
      budget: "Бюджет",
      notes: "Нотатки",
    },
    diets: {
      omnivore: "їм усе",
      vegetarian: "вегетаріанство",
      vegan: "веганство",
      pescatarian: "пескетаріанство",
      other: "інше",
    },
    spiceLevels: { none: "без гостроти", mild: "легка", medium: "середня", hot: "гостра" },
    adventurousness: {
      stick_to_favorites: "лише улюблене",
      balanced: "баланс",
      surprise_me: "здивуй мене",
    },
  },
};

const translations = { en: english, uk: ukrainian };

type Language = keyof typeof translations;

export function messagesFor(languageCode: string | null): Translation {
  const language = languageCode?.split("-")[0]?.toLowerCase();
  return translations[language && language in translations ? (language as Language) : "en"];
}
