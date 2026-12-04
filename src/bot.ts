import { Bot, type Context, GrammyError, InlineKeyboard, Keyboard } from "grammy";
import type { BotFullInfo, ReplyKeyboardRemove } from "grammy/types";
import type { AiProvider, OnText } from "./ai-provider.js";
import { type AlbumCollector, createAlbumCollector } from "./album-collector.js";
import { type BackgroundTasks, createBackgroundTasks } from "./background-tasks.js";
import { logBotConversation, type WriteLine } from "./conversation-log.js";
import type { Database } from "./database/client.js";
import type { MenuSession, User } from "./database/schema.js";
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
  findMenuSession,
  markMenuAnswered,
  type NewMenu,
  saveMenu,
} from "./menu-sessions.js";
import { messagesFor } from "./messages.js";
import {
  answerAfterOnboarding,
  answerDuringOnboarding,
  currentQuestions,
  type OnboardingReply,
  restartOnboarding,
  startOnboarding,
} from "./onboarding.js";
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
  type NamedPlaces,
  nameQuery,
  nearbyPlacesData,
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
import type { Coordinates, PlaceDetails, PlacesClient, RememberedMenuSource } from "./places.js";
import { createPublicFetch } from "./public-fetch.js";
import { recommend } from "./recommendation.js";
import { startReplyDraft } from "./reply-draft.js";
import {
  appendSessionHistory,
  loadSessionHistory,
  type SessionMessage,
} from "./session-history.js";
import { splitMessage } from "./split-message.js";
import type { Transcriber } from "./transcriber.js";
import { findOrCreateUser } from "./users.js";

export type BotContext = Context & { user: User };

type ReplyMarkup = InlineKeyboard | Keyboard | ReplyKeyboardRemove;

type BotReply = { text: string; keyboard?: ReplyMarkup };

type UpdateStatus = (text: string) => Promise<unknown>;

type FoundPlaceMenu = Extract<NewMenu, { source: "url" | "mapsPhotos" }>;

const NO_KEYBOARD: ReplyKeyboardRemove = { remove_keyboard: true };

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
};

