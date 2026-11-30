import type { AiProvider } from "./ai-provider.js";
import type { FoodProfile } from "./food-profile.js";
import { escapeHtml } from "./html.js";
import { type Menu, menuAsText, SHOWN_MENU_PARTS, type ShownMenuPart } from "./menu.js";
import { messagesFor } from "./messages.js";
import {
  RECOMMENDATION_TOOL,
  type RecommendationAsk,
  recommendationRequestText,
  recommendationSystemPrompt,
} from "./recommendation-prompt.js";

const VISIBLE_PICKS = 3;
const MAX_PICKS_PER_SECTION = 5;
const MAX_FIELD_LENGTH = 300;

type Pick = { name: string; price?: string; details?: string; why?: string; similar?: string };
type Section = { part: ShownMenuPart; picks: Pick[] };
type Warning = { name: string; reason: string };
type Recommendation = {
  sections: Section[];
  greatToTry: Pick[];
  watchOut: Warning[];
  note?: string;
};

export async function recommend({
  ai,
  profile,
  menu,
  ask,
  languageCode,
}: {
  ai: AiProvider;
  profile: FoodProfile;
  menu: Menu;
  ask: RecommendationAsk;
  languageCode: string | null;
}): Promise<{ text: string }> {
  const response = await ai.respond({
    system: recommendationSystemPrompt(profile, languageCode),
    messages: [{ role: "user", content: recommendationRequestText(ask, menuAsText(menu)) }],
    tools: [RECOMMENDATION_TOOL],
  });
  const call = response.toolCalls.find((toolCall) => toolCall.name === RECOMMENDATION_TOOL.name);
  if (!call) throw new Error("The AI didn't return a Recommendation");
  const recommendation = parseRecommendation(call.input);
  const hasAllergies = (profile.allergies?.length ?? 0) > 0;
  return { text: recommendationText(recommendation, languageCode, hasAllergies) };
}

function recommendationText(
  recommendation: Recommendation,
  languageCode: string | null,
  hasAllergies: boolean,
): string {
  const messages = messagesFor(languageCode).menu;
  const blocks = [
    ...recommendation.sections
      .filter((section) => section.picks.length > 0)
      .map((section) => pickBlocks(messages.parts[section.part], section.picks, languageCode)),
    ...(recommendation.greatToTry.length > 0
      ? [pickBlocks(messages.greatToTry, recommendation.greatToTry, languageCode)]
      : []),
    ...(recommendation.watchOut.length > 0
      ? [
          `<blockquote expandable><b>${messages.watchOut}</b> (${recommendation.watchOut.length})\n${recommendation.watchOut
            .map((warning) => `• <b>${escapeHtml(warning.name)}</b>: ${escapeHtml(warning.reason)}`)
            .join("\n")}</blockquote>`,
        ]
      : []),
    ...(recommendation.note ? [`<i>${escapeHtml(recommendation.note)}</i>`] : []),
    ...(hasAllergies ? [messages.confirmWithStaff] : []),
  ];
  return blocks.join("\n\n");
}

function pickBlocks(title: string, sectionPicks: Pick[], languageCode: string | null): string {
  const messages = messagesFor(languageCode).menu;
  const shown = sectionPicks.slice(0, VISIBLE_PICKS).map((pick) => pickText(pick, languageCode));
  const hidden = sectionPicks.slice(VISIBLE_PICKS).map((pick) => pickText(pick, languageCode));
  return [
    `<b>${title}</b>`,
    ...shown,
    ...(hidden.length > 0
      ? [
          `<blockquote expandable><b>${messages.morePicks(hidden.length)}</b>\n\n${hidden.join("\n\n")}</blockquote>`,
        ]
      : []),
  ].join("\n\n");
}

function pickText(pick: Pick, languageCode: string | null): string {
  const messages = messagesFor(languageCode).menu;
  return [
    `<b>${escapeHtml(pick.name)}</b>${pick.price ? ` · ${escapeHtml(pick.price)}` : ""}`,
    ...(pick.details ? [escapeHtml(pick.details)] : []),
    ...(pick.why ? [`💡 ${escapeHtml(pick.why)}`] : []),
    ...(pick.similar ? [`↔️ ${messages.similar} ${escapeHtml(pick.similar)}`] : []),
  ].join("\n");
}

function parseRecommendation(input: unknown): Recommendation {
  const record = isRecord(input) ? input : {};
  const sections = list(record.sections).flatMap((section): Section[] => {
    if (!isRecord(section)) return [];
    const part = SHOWN_MENU_PARTS.find((candidate) => candidate === section.part);
    if (!part) return [];
    return [{ part, picks: picks(section.picks).slice(0, MAX_PICKS_PER_SECTION) }];
  });
  const note = text(record.note);
  const watchOut = list(record.watchOut).flatMap((warning): Warning[] => {
    if (!isRecord(warning)) return [];
    const name = text(warning.name);
    const reason = text(warning.reason);
    return name && reason ? [{ name, reason }] : [];
  });
  const warned = new Set(watchOut.map((warning) => warning.name.toLowerCase()));
  const isSafe = (pick: Pick) => !warned.has(pick.name.toLowerCase());
  return {
    sections: sections.map((section) => ({ ...section, picks: section.picks.filter(isSafe) })),
    greatToTry: picks(record.greatToTry).filter(isSafe),
    watchOut,
    ...(note ? { note } : {}),
  };
}

function picks(value: unknown): Pick[] {
  return list(value).flatMap((pick): Pick[] => {
    if (!isRecord(pick)) return [];
    const name = text(pick.name);
    if (!name) return [];
    const price = text(pick.price);
    const details = text(pick.details);
    const why = text(pick.why);
    const similar = text(pick.similar);
    return [
      {
        name,
        ...(price ? { price } : {}),
        ...(details ? { details } : {}),
        ...(why ? { why } : {}),
        ...(similar ? { similar } : {}),
      },
    ];
  });
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string" || !/[\p{L}\p{N}]/u.test(value)) return undefined;
  const trimmed = value.trim();
  return trimmed.length > MAX_FIELD_LENGTH ? `${trimmed.slice(0, MAX_FIELD_LENGTH - 1)}…` : trimmed;
}
