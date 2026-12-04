# Weekends

A Telegram bot that helps people plan their free time. The first feature is food: it learns a person's tastes and tells them what to order from a restaurant's menu.

## Language

### People

**User**:
A person who talks to the bot. They are identified only by their Telegram account.
_Avoid_: Account, member, customer

**Conversation**:
Everything a **User** and the bot have said and shown each other in the chat: messages, voice messages, lists, cards and button taps. A **User** has exactly one Conversation; **Onboarding**, **Place Searches** and **Menu Sessions** all happen inside it.
_Avoid_: Session, thread, chat history

### Food preferences

**Food Profile**:
The fixed set of facts about a **User**'s tastes: diet, allergies, avoided foods, favourite foods, spice level, drinks and adventurousness. A Food Profile is either complete or incomplete. It becomes complete when every required fact has an explicit answer, and "none" counts as an answer.
_Avoid_: Preferences, settings, user data

**Allergy**:
A food the **User** must never be recommended. It's a hard safety rule, not a matter of taste.
_Avoid_: Intolerance (an intolerance is an **Avoided Food**)

**Avoided Food**:
A food the **User** doesn't want, whether because of an intolerance, religion or plain dislike. It's a strong preference, not a safety rule.
_Avoid_: Dislike, blacklist

**Onboarding**:
The conversation that fills in a **User**'s **Food Profile** until it's complete. Onboarding happens once per **User** and starts again after a reset.
_Avoid_: Registration, signup, survey

### Places

**Place**:
A restaurant, café, bar or any other spot where the **User** can eat or drink.
_Avoid_: Restaurant (too narrow), venue

**Place Search**:
Finding the one **Place** the **User** means, either from where they are right now or from a name they type or say ("the menu of Lokál in Prague"). It ends when the **User** picks one of the **Places** found. Only then does the bot look for that **Place**'s **Menu**.
_Avoid_: Check-in, geo search

**Place Card**:
The short facts about the **Place** the **User** picked: name, kind, address, distance, today's opening hours, phone, website and booking link when known. It's the first answer once a **Place Search** ends.
_Avoid_: Place info, details

### Menus

**Menu**:
What a **Place** offers. The **User** sends it as a link or photos, or the bot finds it online after a **Place Search**.
_Avoid_: Card, list

**Menu Session**:
The time during which one **Menu** is the current one in the **Conversation**. Sending a new **Menu** starts a new Menu Session, and a **User** has at most one active session. Starting one never makes the bot forget what was said before.
_Avoid_: Chat, thread

**Menu Summary**:
The short first answer to a **Menu**: the place and its cuisine, how many dishes, drinks and desserts it has and how many of them suit the **User**, the price range, and how many items may contain their **Allergies**.
_Avoid_: Overview, preview

**Full Menu**:
Every item of a **Menu** in the menu's order, with its original name, price and a description in the **User**'s language, sent in pages when it's long. Only items worth it get a short note (suits you, great to try, house special), and every item that may contain an **Allergy** or an **Avoided Food** is marked.
_Avoid_: Menu list, catalogue

**Recommendation**:
The items from a **Menu** that suit the **User**'s **Food Profile**, grouped into food, drinks and sweets, plus a few that are "great to try", in the same format as the **Full Menu**. A **User** can also type a wish ("something light") and get picks for it. An item with one of the **User**'s **Allergies** is never recommended.
_Avoid_: Suggestion, proposal
