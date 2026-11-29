import { InlineKeyboard } from "grammy";
import {
  ADVENTUROUSNESS_LEVELS,
  DIETS,
  type FoodProfile,
  type RequiredField,
  SPICE_LEVELS,
} from "./food-profile.js";
import type { FoodProfileChanges } from "./food-profile-store.js";
import { messagesFor } from "./messages.js";

const BUTTON_CHOICES = {
  diet: DIETS,
  spiceLevel: SPICE_LEVELS,
  adventurousness: ADVENTUROUSNESS_LEVELS,
} as const;

export type ButtonField = keyof typeof BUTTON_CHOICES;

export const PROFILE_BUTTON_PATTERN = /^profile:(\w+):(\w+)$/;

export function buttonFieldFor(field: RequiredField | undefined): ButtonField | null {
  return field && field in BUTTON_CHOICES ? (field as ButtonField) : null;
}

export function profileButtons(field: ButtonField, languageCode: string | null): InlineKeyboard {
  const labels = choiceLabels(field, languageCode);
  const keyboard = new InlineKeyboard();
  for (const value of BUTTON_CHOICES[field]) {
    keyboard.text(labels[value as keyof typeof labels], `profile:${field}:${value}`).row();
  }
  return keyboard;
}

export type ButtonChoice = { changes: FoodProfileChanges; label: string };

export function parseProfileButton(data: string, languageCode: string | null): ButtonChoice | null {
  const [, field, value] = PROFILE_BUTTON_PATTERN.exec(data) ?? [];
  const buttonField = buttonFieldFor(field as RequiredField);
  if (!buttonField || !(BUTTON_CHOICES[buttonField] as readonly string[]).includes(value ?? "")) {
    return null;
  }
  const labels = choiceLabels(buttonField, languageCode);
  const fieldLabel = messagesFor(languageCode).foodProfile.fields[buttonField];
  return {
    changes: { [buttonField]: value } as Partial<FoodProfile>,
    label: `${fieldLabel}: ${labels[value as keyof typeof labels]}`,
  };
}

function choiceLabels(field: ButtonField, languageCode: string | null) {
  const messages = messagesFor(languageCode).foodProfile;
  const labels = {
    diet: messages.diets,
    spiceLevel: messages.spiceLevels,
    adventurousness: messages.adventurousness,
  };
  return labels[field];
}
