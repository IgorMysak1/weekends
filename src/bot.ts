import { Bot, type Context, GrammyError, InlineKeyboard, Keyboard } from "grammy";
import type { BotFullInfo, ReplyKeyboardRemove } from "grammy/types";
import { type AiProvider, type OnText, totalTokens } from "./ai-provider.js";
import { type AlbumCollector, createAlbumCollector } from "./album-collector.js";
import { type BackgroundTasks, createBackgroundTasks } from "./background-tasks.js";
import { type CurrentMenu, type HeldLocation, isRecent, placeLines } from "./conversation-state.js";
import {
  type EarlierMenu,
  type PlaceSearch,
  takeConversationTurn,
  type TurnOutcome,
} from "./conversation-turn.js";
import {
  compactConversation,
  type ConversationEntry,
  lastPlaceList,
  recordInConversation,
} from "./conversation.js";
import { logBotConversation, type WriteLine } from "./conversation-log.js";
import type { Database } from "./database/client.js";
import type { ConversationEntryData, MenuSession, ShownPlace, User } from "./database/schema.js";
import type { FoodProfile } from "./food-profile.js";
import { profileFingerprint } from "./food-profile.js";
import { findFoodProfile, isOnboardingFinished } from "./food-profile-store.js";
import { foodProfileText } from "./food-profile-text.js";
import { escapeHtml, htmlToPlainText, link } from "./html.js";
import { MENU_VIEWS, type Menu, menuAsText, type MenuView } from "./menu.js";
import { MENU_PAGE_DATA, pageKeyboard, summaryKeyboard } from "./menu-keyboard.js";
import { fullMenuPages, recommendationPages } from "./menu-pages.js";
import { prepareMenu } from "./menu-preparation.js";
import { type DownloadFile, type MenuToRead, menuToRead, readMenu } from "./menu-reading.js";
import { menuSummary } from "./menu-summary.js";
import {
  findActiveMenuSession,
  findEarlierMenuSession,
  findMenuSession,
  markMenuAnswered,
  type NewMenu,
  reopenMenuSession,
  saveMenu,
} from "./menu-sessions.js";
import { messagesFor } from "./messages.js";
import { currentQuestions, restartOnboarding, startOnboarding } from "./onboarding.js";
import { type FetchPage, readMenuSite } from "./menu-site.js";
import {
  loadMapsPhoto,
  MAX_MAPS_PHOTOS,
  mapsPhotoId,
  PICKING_PHOTO_PIXELS,
  pickMenuPhotos,
} from "./maps-menu-photos.js";
import {
  awaitMenuFor,
  findMenuLink,
  forgetMenuLink,
  rememberMenuLink,
  takeAwaitedMenu,
} from "./place-menu-links.js";
import { findPlaceMenu, sentMenuSource } from "./place-menu-search.js";
import {
  FIND_MENU_DATA,
  nothingFound,
  otherPlacesKeyboard,
  placeCardKeyboard,
  PLACE_DATA,
  MORE_PLACES_DATA,
  morePlaces,
  NAMED_PLACE_DATA,
  NAMED_PLACES_DATA,
  namedPlaceList,
  type FoundPlace,
  type NamedPlaces,
  nameQuery,
  nearbyPlacesData,
  nearestFirst,
  NEXT_PLACES_DATA,
  PLACES_DATA,
  placeCard,
  placeList,
  type SearchArea,
  ringFrom,
  searchArea,
  searchFurther,
  shownUpTo,
} from "./place-search.js";
import type { PlaceQuery } from "./find-place-tool.js";
import type {
  Coordinates,
  NearbyPlace,
  PlaceDetails,
  PlacesClient,
  RememberedMenuSource,
} from "./places.js";
import { createPublicFetch } from "./public-fetch.js";
import { recommend } from "./recommendation.js";
import { startReplyDraft } from "./reply-draft.js";
import { splitMessage } from "./split-message.js";
import type { Transcriber } from "./transcriber.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

type ReplyMarkup = InlineKeyboard | Keyboard | ReplyKeyboardRemove;

type BotReply = { text: string; keyboard?: ReplyMarkup; record?: ConversationEntry[] };

type UpdateStatus = (text: string) => Promise<unknown>;

type FoundPlaceMenu = Extract<NewMenu, { source: "url" | "mapsPhotos" }>;

const NO_KEYBOARD: ReplyKeyboardRemove = { remove_keyboard: true };

const COMPACTION_THRESHOLD_TOKENS = 10_000;
const MAX_MENU_SEARCHES = 2;

function replied(text: string): ConversationEntry {
  return { kind: "reply", content: text };
}

function shownEntry(tag: string, html: string, data?: ConversationEntryData): ConversationEntry {
  const text = htmlToPlainText(html)
    .replace(/^📍\s*/u, "")
    .trim();
  return { kind: "shown", content: `[${tag}] ${text}`, ...(data ? { data } : {}) };
}

function listed(places: ShownPlace[], otherPlaces: string): ConversationEntry {
  return {
    kind: "shown",
    content: `[Place list] ${placeLines(places)}`,
    data: { places, otherPlaces },
  };
}

