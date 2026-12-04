import type {
  Adventurousness,
  Diet,
  FoodProfile,
  QuestionGroup,
  RequiredField,
  SpiceLevel,
} from "./food-profile.js";
import { escapeHtml } from "./html.js";
import type { MenuPart, MenuView } from "./menu.js";

type FoodProfileFieldLabel = Exclude<keyof FoodProfile, "dietNote">;

type Translation = {
  greeting: (firstName: string) => string;
  unsupportedMessageHint: string;
  voiceNotHeard: string;
  somethingWentWrong: string;
  thinking: string;
  inactivityWarning: string;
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
    menuGone: string;
    couldNotRead: (names: string) => string;
    placeUnknown: string;
    parts: Record<MenuPart, string>;
    inTheMenu: string;
    dishes: (count: number) => string;
    desserts: (count: number) => string;
    drinks: (count: number) => string;
    nonAlcoholicDrinks: (count: number) => string;
    drinksSplit: (nonAlcoholic: number, alcoholic: number) => string;
    suitYou: (count: number) => string;
    priceRange: (range: string) => string;
    allergenWarning: (count: number, allergens: string) => string;
    summaryHint: string;
    views: Record<
      MenuView,
      { button: string; title: string; nextPage: (page: number, total: number) => string }
    >;
    greatToTry: string;
    preparing: string;
    rereading: string;
    nothingSuits: string;
    mayContain: string;
    hasAvoidedFood: string;
    notes: { suits: string; greatToTry: string; special: string };
    freshFrom: (link: string) => string;
    fromMapsPhotos: string;
  };
  places: {
    hereButton: string;
    foundOnStreet: (street: string) => string;
    foundNearby: string;
    nothingNearby: (radius: string) => string;
    notHereButton: string;
    searchWiderButton: (radius: string) => string;
    moreButton: (count: number) => string;
    morePlaces: (radius: string) => string;
    foundFurther: (radius: string) => string;
    nothingNewWithin: (radius: string) => string;
    nothingAtAll: (radius: string) => string;
    radius: (meters: number) => string;
    otherPlacesButton: string;
    findMenuAnywayButton: string;
    findMenuButton: string;
    closedQuestion: (name: string) => string;
    listOutOfDate: string;
    unavailable: string;
    distance: (meters: number) => string;
    todayHours: (hours: string) => string;
    openNow: string;
    closedNow: string;
    openAllDay: string;
    googleMaps: string;
    searchingMenu: (name: string) => string;
    menuFound: (link: string) => string;
    menuNotFound: (name: string) => string;
    checkingMapsPhotos: string;
    foundByName: string;
    nothingByName: (query: string) => string;
    namedListOutOfDate: string;
    sayTheName: string;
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
  voiceNotHeard: "🎙 Sorry, I can't listen to this voice message. Could you type it instead?",
  somethingWentWrong: "😕 Sorry, something went wrong on my side. Please try again.",
  thinking: "💭 Thinking",
  inactivityWarning:
    "You haven't used the bot for a month. If you don't write within 7 days, we'll delete your food profile and our conversation.",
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
    menuGone: "😕 I don't have this menu anymore. Please send it again 📸",
    couldNotRead: (names) => `⚠️ I couldn't open these parts of the menu: ${names}.`,
    placeUnknown: "📍 Here's the menu",
    parts: { food: "🍽 Food", drinks: "🍹 Drinks", sweets: "🍰 Sweets", other: "📦 Other" },
    inTheMenu: "On the menu:",
    dishes: (count) => (count === 1 ? "1 dish" : `${count} dishes`),
    desserts: (count) => (count === 1 ? "1 dessert" : `${count} desserts`),
    drinks: (count) => (count === 1 ? "1 drink" : `${count} drinks`),
    nonAlcoholicDrinks: (count) =>
      count === 1 ? "1 non-alcoholic drink" : `${count} non-alcoholic drinks`,
    drinksSplit: (nonAlcoholic, alcoholic) =>
      `${nonAlcoholic} non-alcoholic · ${alcoholic} alcoholic ${alcoholic === 1 ? "drink" : "drinks"}`,
    suitYou: (count) => (count === 1 ? "1 suits you" : `${count} suit you`),
    priceRange: (range) => `💰 Dishes: ${range}`,
    allergenWarning: (count, allergens) =>
      `⚠️ ${count === 1 ? "1 item may" : `${count} items may`} contain your allergens: ${allergens}`,
    summaryHint: "<i>Tap a button, or just tell me what you'd like.</i>",
    views: {
      fullMenu: {
        button: "📋 Show full menu",
        title: "📋 <b>Full menu</b>",
        nextPage: (page, total) => `📋 Page ${page} of ${total} →`,
      },
      recommendation: {
        button: "✨ What suits me",
        title: "✨ <b>What suits you</b>",
        nextPage: (page, total) => `✨ More: ${page} of ${total} →`,
      },
    },
    greatToTry: "🎲 Great to try",
    preparing: "⏳ Preparing the menu, a few more seconds…",
    rereading: "⏳ Your Food Profile changed since you sent this menu, so I'm reading it again…",
    nothingSuits:
      "🤔 Nothing on this menu really matches your Food Profile. Have a look at the full menu, or tell me what you'd like.",
    mayContain: "May contain",
    hasAvoidedFood: "Has what you don't eat",
    notes: { suits: "Suits your taste", greatToTry: "Worth trying", special: "House special" },
    freshFrom: (link) => `📗 Fresh menu from ${link}`,
    fromMapsPhotos: "📷 From photos on Google Maps, it may be outdated",
  },
  places: {
    hereButton: "📍 I'm here",
    foundOnStreet: (street) =>
      `📍 You're on <b>${street}</b>. I found these places 👇 Which one are you at?`,
    foundNearby: "📍 I found these places nearby. Which one are you at?",
    nothingNearby: (radius) =>
      `🤷 I couldn't find any café, bar or restaurant within ${radius} of you. Search wider, or send me the menu as a link or a photo 📸`,
    notHereButton: "🔎 Not here",
    searchWiderButton: (radius) => `🔎 Search wider (${radius})`,
    moreButton: (count) => `➕ ${count} more ${count === 1 ? "place" : "places"}`,
    morePlaces: (radius) => `📍 More places within ${radius} 👇`,
    foundFurther: (radius) =>
      `📍 Within ${radius} I also found these places 👇 Which one are you at?`,
    nothingNewWithin: (radius) =>
      `🤷 There's no other café, bar or restaurant within ${radius}. Search wider, or send me the menu as a link or a photo 📸`,
    nothingAtAll: (radius) =>
      `🤷 There's no other café, bar or restaurant within ${radius}. Send me the menu as a link or a photo 📸`,
    radius: (meters) => (meters >= 1000 ? `${meters / 1000} km` : `${meters} m`),
    otherPlacesButton: "↩️ Other places",
    foundByName: "🔎 I found these places 👇 Which one do you mean?",
    nothingByName: (query) =>
      `🤷 I couldn't find <b>${query}</b>. Check the name or the city, or send me the menu as a link or a photo 📸`,
    namedListOutOfDate: "🔎 This list is out of date. Type or say the place's name again.",
    sayTheName: "✍️ Or just type or say the place's name and city.",
    listOutOfDate:
      "📍 This list is out of date. Tap “📍 I'm here” again and I'll look around once more.",
    findMenuAnywayButton: "📋 Find the menu anyway",
    findMenuButton: "📋 Find the menu",
    closedQuestion: (name) =>
      `🔒 <b>${name}</b> is closed now. Should I still look for its menu, or do you want another place?`,
    unavailable:
      "😕 Sorry, I can't look up places right now. Send me a link to the menu or a photo of it 📸",
    distance: (meters) => (meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${meters} m`),
    todayHours: (hours) => `Today: ${hours}`,
    openNow: "open now",
    closedNow: "closed now",
    openAllDay: "Open around the clock",
    googleMaps: "Google Maps",
    searchingMenu: (name) => `🔎 Looking for the menu of <b>${name}</b> online…`,
    menuFound: (link) => `📖 Found the menu on ${link}, reading it…`,
    checkingMapsPhotos: "📷 Looking for the menu in photos on Google Maps…",
    menuNotFound: (name) =>
      `😕 I couldn't find the menu of <b>${name}</b> online. Could you send me a photo of it or a link? 📸`,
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
  voiceNotHeard:
    "🎙 Вибач, я не можу прослухати це голосове повідомлення. Напиши, будь ласка, текстом.",
  somethingWentWrong: "😕 Вибач, у мене щось пішло не так. Спробуй ще раз.",
  thinking: "💭 Думаю",
  inactivityWarning:
    "Ти вже місяць не користуєшся ботом. Якщо не напишеш протягом 7 днів, ми видалимо твій харчовий профіль і нашу розмову.",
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
    menuGone: "😕 У мене вже немає цього меню. Надішли його, будь ласка, ще раз 📸",
    couldNotRead: (names) => `⚠️ Я не зміг відкрити ці частини меню: ${names}.`,
    placeUnknown: "📍 Ось меню",
    parts: { food: "🍽 Їжа", drinks: "🍹 Напої", sweets: "🍰 Солодке", other: "📦 Інше" },
    inTheMenu: "У меню:",
    dishes: (count) => `${count} ${ukrainianPlural(count, "страва", "страви", "страв")}`,
    desserts: (count) => `${count} ${ukrainianPlural(count, "десерт", "десерти", "десертів")}`,
    drinks: (count) => `${count} ${ukrainianPlural(count, "напій", "напої", "напоїв")}`,
    nonAlcoholicDrinks: (count) =>
      `${count} ${ukrainianPlural(count, "безалкогольний напій", "безалкогольні напої", "безалкогольних напоїв")}`,
    drinksSplit: (nonAlcoholic, alcoholic) =>
      `${nonAlcoholic} ${ukrainianPlural(nonAlcoholic, "безалкогольний", "безалкогольні", "безалкогольних")} · ${alcoholic} ${ukrainianPlural(alcoholic, "алкогольний напій", "алкогольні напої", "алкогольних напоїв")}`,
    suitYou: (count) =>
      `${count} тобі ${ukrainianPlural(count, "підійде", "підійдуть", "підійдуть")}`,
    priceRange: (range) => `💰 Страви: ${range}`,
    allergenWarning: (count, allergens) =>
      `⚠️ ${count} ${ukrainianPlural(count, "позиція може", "позиції можуть", "позицій можуть")} містити твої алергени: ${allergens}`,
    summaryHint: "<i>Натисни кнопку або просто напиши, що тобі порадити.</i>",
    views: {
      fullMenu: {
        button: "📋 Показати все меню",
        title: "📋 <b>Все меню</b>",
        nextPage: (page, total) => `📋 Сторінка ${page} з ${total} →`,
      },
      recommendation: {
        button: "✨ Що мені підійде",
        title: "✨ <b>Що тобі підійде</b>",
        nextPage: (page, total) => `✨ Далі: ${page} з ${total} →`,
      },
    },
    greatToTry: "🎲 Варто спробувати",
    preparing: "⏳ Готую меню, ще кілька секунд…",
    rereading: "⏳ Твій харчовий профіль змінився, тож перечитую меню…",
    nothingSuits:
      "🤔 У цьому меню немає нічого, що добре пасує твоєму профілю. Переглянь усе меню або напиши, чого тобі хочеться.",
    mayContain: "Може містити",
    hasAvoidedFood: "Є те, що ти не їси",
    notes: {
      suits: "Тобі має сподобатися",
      greatToTry: "Варто спробувати",
      special: "Фірмова страва",
    },
    freshFrom: (link) => `📗 Свіже меню з ${link}`,
    fromMapsPhotos: "📷 З фото на Google Maps, воно може бути застарілим",
  },
  places: {
    hereButton: "📍 Я тут",
    foundOnStreet: (street) =>
      `📍 Ти на вулиці <b>${street}</b>. Я знайшов такі заклади 👇 У якому ти?`,
    foundNearby: "📍 Поруч я знайшов такі заклади. У якому ти?",
    nothingNearby: (radius) =>
      `🤷 Я не знайшов жодного кафе, бару чи ресторану в межах ${radius} від тебе. Пошукай далі або надішли мені меню посиланням чи фото 📸`,
    notHereButton: "🔎 Не тут",
    searchWiderButton: (radius) => `🔎 Шукати далі (${radius})`,
    moreButton: (count) =>
      `➕ Ще ${count} ${ukrainianPlural(count, "заклад", "заклади", "закладів")}`,
    morePlaces: (radius) => `📍 Інші заклади в межах ${radius} 👇`,
    foundFurther: (radius) => `📍 У межах ${radius} я знайшов ще такі заклади 👇 У якому ти?`,
    nothingNewWithin: (radius) =>
      `🤷 У межах ${radius} немає інших кафе, барів чи ресторанів. Пошукай далі або надішли мені меню посиланням чи фото 📸`,
    nothingAtAll: (radius) =>
      `🤷 У межах ${radius} немає інших кафе, барів чи ресторанів. Надішли мені меню посиланням або фото 📸`,
    radius: (meters) => (meters >= 1000 ? `${meters / 1000} км` : `${meters} м`),
    otherPlacesButton: "↩️ Інші заклади",
    foundByName: "🔎 Я знайшов такі заклади 👇 Який саме ти маєш на увазі?",
    nothingByName: (query) =>
      `🤷 Я не знайшов <b>${query}</b>. Перевір назву чи місто або надішли мені меню посиланням чи фото 📸`,
    namedListOutOfDate: "🔎 Цей список застарів. Напиши або скажи назву закладу ще раз.",
    sayTheName: "✍️ Або просто напиши чи скажи назву закладу й місто.",
    listOutOfDate: "📍 Цей список застарів. Натисни «📍 Я тут» ще раз, і я знову пошукаю поруч.",
    findMenuAnywayButton: "📋 Все одно знайти меню",
    findMenuButton: "📋 Знайти меню",
    closedQuestion: (name) =>
      `🔒 <b>${name}</b> зараз зачинено. Все одно пошукати меню чи обереш інший заклад?`,
    unavailable:
      "😕 Вибач, зараз я не можу шукати заклади. Надішли мені посилання на меню або його фото 📸",
    distance: (meters) =>
      meters >= 1000 ? `${(meters / 1000).toFixed(1).replace(".", ",")} км` : `${meters} м`,
    todayHours: (hours) => `Сьогодні: ${hours}`,
    openNow: "зараз відчинено",
    closedNow: "зараз зачинено",
    openAllDay: "Відкрито цілодобово",
    googleMaps: "Google Maps",
    searchingMenu: (name) => `🔎 Шукаю меню <b>${name}</b> в інтернеті…`,
    menuFound: (link) => `📖 Знайшов меню на ${link}, читаю…`,
    checkingMapsPhotos: "📷 Шукаю меню на фото в Google Maps…",
    menuNotFound: (name) =>
      `😕 Я не знайшов меню <b>${name}</b> в інтернеті. Надішли мені, будь ласка, його фото або посилання 📸`,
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

function ukrainianPlural(count: number, one: string, few: string, many: string): string {
  const lastTwo = count % 100;
  const last = count % 10;
  if (last === 1 && lastTwo !== 11) return one;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
  return many;
}
