# Weekends

A Telegram bot that helps people plan their free time. The first feature is food: it learns a person's tastes and tells them what to order from a restaurant's menu.

## Language

### People

**User**:
A person who talks to the bot. They are identified only by their Telegram account.
_Avoid_: Account, member, customer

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

### Menus

**Menu**:
What a restaurant offers, as sent by the **User**: a link or photos.
_Avoid_: Card, list

**Menu Session**:
The conversation about one **Menu**. Sending a new **Menu** starts a new Menu Session, and a **User** has at most one active session.
_Avoid_: Chat, thread

**Recommendation**:
The bot's picks from a **Menu** for food, drinks or sweets (or for whatever the **User** says they're in the mood for), based on their **Food Profile**. Each pick has its price, what's in it, why it fits and similar dishes; there are also "great to try" dishes, warnings about dishes that may contain **Allergies** or **Avoided Foods**, and an honest verdict when nothing fits.
_Avoid_: Suggestion, proposal