function tapped(what: string): ConversationEntry {
  return { kind: "action", content: `[tapped] ${what}` };
}

function hereKeyboard(languageCode: string | null): Keyboard {
  return new Keyboard()
    .requestLocation(messagesFor(languageCode).places.hereButton)
    .resized()
    .persistent();
}

export type BotDependencies = {
  token: string;
  database: Database;
  botInfo?: BotFullInfo;
  ai: AiProvider;
  places: PlacesClient;
  draftUpdateIntervalMilliseconds?: number;
  albums?: AlbumCollector;
  downloadFile?: DownloadFile;
  fetchPage?: FetchPage;
  menuPreparations?: BackgroundTasks<Menu>;
  transcriber?: Transcriber;
  conversationLog?: WriteLine;
  locations?: Map<number, HeldLocation>;
  compactions?: BackgroundTasks<void>;
};

const DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS = 600;
const ALBUM_WAIT_MILLISECONDS = 1500;

export function createBot({
  token,
  database,
  botInfo,
  ai,
  places,
  draftUpdateIntervalMilliseconds = DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS,
  albums = createAlbumCollector(ALBUM_WAIT_MILLISECONDS),
  downloadFile,
  fetchPage = createPublicFetch(),
  menuPreparations = createBackgroundTasks<Menu>(),
  transcriber,
  conversationLog,
  locations = new Map<number, HeldLocation>(),
  compactions = createBackgroundTasks<void>(),
}: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });
  if (conversationLog) logBotConversation(bot, conversationLog);
  const lastNamedPlaces = new Map<number, NamedPlaces>();
  const record = (context: BotContext, entries: ConversationEntry[]) =>
    recordInConversation(database, context.user.id, entries);
  const coordinatesOf = (context: BotContext) => locations.get(context.user.id)?.coordinates;
  const download: DownloadFile =
    downloadFile ??
    (async (fileId) => {
      const file = await bot.api.getFile(fileId);
      const response = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
      if (!response.ok) throw new Error(`Could not download Telegram file ${fileId}`);
      return new Uint8Array(await response.arrayBuffer());
    });

  const replyWithDraft = async (
    context: BotContext,
    answer: (onText: OnText) => Promise<BotReply>,
  ) => {
    const messages = messagesFor(context.user.languageCode);
    const draft = startReplyDraft(
      context.api,
      context.chat?.id ?? context.user.telegramId,
      context.msgId ?? 1,
      {
        placeholder: messages.thinking,
        updateIntervalMilliseconds: draftUpdateIntervalMilliseconds,
      },
    );
    const reply: BotReply = await answer((textSoFar) => draft.update(textSoFar)).catch(
      (error: unknown) => {
        console.error("AI turn failed", error);
        return { text: messages.somethingWentWrong };
      },
    );
    await draft.finish();
    if (reply.text) await replyHtml(context, reply.text, { reply_markup: reply.keyboard });
    await record(context, reply.record ?? []);
  };

  const prepare = (session: MenuSession, menu: Menu, user: User) =>
    menuPreparations.run(session.id, async () => {
      const prepared = await prepareMenu({
        ai,
        menu,
        profile: await findFoodProfile(database, user.id),
        languageCode: user.languageCode,
      });
      await markMenuAnswered(database, session.id, prepared);
      return prepared;
    });

  const readFreshMenu = (
    context: BotContext,
    toRead: MenuToRead,
    profile: FoodProfile,
    downloadPhoto: DownloadFile,
  ) =>
    readMenu({
      ai,
      toRead,
      profile,
      languageCode: context.user.languageCode,
      downloadFile: downloadPhoto,
      readSite: (url) => readMenuSite(url, fetchPage),
    });

  const readSessionMenu = async (
    context: BotContext,
    session: MenuSession,
    profile: FoodProfile,
  ) => {
    const fromMaps = session.menuSource === "google_maps_photos";
    const menu = await readFreshMenu(
      context,
      menuToRead(session),
      profile,
      fromMaps ? (photoId) => loadMapsPhoto(places, photoId) : download,
    );
    await markMenuAnswered(database, session.id, menu);
    return menu;
  };

  const judgedMenu = async (context: BotContext, session: MenuSession, menu: Menu) => {
    const profile = await findFoodProfile(database, context.user.id);
    if (menu.judgedFor === profileFingerprint(profile)) return { menu, reread: false };
    await replyHtml(context, messagesFor(context.user.languageCode).menu.rereading);
    return { menu: await readSessionMenu(context, session, profile), reread: true };
  };

  const showMenu = (
    context: BotContext,
    session: MenuSession,
    menu: Menu,
    profile: FoodProfile,
  ): BotReply => {
    prepare(session, menu, context.user).catch((error: unknown) =>
      console.error("Menu preparation failed", error),
    );
    const languageCode = context.user.languageCode;
    const text = menuSummary(menu, profile, languageCode, {
      sourceUrl: session.sourceUrl,
      placeShown: session.googlePlaceId !== null,
      fromMapsPhotos: session.menuSource === "google_maps_photos",
    });
    const placeLine =
      session.googlePlaceId !== null && menu.place.name ? `${menu.place.name}: ` : "";
    return {
      text,
      keyboard: summaryKeyboard(session.id, languageCode),
      record: [shownEntry("Menu Summary", `${escapeHtml(placeLine)}${text}`)],
    };
  };

  const rememberSentLink = async (context: BotContext, session: MenuSession, menu: Menu) => {
    const awaited = await takeAwaitedMenu(database, context.user.id);
    if (!awaited || session.source !== "url" || !session.url) return;
    const menuSource = sentMenuSource(session.url, menu.place.name, awaited);
    if (!menuSource) return;
    await rememberMenuLink(database, {
      googlePlaceId: awaited.googlePlaceId,
      placeName: awaited.placeName,
      url: session.url,
      menuSource,
    });
  };

  const readAndShowMenu = async (context: BotContext, session: MenuSession): Promise<BotReply> => {
    const profile = await findFoodProfile(database, context.user.id);
    const menu = await readSessionMenu(context, session, profile);
    const messages = messagesFor(context.user.languageCode).menu;
    if (!menu) {
      const text = session.source === "url" ? messages.unreadableLink : messages.unreadableFile;
      return { text, record: [shownEntry("Menu not read", text)] };
    }
    if (session.googlePlaceId === null) await rememberSentLink(context, session, menu);
    return showMenu(context, session, menu, profile);
  };

  const recommendFromMenu = async (
    context: BotContext,
    menu: Menu,
    wish: string,
  ): Promise<BotReply> => {
    const { text } = await recommend({
      ai,
      profile: await findFoodProfile(database, context.user.id),
      menu,
      wish,
      languageCode: context.user.languageCode,
    });
    return { text, record: [shownEntry("Recommendation", text)] };
  };

  const readyMenu = async (context: BotContext, session: MenuSession, saved: Menu) => {
    const { menu, reread } = await judgedMenu(context, session, saved);
    if (!menu || menu.prepared) return menu;
    if (!reread) await replyHtml(context, messagesFor(context.user.languageCode).menu.preparing);
    return prepare(session, menu, context.user).catch((error: unknown) => {
      console.error("Menu preparation failed", error);
      return menu;
    });
  };

  const showMenuPage = async (
    context: BotContext,
    session: MenuSession,
    menu: Menu,
    view: MenuView,
    page: number,
  ) => {
    const profile = await findFoodProfile(database, context.user.id);
    const languageCode = context.user.languageCode;
    const pages = (view === "fullMenu" ? fullMenuPages : recommendationPages)(
      menu,
      profile,
      languageCode,
    );
    const shown = Math.min(Math.max(page, 1), pages.length);
    const pageText = pages[shown - 1] ?? "";
    await replyHtml(context, pageText, {
      reply_markup: pageKeyboard(session.id, view, shown, pages.length, languageCode),
    });
    const title = htmlToPlainText(messagesFor(languageCode).menu.views[view].title);
    const place = menu.place.name ?? "the current Menu";
    await record(context, [
      {
        kind: "shown",
        content: `[Menu page shown] ${place}: ${title}, page ${shown}/${pages.length}`,
      },
    ]);
  };

  const wishReply = async (context: BotContext, wish: string): Promise<BotReply> => {
    const session = await findActiveMenuSession(database, context.user.id);
    const messages = messagesFor(context.user.languageCode);
    if (!session?.menu) return { text: messages.menu.menuGone };
    const judged = (await judgedMenu(context, session, session.menu)).menu;
    if (!judged) return { text: messages.menu.unreadableFile };
    return recommendFromMenu(context, judged, wish);
  };

  const menuReply = async (context: BotContext, session: MenuSession): Promise<BotReply> => {
    if (!session.pending) return readAndShowMenu(context, session);
    const questions = await currentQuestions(database, context.user);
    const savedForLater = messagesFor(context.user.languageCode).menu.savedForLater;
    const text = [savedForLater, ...(questions ? [questions] : [])].join("\n\n");
    return { text, record: [replied(text)] };
  };

  const receiveMenu = async (context: BotContext, menu: NewMenu) => {
    const pending = !(await isOnboardingFinished(database, context.user.id));
    const session = await saveMenu(database, context.user.id, menu, { pending });
    if (session.fileIds.length <= 1) {
      const note = menu.source === "photos" && menu.note ? ` ${menu.note}` : "";
      await record(context, [{ kind: "action", content: `[sent a menu photo]${note}` }]);
    }
    if (menu.source === "photos" && menu.mediaGroupId) {
      albums.collect(`${context.user.id}:${menu.mediaGroupId}`, async () => {
        const album = await findMenuSession(database, session.id);
        if (album) await replyWithDraft(context, () => menuReply(context, album));
      });
      return;
    }
    await replyWithDraft(context, () => menuReply(context, session));
  };

  const openFoundMenu = async (
    context: BotContext,
    newMenu: FoundPlaceMenu,
    downloadFound: DownloadFile = (photoId) => loadMapsPhoto(places, photoId),
  ): Promise<BotReply | undefined> => {
    if (!(await isOnboardingFinished(database, context.user.id))) {
      return menuReply(
        context,
        await saveMenu(database, context.user.id, newMenu, { pending: true }),
      );
    }
    const profile = await findFoodProfile(database, context.user.id);
    const toRead: MenuToRead =
      newMenu.source === "url"
        ? { source: "url", url: newMenu.url }
        : { source: "photos", fileIds: newMenu.photoNames };
    const menu = await readFreshMenu(context, toRead, profile, downloadFound);
    if (!menu) return undefined;
    const session = await saveMenu(database, context.user.id, newMenu, { pending: false });
    await markMenuAnswered(database, session.id, menu);
    return showMenu(context, session, menu, profile);
  };

  const placeMenu = async (
    context: BotContext,
    place: PlaceDetails,
    updateStatus: UpdateStatus,
  ): Promise<BotReply | undefined> => {
    const messages = messagesFor(context.user.languageCode).places;
    const openLink = async ({ url, source }: { url: string; source: RememberedMenuSource }) => {
      await updateStatus(messages.menuFound(link(url)));
      const reply = await openFoundMenu(context, {
        source: "url",
        url,
        foundOnline: { googlePlaceId: place.id, menuSource: source },
      });
      if (!reply) await forgetMenuLink(database, place.id);
      return reply;
    };
    const tried: string[] = [];
    const remembered = await findMenuLink(database, place.id);
    if (remembered) {
      tried.push(remembered.url);
      const reply = await openLink({ url: remembered.url, source: remembered.menuSource });
      if (reply) return reply;
    }
    for (let search = 0; search < MAX_MENU_SEARCHES; search++) {
      if (tried.length > 0) await updateStatus(messages.searchingMenu(escapeHtml(place.name)));
      const found = await findPlaceMenu({ ai, place, tried });
      if (!found || tried.includes(found.url)) break;
      tried.push(found.url);
      await rememberMenuLink(database, {
        googlePlaceId: place.id,
        placeName: place.name,
        url: found.url,
        menuSource: found.source,
      });
      const reply = await openLink(found);
      if (reply) return reply;
    }
    return mapsPhotosMenu(context, place, updateStatus);
  };

  const mapsPhotosMenu = async (
    context: BotContext,
    place: PlaceDetails,
    updateStatus: UpdateStatus,
  ): Promise<BotReply | undefined> => {
    const names = (place.photos ?? []).slice(0, MAX_MAPS_PHOTOS);
    if (names.length === 0) return undefined;
    await updateStatus(messagesFor(context.user.languageCode).places.checkingMapsPhotos);
    const downloaded = await Promise.all(
      names.map(async (name) => {
        try {
          return { name, data: await places.photo(name, PICKING_PHOTO_PIXELS) };
        } catch (error) {
          console.error("Could not download a Maps photo", error);
          return undefined;
        }
      }),
    );
    const photos = downloaded.filter((photo) => photo !== undefined);
    const picked = await pickMenuPhotos({ ai, place, photos: photos.map((photo) => photo.data) });
    const menuPhotos = picked.flatMap(({ index, area }) => {
      const photo = photos[index];
      return photo
        ? [{ ...photo, id: mapsPhotoId(photo.name, area), cropped: area !== undefined }]
        : [];
    });
    if (menuPhotos.length === 0) return undefined;
    const whole = new Map(
      menuPhotos.filter((photo) => !photo.cropped).map((photo) => [photo.id, photo.data]),
    );
    return openFoundMenu(
      context,
      {
        source: "mapsPhotos",
        photoNames: menuPhotos.map((photo) => photo.id),
        googlePlaceId: place.id,
      },
      async (photoId) => whole.get(photoId) ?? loadMapsPhoto(places, photoId),
    );
  };

  const placeDetails = async (context: BotContext, placeId: string) => {
    try {
      return await places.details(placeId, context.user.languageCode);
    } catch (error) {
      console.error("Place details failed", error instanceof Error ? error.message : error);
      await replyHtml(context, messagesFor(context.user.languageCode).places.unavailable);
      return undefined;
    }
  };

  const findMenuOnline = async (context: BotContext, place: PlaceDetails) => {
    const messages = messagesFor(context.user.languageCode);
    const name = escapeHtml(place.name);
    await takeAwaitedMenu(database, context.user.id);
    const status = await replyHtmlPart(context, messages.places.searchingMenu(name));
    const updateStatus = (text: string) =>
      context.api
        .editMessageText(status.chat.id, status.message_id, text, { parse_mode: "HTML" })
        .catch((error: unknown) => console.error("Could not update the status", error));
    let reply: BotReply | undefined;
    try {
      reply = await placeMenu(context, place, updateStatus);
    } catch (error) {
      console.error("Menu search failed", error);
      await updateStatus(messages.somethingWentWrong);
      await record(context, [shownEntry("Menu search failed", messages.somethingWentWrong)]);
      return;
    }
    if (!reply) {
      await awaitMenuFor(database, context.user.id, place);
      await updateStatus(messages.places.menuNotFound(name));
      await record(context, [shownEntry("Menu not found", messages.places.menuNotFound(name))]);
      return;
    }
    await record(context, reply.record ?? []);
    const keyboard = reply.keyboard instanceof InlineKeyboard ? reply.keyboard : undefined;
    if (reply.keyboard && !keyboard) {
      await replyHtml(context, reply.text, { reply_markup: reply.keyboard });
      return;
    }
    await context.api
      .editMessageText(status.chat.id, status.message_id, reply.text, {
        parse_mode: "HTML",
        reply_markup: keyboard,
      })
      .catch(async (error: unknown) => {
        console.error("Could not turn the status into the answer", error);
        await replyHtml(context, reply.text, { reply_markup: reply.keyboard });
      });
  };

  bot.use(async (context, next) => {
    if (!context.from || context.myChatMember) return;
    context.user = await findOrCreateUser(database, context.from);
    await next();
  });

  const showProfile = async (context: BotContext) => {
    const profile = await findFoodProfile(database, context.user.id);
    const text = foodProfileText(profile, context.user.languageCode);
    await replyHtml(context, text);
    await record(context, [shownEntry("Profile summary", text)]);
  };

  bot.command("start", async (context) => {
    const finished = await isOnboardingFinished(database, context.user.id);
    await replyHtml(
      context,
      messagesFor(context.user.languageCode).greeting(context.user.firstName),
      finished ? { reply_markup: hereKeyboard(context.user.languageCode) } : {},
    );
    if (finished) return;
    const questions = await startOnboarding(database, context.user, "/start");
    if (questions) await replyHtml(context, questions);
  });
  bot.command("profile", async (context) => {
    await record(context, [{ kind: "action", content: "/profile" }]);
    await showProfile(context);
  });
  bot.command("reset", async (context) => {
    const messages = messagesFor(context.user.languageCode).reset;
    await replyHtml(context, messages.question, {
      reply_markup: new InlineKeyboard()
        .text(messages.confirmButton, "reset:confirm")
        .row()
        .text(messages.cancelButton, "reset:cancel")
        .row()
        .text(messages.checkProfileButton, "reset:profile"),
    });
  });
  bot.callbackQuery(/^reset:(confirm|cancel|profile)$/, async (context) => {
    await context.answerCallbackQuery();
    await context.editMessageReplyMarkup().catch(() => {});
    const messages = messagesFor(context.user.languageCode);
    const choice = context.match[1];
    if (choice === "confirm") {
      locations.delete(context.user.id);
      lastNamedPlaces.delete(context.user.id);
      const questions = await restartOnboarding(database, context.user);
      await replyHtml(context, messages.foodProfile.cleared, { reply_markup: NO_KEYBOARD });
      await replyHtml(context, questions);
    } else if (choice === "cancel") {
      await replyHtml(context, messages.reset.kept);
    } else {
      await showProfile(context);
    }
  });
  bot.callbackQuery(MENU_PAGE_DATA, async (context) => {
    await context.answerCallbackQuery();
    const [, viewName, sessionId, page] = context.match;
    const view = MENU_VIEWS.find((candidate) => candidate === viewName);
    const session = await findMenuSession(database, Number(sessionId));
    if (!view || !session?.menu || session.userId !== context.user.id) {
      await replyHtml(context, messagesFor(context.user.languageCode).menu.menuGone);
      return;
    }
    await context.editMessageReplyMarkup().catch(() => {});
    const menu = await readyMenu(context, session, session.menu);
    if (!menu) {
      await replyHtml(context, messagesFor(context.user.languageCode).menu.unreadableFile);
      return;
    }
    await showMenuPage(context, session, menu, view, Number(page));
  });
  const rememberedLocation = async (context: BotContext) => {
    const center = coordinatesOf(context);
    if (!center) {
      await replyHtml(context, messagesFor(context.user.languageCode).places.listOutOfDate);
    }
    return center;
  };

  bot.callbackQuery(NEXT_PLACES_DATA, async (context) => {
    await context.answerCallbackQuery();
    await record(context, [tapped(messagesFor(context.user.languageCode).places.notHereButton)]);
    const center = await rememberedLocation(context);
    if (center) await showFurther(context, center, shownUpTo(context.match[1] ?? ""));
  });
  bot.callbackQuery(PLACES_DATA, async (context) => {
    await context.answerCallbackQuery();
    const [, shown = "", radius = ""] = context.match;
    const center = await rememberedLocation(context);
    if (center) await showPlaces(context, { center, ...ringFrom(shown, radius) });
  });
  bot.callbackQuery(MORE_PLACES_DATA, async (context) => {
    await context.answerCallbackQuery();
    const [, shown = "", radius = ""] = context.match;
    const center = await rememberedLocation(context);
    if (center) await showPlaces(context, { center, ...ringFrom(shown, radius) }, morePlaces);
  });
  const pickPlace = async (
    context: BotContext,
    placeId: string,
    otherPlacesData: string,
    { tapped: byTap }: { tapped: boolean },
  ) => {
    const center = coordinatesOf(context);
    const languageCode = context.user.languageCode;
    const place = await placeDetails(context, placeId);
    if (!place) return;
    const card = placeCard(place, center, languageCode);
    const cardEntry = shownEntry("Place Card", `${card}\n(id: ${place.id})`, {
      place: {
        id: place.id,
        name: place.name,
        ...(place.street ? { street: place.street } : {}),
        ...(place.kind ? { kind: place.kind } : {}),
      },
    });
    if (byTap) await record(context, [tapped(`${place.name} from the list`)]);
    if (place.openNow === false) {
      const question = messagesFor(languageCode).places.closedQuestion(escapeHtml(place.name));
      await replyHtml(context, card, {
        reply_markup: otherPlacesKeyboard(otherPlacesData, languageCode),
        noLinkPreview: true,
      });
      await replyHtml(context, question, {
        reply_markup: placeCardKeyboard(place, otherPlacesData, languageCode),
      });
      await record(context, [cardEntry, shownEntry("Question", question)]);
      return;
    }
    await replyHtml(context, card, {
      reply_markup: placeCardKeyboard(place, otherPlacesData, languageCode),
      noLinkPreview: true,
    });
    await record(context, [cardEntry]);
  };

  bot.callbackQuery(PLACE_DATA, async (context) => {
    await context.answerCallbackQuery();
    const [, shownMeters = "", radius = "", placeId = ""] = context.match;
    await pickPlace(context, placeId, nearbyPlacesData(ringFrom(shownMeters, radius)), {
      tapped: true,
    });
  });
  bot.callbackQuery(NAMED_PLACE_DATA, async (context) => {
    await context.answerCallbackQuery();
    await pickPlace(context, context.match[1] ?? "", NAMED_PLACES_DATA, { tapped: true });
  });
  bot.callbackQuery(NAMED_PLACES_DATA, async (context) => {
    await context.answerCallbackQuery();
    const languageCode = context.user.languageCode;
    const named = lastNamedPlaces.get(context.user.id);
    if (!named) {
      await replyHtml(context, messagesFor(languageCode).places.namedListOutOfDate);
      return;
    }
    const answer = namedPlaceList(named, languageCode);
    await record(context, [tapped(messagesFor(languageCode).places.otherPlacesButton)]);
    await replyHtml(context, answer.text, { reply_markup: answer.keyboard });
    await record(context, [listed(named.found.map(namedShownPlace), NAMED_PLACES_DATA)]);
  });
  bot.callbackQuery(FIND_MENU_DATA, async (context) => {
    await context.answerCallbackQuery();
    await context.editMessageReplyMarkup().catch(() => {});
    const place = await placeDetails(context, context.match[1] ?? "");
    if (!place) return;
    const anyway = place.openNow === false ? " anyway" : "";
    await record(context, [tapped(`Find the menu of ${place.name}${anyway}`)]);
    await findMenuOnline(context, place);
  });
  bot.callbackQuery(/^(place|places|further|more|next|named):/, async (context) => {
    await context.answerCallbackQuery();
    await replyHtml(context, messagesFor(context.user.languageCode).places.listOutOfDate);
  });
  bot.callbackQuery(/^menu:/, async (context) => {
    await context.answerCallbackQuery();
    await replyHtml(context, messagesFor(context.user.languageCode).menu.menuGone);
  });
  const findPlacesByName = async (
    context: BotContext,
    query: PlaceQuery,
    found: { named?: NamedPlaces },
  ): Promise<PlaceSearch> => {
    const languageCode = context.user.languageCode;
    const held = locations.get(context.user.id);
    const searchedNear = query.near || !isRecent(held) ? undefined : held.coordinates;
    const text = nameQuery(query);
    let results: NearbyPlace[];
    try {
      results = await places.byName({
        query: text,
        ...(searchedNear ? { near: searchedNear } : {}),
        languageCode,
      });
    } catch (error) {
      console.error("Place Search failed", error instanceof Error ? error.message : error);
      return {
        problem:
          "Google Maps isn't answering right now. Apologise in one short line and suggest sending the menu as a link or a photo.",
        fallback: messagesFor(languageCode).places.unavailable,
      };
    }
    if (results.length === 0) {
      return {
        problem: `Nothing was found for "${text}". Tell the User in one short line, and suggest checking the name or the city, or sending the menu as a link or a photo.`,
        fallback: messagesFor(languageCode).places.nothingByName(escapeHtml(text)),
      };
    }
    const ordered = searchedNear ? nearestFirst(results, searchedNear) : results;
    found.named = { found: ordered, ...(searchedNear ? { searchedNear } : {}) };
    return { found: ordered.map(namedShownPlace) };
  };

  const openEarlierMenu = async (context: BotContext, place: string): Promise<EarlierMenu> => {
    const earlier = await findEarlierMenuSession(database, context.user.id, place);
    if (!earlier) {
      return {
        problem: `There is no earlier Menu from "${place}" in this conversation. Tell the User, and ask them to send it as a link or photos.`,
      };
    }
    const profile = await findFoodProfile(database, context.user.id);
    const { session, fresh } = await reopenMenuSession(database, earlier);
    const menu = fresh ? await readSessionMenu(context, session, profile) : session.menu;
    if (!menu) {
      return {
        problem:
          "That Menu couldn't be read again. Tell the User, and ask them to send it as a link or photos.",
      };
    }
    return currentMenuOf(menu, profile);
  };

  const compactLater = (context: BotContext, turn: TurnOutcome | undefined) => {
    if (!turn?.usage || totalTokens(turn.usage) <= COMPACTION_THRESHOLD_TOKENS) return;
    const userId = context.user.id;
    compactions
      .run(userId, () => compactConversation(database, ai, userId, turn.request))
      .catch((error: unknown) => console.error("Compaction failed", error));
  };

  const turnReply = async (
    context: BotContext,
    turn: TurnOutcome,
    named: NamedPlaces | undefined,
    finishedBefore: boolean,
    note: string,
  ): Promise<BotReply> => {
    const languageCode = context.user.languageCode;
    if (turn.placeList && named) {
      const byId = new Map(named.found.map((place) => [place.id, place]));
      const ordered = turn.placeList.flatMap((place) => byId.get(place.id) ?? []);
      const shownList = { ...named, found: ordered };
      lastNamedPlaces.set(context.user.id, shownList);
      const text = turn.text || messagesFor(languageCode).places.foundByName;
      return {
        text,
        keyboard: namedPlaceList(shownList, languageCode).keyboard,
        record: [replied(text), listed(turn.placeList, NAMED_PLACES_DATA)],
      };
    }
    if (turn.pickedPlaceId) return { text: turn.text, record: [replied(turn.text)] };
    if (turn.profileSummary) {
      return {
        text: [turn.text, turn.profileSummary].filter(Boolean).join("\n\n"),
        keyboard: hereKeyboard(languageCode),
        record: [replied(turn.text), shownEntry("Profile summary", turn.profileSummary)],
      };
    }
    if (turn.menuUrl) {
      const session = await saveMenu(
        database,
        context.user.id,
        { source: "url", url: turn.menuUrl, note },
        { pending: !finishedBefore },
      );
      return menuReply(context, session);
    }
    if (turn.menuWish) return wishReply(context, turn.menuWish);
    return { text: turn.text, record: [replied(turn.text)] };
  };

  const answerText = async (context: BotContext, text: string) => {
    await record(context, [{ kind: "message", content: text }]);
    const finished = await isOnboardingFinished(database, context.user.id);
    const activeSession = finished
      ? await findActiveMenuSession(database, context.user.id)
      : undefined;
    const profile = await findFoodProfile(database, context.user.id);
    const found: { named?: NamedPlaces } = {};
    let turn: TurnOutcome | undefined;
    await replyWithDraft(context, async (onText): Promise<BotReply> => {
      turn = await takeConversationTurn({
        database,
        ai,
        user: context.user,
        onText,
        ...(activeSession?.menu ? { currentMenu: currentMenuOf(activeSession.menu, profile) } : {}),
        location: locations.get(context.user.id),
        helpers: {
          findPlaces: (query) => findPlacesByName(context, query, found),
          openEarlierMenu: (place) => openEarlierMenu(context, place),
        },
      });
      return turnReply(context, turn, found.named, finished, text);
    });
    if (turn?.pickedPlaceId) {
      const list = await lastPlaceList(database, context.user.id);
      await pickPlace(context, turn.pickedPlaceId, list?.otherPlaces ?? NAMED_PLACES_DATA, {
        tapped: false,
      });
    }
    compactLater(context, turn);
    if (finished || !(await isOnboardingFinished(database, context.user.id))) return;
    const pendingMenu = await findActiveMenuSession(database, context.user.id);
    if (pendingMenu?.pending) {
      await replyWithDraft(context, () => readAndShowMenu(context, pendingMenu));
    }
  };

  const transcribe = async (fileId: string) => {
    if (!transcriber) return undefined;
    try {
      const text = (await transcriber.transcribe(await download(fileId))).trim();
      return text || undefined;
    } catch (error) {
      console.error("Transcription failed", error);
      return undefined;
    }
  };

  bot.on("message:text", (context) => answerText(context, context.message.text));
  bot.on("message:voice", async (context) => {
    const text = await transcribe(context.message.voice.file_id);
    if (!text) {
      await replyHtml(context, messagesFor(context.user.languageCode).voiceNotHeard);
      return;
    }
    await answerText(context, text);
  });
  bot.on("message:photo", async (context) => {
    const photo = context.message.photo.at(-1);
    if (!photo) return;
    await receiveMenu(context, {
      source: "photos",
      fileId: photo.file_id,
      mediaGroupId: context.message.media_group_id,
      note: context.message.caption,
    });
  });
  const recordList = async (
    context: BotContext,
    keyboard: InlineKeyboard | undefined,
    found: FoundPlace[],
    area: SearchArea,
  ) => {
    const languageCode = context.user.languageCode;
    const onButtons = new Set(
      (keyboard?.inline_keyboard ?? [])
        .flat()
        .map((button) => ("callback_data" in button ? button.callback_data : undefined))
        .filter((data): data is string => data?.startsWith("place:") === true)
        .map((data) => data.split(":").at(-1)),
    );
    const shownPlaces = found
      .filter((place) => onButtons.has(place.id))
      .map((place) => ({
        id: place.id,
        name: place.name,
        ...(place.street ? { street: place.street } : {}),
        distance: messagesFor(languageCode).places.distance(place.distanceMeters),
      }));
    if (shownPlaces.length > 0)
      await record(context, [listed(shownPlaces, nearbyPlacesData(area))]);
  };

  const showPlaces = async (
    context: BotContext,
    area: SearchArea,
    list: typeof placeList = placeList,
  ) => {
    const languageCode = context.user.languageCode;
    let found;
    try {
      found = await searchArea(places, area, languageCode);
    } catch (error) {
      console.error("Place Search failed", error instanceof Error ? error.message : error);
      await replyHtml(context, messagesFor(languageCode).places.unavailable);
      return;
    }
    const answer =
      found.length > 0 ? list(found, area, languageCode) : nothingFound(area, languageCode);
    await replyHtml(context, answer.text, { reply_markup: answer.keyboard });
    if (found.length === 0) await record(context, [shownEntry("No Places found", answer.text)]);
    else await recordList(context, answer.keyboard, found, area);
  };

  const showFurther = async (
    context: BotContext,
    center: Coordinates,
    shownUpToMeters: ReturnType<typeof shownUpTo>,
  ): Promise<FoundPlace[]> => {
    const languageCode = context.user.languageCode;
    let result;
    try {
      result = await searchFurther(places, center, shownUpToMeters, languageCode);
    } catch (error) {
      console.error("Place Search failed", error instanceof Error ? error.message : error);
      await replyHtml(context, messagesFor(languageCode).places.unavailable);
      return [];
    }
    const { area, found } = result;
    const answer =
      found.length > 0 ? placeList(found, area, languageCode) : nothingFound(area, languageCode);
    const text =
      shownUpToMeters > 0
        ? `${answer.text}\n\n${messagesFor(languageCode).places.sayTheName}`
        : answer.text;
    await replyHtml(context, text, { reply_markup: answer.keyboard });
    if (found.length === 0) await record(context, [shownEntry("No Places found", text)]);
    else await recordList(context, answer.keyboard, found, area);
    return found;
  };

  bot.on("message:location", async (context) => {
    const { latitude, longitude } = context.message.location;
    const held: HeldLocation = { coordinates: { latitude, longitude }, sharedAt: Date.now() };
    locations.set(context.user.id, held);
    await record(context, [{ kind: "action", content: "[shared a location]" }]);
    const found = await showFurther(context, held.coordinates, 0);
    const street = found.find((place) => place.street)?.street;
    if (street) held.street = street;
  });
  bot.on("message", (context) =>
    replyHtml(context, messagesFor(context.user.languageCode).unsupportedMessageHint),
  );
  return bot;
}

