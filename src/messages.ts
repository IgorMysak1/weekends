import type {
  Adventurousness,
  Diet,
  FoodProfile,
  QuestionGroup,
  RequiredField,
  SpiceLevel,
} from "./food-profile.js";
import { escapeHtml } from "./html.js";
import type { ShownMenuPart } from "./menu.js";

type FoodProfileFieldLabel = Exclude<keyof FoodProfile, "dietNote">;

type Translation = {
  greeting: (firstName: string) => string;
  unsupportedMessageHint: string;
  somethingWentWrong: string;
  thinking: string;
  reset: {
    question: string;
    confirmButton: string;
    cancelButton: string;
    checkProfileButton: string;
    kept: string;
  };
  onboarding: {
    groupHeadings: Record<QuestionGroup, string>;
    questions: Record<RequiredField, string>;
    optionalExtras: string;
    answerTogetherHint: string;
    summaryHeading: string;
    summaryFooter: string;
    askForMenu: string;
  };
  menu: {
    savedForLater: string;
    unreadableLink: string;
    unreadableFile: string;
    confirmWithStaff: string;
    youAreAt: string;
    youAreAtUnknown: string;
    parts: Record<ShownMenuPart, string>;
    itemCount: (count: number) => string;
    nothingInPart: string;
    moreItems: (count: number) => string;
    couldNotRead: (names: string) => string;
    overviewHint: string;
    recommendButtons: Record<ShownMenuPart, string>;
    showButtons: Record<ShownMenuPart, string>;
    greatToTry: string;
    watchOut: string;
    morePicks: (count: number) => string;
    similar: string;
    menuGone: string;
  };
  foodProfile: {
    heading: string;
    footer: string;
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

export const FIELD_ICONS: Record<FoodProfileFieldLabel, string> = {
  diet: "🥗",
  allergies: "⚠️",
  avoid: "🚫",
  favoriteFoods: "❤️",
  spiceLevel: "🌶️",
  drinks: "🍷",
  adventurousness: "🎲",
  budget: "💰",
  notes: "📝",
};

const english: Translation = {
  greeting: (firstName) =>
    [
      `👋 <b>Hi, ${escapeHtml(firstName)}!</b> I help you decide what to order.`,
      "First, a few quick questions about your tastes, in 3 short steps.",
      "Then, at a restaurant, send me the menu 📸 (a link or photos) and I'll tell you what to order.",
    ].join("\n\n"),
  unsupportedMessageHint:
    "🤔 Sorry, I can't read that. Send me a text message, or a menu as a link or photos.",
  somethingWentWrong: "😕 Sorry, something went wrong on my side. Please try again.",
  thinking: "💭 Thinking",
  reset: {
    question:
      "⚠️ <b>Reset your Food Profile?</b>\n\nEverything you told me about your tastes will be deleted, and we'll start Onboarding again.",
    confirmButton: "🗑️ Yes, please reset",
    cancelButton: "🙅 No, thanks",
    checkProfileButton: "👤 Check my profile",
    kept: "👍 OK, I kept your Food Profile as it is.",
  },
  onboarding: {
    groupHeadings: {
      restrictions: "🥗 <b>Let's start with what you eat</b>",
      tastes: "❤️ <b>Now, what you love</b>",
      drinks: "🍷 <b>Last step: drinks</b>",
    },
    questions: {
      diet: "What's your diet: you eat everything, vegetarian, vegan, pescatarian, or something else?",
      allergies: "Do you have any food allergies?",
      avoid:
        "Is there anything you don't eat (an intolerance, religion, or you just don't like it)?",
      favoriteFoods: "What are your favourite dishes or cuisines?",
      spiceLevel: "How spicy do you like it: not at all, mild, medium or hot?",
      adventurousness:
        "How adventurous are you: stick to favourites, a balance of familiar and new, or surprise me?",
      drinks: "Do you drink alcohol? What do you like to drink?",
    },
    optionalExtras: "<i>If you like, also tell me anything else I should know.</i>",
    answerTogetherHint:
      '<i>You can answer everything in one message, e.g. "I eat everything, allergic to nuts, don\'t like mushrooms".</i>',
    summaryHeading: "✅ <b>Your Food Profile is ready!</b>",
    summaryFooter:
      "Anything to fix? Just write it, e.g. <i>\"I'm not allergic to nuts anymore\"</i>.\nIf everything's right, send me a restaurant menu 📸",
    askForMenu: "📸 Send me a restaurant menu (a link or photos) and I'll tell you what to order.",
  },
  menu: {
    savedForLater:
      "📌 Got your menu! I'll tell you what to order as soon as we finish your Food Profile.",
    unreadableLink:
      "😕 I couldn't open that link. Please send me a photo or a screenshot of the menu 📸",
    unreadableFile:
      "😕 I couldn't read that menu. Please send a clearer photo, or a link to the menu 📸",
    confirmWithStaff:
      "<i>⚠️ You have allergies: please confirm the ingredients with the staff before you order.</i>",
    youAreAt: "📍 You're at",
    youAreAtUnknown: "📍 Here's the menu",
    parts: { food: "🍽 Food", drinks: "🍹 Drinks", sweets: "🍰 Sweets" },
    itemCount: (count) => (count === 1 ? "1 item" : `${count} items`),
    nothingInPart: "Nothing in this part of the menu.",
    moreItems: (count) => `…and ${count} more`,
    couldNotRead: (names) => `⚠️ I couldn't open these parts of the menu: ${names}.`,
    overviewHint: "<i>Tap a button for my picks, or just tell me what you're in the mood for.</i>",
    recommendButtons: {
      food: "🍽 Recommend food",
      drinks: "🍹 Recommend drinks",
      sweets: "🍰 Recommend sweets",
    },
    showButtons: { food: "📋 Show food", drinks: "📋 Show drinks", sweets: "📋 Show sweets" },
    greatToTry: "🎲 Great to try",
    watchOut: "⚠️ Watch out",
    morePicks: (count) => (count === 1 ? "1 more pick" : `${count} more picks`),
    similar: "Similar:",
    menuGone: "😕 I don't have this menu anymore. Please send it again 📸",
  },
  foodProfile: {
    heading: "👤 <b>Your Food Profile</b>",
    footer: "<i>Want to change something? Just tell me.</i>",
    incompleteHeading: "📝 <b>Your Food Profile isn't complete yet.</b> Still missing:",
    cleared: "🧹 Your Food Profile is cleared. Let's start over!",
    none: "none",
    alcohol: "alcohol",
    noAlcohol: "no alcohol",
    fields: {
      diet: "Diet",
      allergies: "Allergies",
      avoid: "Don't eat",
      favoriteFoods: "Favourites",
      spiceLevel: "Spice level",
      drinks: "Drinks",
      adventurousness: "Adventurousness",
      budget: "Budget",
      notes: "Notes",
    },
    diets: {
      omnivore: "eat everything",
      vegetarian: "vegetarian",
      vegan: "vegan",
      pescatarian: "pescatarian",
      other: "other",
    },
    spiceLevels: { none: "not spicy", mild: "mild", medium: "medium", hot: "hot" },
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
      `👋 <b>Привіт, ${escapeHtml(firstName)}!</b> Я допомагаю вирішити, що замовити.`,
      "Спершу кілька коротких запитань про твої смаки, у 3 кроки.",
      "Потім у ресторані надішли мені меню 📸 (посилання або фото), і я підкажу, що замовити.",
    ].join("\n\n"),
  unsupportedMessageHint:
    "🤔 Вибач, я не можу це прочитати. Надішли мені текстове повідомлення або меню: посилання чи фото.",
  somethingWentWrong: "😕 Вибач, у мене щось пішло не так. Спробуй ще раз.",
  thinking: "💭 Думаю",
  reset: {
    question:
      "⚠️ <b>Скинути твій харчовий профіль?</b>\n\nУсі дані про твої смаки буде видалено, і ми почнемо знайомство спочатку.",
    confirmButton: "🗑️ Так, скинути",
    cancelButton: "🙅 Ні, дякую",
    checkProfileButton: "👤 Переглянути профіль",
    kept: "👍 Гаразд, твій харчовий профіль залишився без змін.",
  },
  onboarding: {
    groupHeadings: {
      restrictions: "🥗 <b>Почнімо з того, що ти їси</b>",
      tastes: "❤️ <b>Тепер про те, що ти любиш</b>",
      drinks: "🍷 <b>Останній крок: напої</b>",
    },
    questions: {
      diet: "Як ти харчуєшся: їси все, вегетаріанство, веганство, пескетаріанство чи щось інше?",
      allergies: "Чи маєш харчові алергії?",
      avoid: "Чи є щось, чого ти не їси (непереносимість, релігія або просто не любиш)?",
      favoriteFoods: "Які твої улюблені страви чи кухні?",
      spiceLevel:
        "Наскільки гостре ти любиш: зовсім не гостре, легка гострота, середня чи дуже гостре?",
      adventurousness:
        "Наскільки сміливо ти пробуєш нове: лише улюблене, баланс знайомого й нового чи «здивуй мене»?",
      drinks: "Чи п'єш ти алкоголь? Що любиш пити?",
    },
    optionalExtras: "<i>За бажанням розкажи також будь-що інше, що мені варто знати.</i>",
    answerTogetherHint:
      "<i>Можна відповісти на все одним повідомленням, наприклад: «Їм усе, алергія на горіхи, не люблю гриби».</i>",
    summaryHeading: "✅ <b>Твій харчовий профіль готовий!</b>",
    summaryFooter:
      "Щось виправити? Просто напиши, наприклад: <i>«У мене більше немає алергії на горіхи»</i>.\nЯкщо все правильно, надішли мені меню ресторану 📸",
    askForMenu: "📸 Надішли мені меню ресторану (посилання або фото), і я підкажу, що замовити.",
  },
  menu: {
    savedForLater:
      "📌 Меню отримав! Підкажу, що замовити, щойно ми заповнимо твій харчовий профіль.",
    unreadableLink:
      "😕 Я не зміг відкрити це посилання. Надішли, будь ласка, фото або скриншот меню 📸",
    unreadableFile:
      "😕 Я не зміг прочитати це меню. Надішли, будь ласка, чіткіше фото або посилання на меню 📸",
    confirmWithStaff:
      "<i>⚠️ У тебе є алергії: перед замовленням уточни склад страв в офіціанта.</i>",
    youAreAt: "📍 Ти в",
    youAreAtUnknown: "📍 Ось меню",
    parts: { food: "🍽 Їжа", drinks: "🍹 Напої", sweets: "🍰 Солодке" },
    itemCount: (count) => `позицій: ${count}`,
    nothingInPart: "У цій частині меню нічого немає.",
    moreItems: (count) => `…і ще ${count}`,
    couldNotRead: (names) => `⚠️ Я не зміг відкрити ці частини меню: ${names}.`,
    overviewHint:
      "<i>Натисни кнопку, щоб отримати мої поради, або просто напиши, чого тобі хочеться.</i>",
    recommendButtons: {
      food: "🍽 Порадь їжу",
      drinks: "🍹 Порадь напої",
      sweets: "🍰 Порадь солодке",
    },
    showButtons: {
      food: "📋 Показати їжу",
      drinks: "📋 Показати напої",
      sweets: "📋 Показати солодке",
    },
    greatToTry: "🎲 Варто спробувати",
    watchOut: "⚠️ Обережно",
    morePicks: (count) => `Ще варіанти: ${count}`,
    similar: "Схоже:",
    menuGone: "😕 У мене вже немає цього меню. Надішли його, будь ласка, ще раз 📸",
  },
  foodProfile: {
    heading: "👤 <b>Твій харчовий профіль</b>",
    footer: "<i>Хочеш щось змінити? Просто напиши.</i>",
    incompleteHeading: "📝 <b>Твій харчовий профіль ще не заповнений.</b> Бракує:",
    cleared: "🧹 Твій харчовий профіль очищено. Почнімо спочатку!",
    none: "немає",
    alcohol: "алкоголь",
    noAlcohol: "без алкоголю",
    fields: {
      diet: "Харчування",
      allergies: "Алергії",
      avoid: "Не їси",
      favoriteFoods: "Улюблене",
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
