const translations = {
  en: {
    greeting: (firstName: string) =>
      [
        `Hi, ${firstName}! I help you decide what to order.`,
        "First I'll ask a few quick questions about your tastes: your diet, allergies, foods you avoid and what you love.",
        "Then, at a restaurant, send me the menu (a link, photos, pasted text or a PDF) and I'll tell you what to order.",
      ].join("\n\n"),
    unsupportedMessageHint:
      "Sorry, I can't read that. Send me a text message, or a menu as a link, photos or a PDF.",
  },
  uk: {
    greeting: (firstName: string) =>
      [
        `Привіт, ${firstName}! Я допомагаю вирішити, що замовити.`,
        "Спершу я поставлю кілька коротких запитань про твої смаки: харчування, алергії, продукти, яких ти уникаєш, і що ти любиш.",
        "Потім у ресторані надішли мені меню (посилання, фото, текст або PDF), і я підкажу, що замовити.",
      ].join("\n\n"),
    unsupportedMessageHint:
      "Вибач, я не можу це прочитати. Надішли мені текстове повідомлення або меню: посилання, фото чи PDF.",
  },
};

type Language = keyof typeof translations;

export function messagesFor(languageCode: string | null) {
  const language = languageCode?.split("-")[0]?.toLowerCase();
  return translations[language && language in translations ? (language as Language) : "en"];
}