function currentMenuOf(menu: Menu, profile: FoodProfile): CurrentMenu {
  return {
    ...(menu.place.name ? { placeName: menu.place.name } : {}),
    menuText: menuAsText(menu),
    judgedForOlderProfile: menu.judgedFor !== profileFingerprint(profile),
  };
}

function namedShownPlace(place: NearbyPlace): ShownPlace {
  return {
    id: place.id,
    name: place.name,
    ...(place.street ? { street: place.street } : {}),
    ...(place.kind ? { kind: place.kind } : {}),
    ...(place.rating === undefined ? {} : { rating: place.rating }),
  };
}

async function replyHtml(
  context: BotContext,
  html: string,
  {
    reply_markup,
    noLinkPreview = false,
  }: { reply_markup?: ReplyMarkup; noLinkPreview?: boolean } = {},
) {
  const parts = splitMessage(html);
  for (const [index, part] of parts.entries()) {
    await replyHtmlPart(
      context,
      part,
      index === parts.length - 1 ? reply_markup : undefined,
      noLinkPreview,
    );
  }
}

async function replyHtmlPart(
  context: BotContext,
  html: string,
  reply_markup?: ReplyMarkup,
  noLinkPreview = false,
) {
  const link_preview_options = noLinkPreview ? { is_disabled: true } : undefined;
  try {
    return await context.reply(html, { parse_mode: "HTML", reply_markup, link_preview_options });
  } catch (error) {
    if (!(error instanceof GrammyError) || error.error_code !== 400) throw error;
    console.error("Telegram rejected the HTML, sending plain text instead", error.description);
    return context.reply(htmlToPlainText(html), { reply_markup, link_preview_options });
  }
}