const DEFAULT_DRAFT_UPDATE_INTERVAL_MILLISECONDS = 600;
const ALBUM_WAIT_MILLISECONDS = 1500;
const EXCHANGE_KEPT_MILLISECONDS = 30 * 60_000;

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
}: BotDependencies): Bot<BotContext> {
  const bot = new Bot<BotContext>(token, { botInfo });
  if (conversationLog) logBotConversation(bot, conversationLog);
  const lastLocations = new Map<number, Coordinates>();
  const lastNamedPlaces = new Map<number, NamedPlaces>();
  const lastExchanges = new Map<number, { messages: SessionMessage[]; at: number }>();
  const earlierExchange = (userId: number): SessionMessage[] => {
    const exchange = lastExchanges.get(userId);
    return exchange && Date.now() - exchange.at < EXCHANGE_KEPT_MILLISECONDS
      ? exchange.messages
      : [];
  };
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
    await replyHtml(context, reply.text, { reply_markup: reply.keyboard });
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
    return {
      text: menuSummary(menu, profile, context.user.languageCode, {
        sourceUrl: session.sourceUrl,
        placeShown: session.googlePlaceId !== null,
        fromMapsPhotos: session.menuSource === "google_maps_photos",
      }),
      keyboard: summaryKeyboard(session.id, context.user.languageCode),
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
      return { text: session.source === "url" ? messages.unreadableLink : messages.unreadableFile };
    }
    if (session.googlePlaceId === null) await rememberSentLink(context, session, menu);
    return showMenu(context, session, menu, profile);
  };

  const recommendFromMenu = async (context: BotContext, menu: Menu, wish: string) =>
    recommend({
      ai,
      profile: await findFoodProfile(database, context.user.id),
      menu,
      wish,
      languageCode: context.user.languageCode,
    });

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
    if (view === "recommendation") {
      await appendSessionHistory(database, session.id, [
        { role: "user", content: messagesFor(languageCode).menu.views.recommendation.button },
        { role: "assistant", content: pageText },
      ]);
    }
  };

  const followUpReply = async (
    context: BotContext,
    reply: OnboardingReply,
    session: MenuSession | undefined,
    menu: Menu | undefined,
  ): Promise<BotReply> => {
    if (!reply.menuWish || !session || !menu) return reply;
    const judged = (await judgedMenu(context, session, menu)).menu;
    if (!judged) return { text: messagesFor(context.user.languageCode).menu.unreadableFile };
    return recommendFromMenu(context, judged, reply.menuWish);
  };

  const menuReply = async (context: BotContext, session: MenuSession): Promise<BotReply> => {
    if (!session.pending) return readAndShowMenu(context, session);
    const questions = await currentQuestions(database, context.user);
    const savedForLater = messagesFor(context.user.languageCode).menu.savedForLater;
    return { text: [savedForLater, ...(questions ? [questions] : [])].join("\n\n") };
  };

  const receiveMenu = async (context: BotContext, menu: NewMenu) => {
    const pending = !(await isOnboardingFinished(database, context.user.id));
    const session = await saveMenu(database, context.user.id, menu, { pending });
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
    const remembered = await findMenuLink(database, place.id);
    if (remembered) {
      const reply = await openLink({ url: remembered.url, source: remembered.menuSource });
      if (reply) return reply;
      await updateStatus(messages.searchingMenu(escapeHtml(place.name)));
    }
    const found = await findPlaceMenu({ ai, place });
    if (found && found.url !== remembered?.url) {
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
      return;
    }
    if (!reply) {
      await awaitMenuFor(database, context.user.id, place);
      await updateStatus(messages.places.menuNotFound(name));
      return;
    }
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
    if (!context.from) return;
    context.user = await findOrCreateUser(database, context.from);
    await next();
  });

  bot.command("start", async (context) => {
    const finished = await isOnboardingFinished(database, context.user.id);
    await replyHtml(
      context,
      messagesFor(context.user.languageCode).greeting(context.user.firstName),
      finished ? { reply_markup: hereKeyboard(context.user.languageCode) } : {},
    );
    if (finished) return;
    const questions = await startOnboarding(database, context.user, "/start");
    if (questions) await replyHtml(context, questions.text);
  });
  bot.command("profile", async (context) =>
    replyHtml(
      context,
      foodProfileText(await findFoodProfile(database, context.user.id), context.user.languageCode),
    ),
  );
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
      const questions = await restartOnboarding(database, context.user);
      await replyHtml(context, messages.foodProfile.cleared, { reply_markup: NO_KEYBOARD });
      await replyHtml(context, questions.text);
    } else if (choice === "cancel") {
      await replyHtml(context, messages.reset.kept);
    } else {
      const profile = await findFoodProfile(database, context.user.id);
      await replyHtml(context, foodProfileText(profile, context.user.languageCode));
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
    const center = lastLocations.get(context.user.id);
    if (!center) {
      await replyHtml(context, messagesFor(context.user.languageCode).places.listOutOfDate);
    }
    return center;
  };

  bot.callbackQuery(NEXT_PLACES_DATA, async (context) => {
    await context.answerCallbackQuery();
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
  const pickPlace = async (context: BotContext, placeId: string, otherPlacesData: string) => {
    const center = lastLocations.get(context.user.id);
    const languageCode = context.user.languageCode;
    const place = await placeDetails(context, placeId);
    if (!place) return;
    if (place.openNow === false) {
      await replyHtml(context, placeCard(place, center, languageCode), {
        reply_markup: otherPlacesKeyboard(otherPlacesData, languageCode),
        noLinkPreview: true,
      });
      await replyHtml(
        context,
        messagesFor(languageCode).places.closedQuestion(escapeHtml(place.name)),
        { reply_markup: placeCardKeyboard(place, otherPlacesData, languageCode) },
      );
      return;
    }
    await replyHtml(context, placeCard(place, center, languageCode), {
      reply_markup: placeCardKeyboard(place, otherPlacesData, languageCode),
      noLinkPreview: true,
    });
  };

  bot.callbackQuery(PLACE_DATA, async (context) => {
    await context.answerCallbackQuery();
    const [, shown = "", radius = "", placeId = ""] = context.match;
    await pickPlace(context, placeId, nearbyPlacesData(ringFrom(shown, radius)));
  });
  bot.callbackQuery(NAMED_PLACE_DATA, async (context) => {
    await context.answerCallbackQuery();
    await pickPlace(context, context.match[1] ?? "", NAMED_PLACES_DATA);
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
    await replyHtml(context, answer.text, { reply_markup: answer.keyboard });
  });
  bot.callbackQuery(FIND_MENU_DATA, async (context) => {
    await context.answerCallbackQuery();
    await context.editMessageReplyMarkup().catch(() => {});
    const place = await placeDetails(context, context.match[1] ?? "");
    if (place) await findMenuOnline(context, place);
  });
  bot.callbackQuery(/^(place|places|further|more|next|named):/, async (context) => {
    await context.answerCallbackQuery();
    await replyHtml(context, messagesFor(context.user.languageCode).places.listOutOfDate);
  });
  bot.callbackQuery(/^menu:/, async (context) => {
    await context.answerCallbackQuery();
    await replyHtml(context, messagesFor(context.user.languageCode).menu.menuGone);
  });
  const searchByName = async (context: BotContext, query: PlaceQuery): Promise<BotReply> => {
    const languageCode = context.user.languageCode;
    const searchedNear = query.near ? undefined : lastLocations.get(context.user.id);
    const messages = messagesFor(languageCode).places;
    const text = nameQuery(query);
    let found;
    try {
      found = await places.byName({
        query: text,
        ...(searchedNear ? { near: searchedNear } : {}),
        languageCode,
      });
    } catch (error) {
      console.error("Place Search failed", error instanceof Error ? error.message : error);
      return { text: messages.unavailable };
    }
    if (found.length === 0) return { text: messages.nothingByName(escapeHtml(text)) };
    const named = { found, ...(searchedNear ? { searchedNear } : {}) };
    lastNamedPlaces.set(context.user.id, named);
    return namedPlaceList(named, languageCode);
  };

  const answerText = async (context: BotContext, text: string) => {
    const finished = await isOnboardingFinished(database, context.user.id);
    const locationHeld = lastLocations.has(context.user.id);
    const activeSession = finished
      ? await findActiveMenuSession(database, context.user.id)
      : undefined;
    const activeMenu = activeSession?.menu ?? undefined;
    await replyWithDraft(context, async (onText): Promise<BotReply> => {
      const reply = finished
        ? await answerAfterOnboarding(database, ai, context.user, text, onText, {
            activeMenu:
              activeSession && activeMenu
                ? {
                    placeName: activeMenu.place.name,
                    menuText: menuAsText(activeMenu),
                    judgedForOlderProfile:
                      activeMenu.judgedFor !==
                      profileFingerprint(await findFoodProfile(database, context.user.id)),
                    history: await loadSessionHistory(database, activeSession.id),
                  }
                : undefined,
            locationHeld,
            earlier: earlierExchange(context.user.id),
          })
        : await answerDuringOnboarding(database, ai, context.user, text, onText, locationHeld);
      lastExchanges.delete(context.user.id);
      if (reply.placeQuery) return searchByName(context, reply.placeQuery);
      if (!finished && !reply.menuUrl && (await isOnboardingFinished(database, context.user.id))) {
        return { ...reply, keyboard: hereKeyboard(context.user.languageCode) };
      }
      if (!reply.menuUrl) {
        const answer = await followUpReply(context, reply, activeSession, activeMenu);
        const exchange: SessionMessage[] = [
          { role: "user", content: text },
          { role: "assistant", content: answer.text },
        ];
        if (activeSession) await appendSessionHistory(database, activeSession.id, exchange);
        else if (finished)
          lastExchanges.set(context.user.id, { messages: exchange, at: Date.now() });
        return answer;
      }
      const session = await saveMenu(
        database,
        context.user.id,
        { source: "url", url: reply.menuUrl, note: text },
        { pending: !(await isOnboardingFinished(database, context.user.id)) },
      );
      return menuReply(context, session);
    });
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
  };

  const showFurther = async (
    context: BotContext,
    center: Coordinates,
    shownUpToMeters: ReturnType<typeof shownUpTo>,
  ) => {
    const languageCode = context.user.languageCode;
    let result;
    try {
      result = await searchFurther(places, center, shownUpToMeters, languageCode);
    } catch (error) {
      console.error("Place Search failed", error instanceof Error ? error.message : error);
      await replyHtml(context, messagesFor(languageCode).places.unavailable);
      return;
    }
    const { area, found } = result;
    const answer =
      found.length > 0 ? placeList(found, area, languageCode) : nothingFound(area, languageCode);
    const text =
      shownUpToMeters > 0
        ? `${answer.text}\n\n${messagesFor(languageCode).places.sayTheName}`
        : answer.text;
    await replyHtml(context, text, { reply_markup: answer.keyboard });
  };

  bot.on("message:location", async (context) => {
    const { latitude, longitude } = context.message.location;
    lastLocations.set(context.user.id, { latitude, longitude });
    await showFurther(context, { latitude, longitude }, 0);
  });
  bot.on("message", (context) =>
    replyHtml(context, messagesFor(context.user.languageCode).unsupportedMessageHint),
  );
  return bot;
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
