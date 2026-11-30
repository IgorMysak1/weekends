import type { AiContent, AiProvider, OnText } from "./ai-provider.js";
import type { Database } from "./database/client.js";
import type { MenuSession, User } from "./database/schema.js";
import { findFoodProfile } from "./food-profile-store.js";
import { markMenuAnswered } from "./menu-sessions.js";
import { messagesFor } from "./messages.js";
import { MENU_UNREADABLE_TOOL, recommendationSystemPrompt } from "./recommendation-prompt.js";

export type DownloadFile = (fileId: string) => Promise<Uint8Array>;
export type ReadPage = (url: string) => Promise<string | null>;

export type RecommendationRequest = {
  database: Database;
  ai: AiProvider;
  user: User;
  session: MenuSession;
  downloadFile: DownloadFile;
  readPage: ReadPage;
  onText?: OnText;
};

export async function recommend({
  database,
  ai,
  user,
  session,
  downloadFile,
  readPage,
  onText,
}: RecommendationRequest): Promise<{ text: string }> {
  const messages = messagesFor(user.languageCode).menu;
  const profile = await findFoodProfile(database, user.id);
  const response = await ai.respond(
    {
      system: recommendationSystemPrompt(profile, user.languageCode),
      messages: [{ role: "user", content: await menuContent(session, downloadFile, readPage) }],
      tools: [MENU_UNREADABLE_TOOL],
    },
    onText,
  );
  await markMenuAnswered(database, session.id);

  const unreadable = response.toolCalls.some((call) => call.name === MENU_UNREADABLE_TOOL.name);
  if (unreadable || !response.text.trim()) {
    return { text: session.source === "url" ? messages.unreadableLink : messages.unreadableFile };
  }
  const allergyDisclaimer = (profile.allergies?.length ?? 0) > 0 ? [messages.confirmWithStaff] : [];
  return { text: [response.text.trim(), ...allergyDisclaimer].join("\n\n") };
}

async function menuContent(
  session: MenuSession,
  downloadFile: DownloadFile,
  readPage: ReadPage,
): Promise<AiContent[]> {
  const note = session.note
    ? [{ type: "text" as const, text: `The User added: ${session.note}` }]
    : [];
  switch (session.source) {
    case "url": {
      if (!session.url) throw new Error(`Menu Session ${session.id} has no URL`);
      const page = await readPage(session.url);
      if (page) {
        return [
          { type: "text", text: `Here's the menu, read from ${session.url}:\n\n${page}` },
          ...note,
        ];
      }
      return [
        { type: "text", text: "Here's the menu link:" },
        { type: "url", url: session.url },
        ...note,
      ];
    }
    case "photos": {
      const photos = await Promise.all(session.fileIds.map((fileId) => downloadFile(fileId)));
      return [
        {
          type: "text",
          text: photos.length > 1 ? "Here's the menu, in several photos:" : "Here's the menu:",
        },
        ...photos.map((photo) => ({
          type: "image" as const,
          mediaType: "image/jpeg" as const,
          data: Buffer.from(photo).toString("base64"),
        })),
        ...note,
      ];
    }
  }
}
