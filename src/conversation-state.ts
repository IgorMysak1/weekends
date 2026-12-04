import type { ShownPlace } from "./database/schema.js";
import type { FoodProfile } from "./food-profile.js";
import type { PlaceList } from "./conversation.js";
import type { Coordinates } from "./places.js";

export const STATE_HEADING = "[The chat right now, written by the app, not by the User]";

export const RECENT_MILLISECONDS = 3 * 60 * 60_000;

export type HeldLocation = { coordinates: Coordinates; street?: string; sharedAt: number };

export type CurrentMenu = {
  placeName?: string;
  menuText: string;
  judgedForOlderProfile: boolean;
};

export type ConversationState = {
  profile: FoodProfile;
  currentMenu?: CurrentMenu;
  currentPlace?: ShownPlace;
  placeList?: PlaceList;
  location?: HeldLocation;
  nextStep?: string;
};

export function isRecent(location: HeldLocation | undefined): location is HeldLocation {
  return location !== undefined && Date.now() - location.sharedAt < RECENT_MILLISECONDS;
}

export function placeLines(places: ShownPlace[], { withRating = false } = {}): string {
  return places
    .map((place, index) => {
      const facts = [
        place.name,
        place.street,
        place.kind,
        withRating && place.rating !== undefined ? `rating ${place.rating}` : undefined,
        place.distance,
      ].filter(Boolean);
      return `${index + 1}. ${facts.join(" — ")} (id: ${place.id})`;
    })
    .join("\n");
}

export function stateBlock(state: ConversationState): string {
  const { currentMenu, currentPlace, placeList, location, nextStep } = state;
  return [
    STATE_HEADING,
    "Food Profile ([] = the User said none, null = not answered yet):",
    JSON.stringify(state.profile, null, 2),
    currentMenu
      ? `Current Menu: ${currentMenu.placeName ?? "a Menu without a Place name"} (shown in the system prompt)`
      : "Current Menu: none",
    ...(currentMenu?.judgedForOlderProfile
      ? [
          "The allergy and avoided-food marks of the current Menu were judged against an older Food Profile: check items against the current Food Profile yourself.",
        ]
      : []),
    ...(currentPlace ? [`Current Place: ${currentPlace.name} (id: ${currentPlace.id})`] : []),
    ...(placeList
      ? [
          `Last Place list, shown ${minutesAgo(placeList.shownAt.getTime())} min ago (pick_place takes these ids):`,
          placeLines(placeList.places),
        ]
      : ["Last Place list: none in the last 3 hours"]),
    locationLine(location),
    ...(nextStep ? ["", nextStep] : []),
  ].join("\n");
}

function locationLine(location: HeldLocation | undefined): string {
  if (!isRecent(location)) return "Location: unknown";
  const ago = minutesAgo(location.sharedAt);
  return location.street
    ? `Location: near ${location.street}, shared ${ago} min ago`
    : `Location: shared ${ago} min ago, street unknown`;
}

function minutesAgo(time: number): number {
  return Math.max(0, Math.floor((Date.now() - time) / 60_000));
}
