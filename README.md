# Weekends

A Telegram bot that helps people plan their free time. See [GLOSSARY.md](GLOSSARY.md) for the domain language.

Stack: TypeScript, Node 22+, [grammY](https://grammy.dev), Postgres with [Drizzle](https://orm.drizzle.team), deployed on [Railway](https://railway.com).

## Environment variables

Copy `.env.example` to `.env` and fill it in. `.env` is git-ignored, so real secrets never go in git.

| Variable              | Where        | Description                                                                                                                       |
| --------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `BOT_TOKEN`           | local + prod | Token from @BotFather. Locally `@weekends_planner_dev_bot`, in prod `@weekends_planner_bot`.                                      |
| `ANTHROPIC_API_KEY`   | local + prod | Claude API key from console.anthropic.com. Onboarding talks to Claude Sonnet 5.5.                                                 |
| `GOOGLE_MAPS_API_KEY` | local + prod | Google Maps Platform key with **Places API (New)** enabled, from console.cloud.google.com. Used to find the Place the User is at. |
| `OPENAI_API_KEY`      | local + prod | Optional. OpenAI API key from platform.openai.com, used to transcribe voice messages.                                             |
| `UPDATE_MODE`         | local + prod | `polling` (local, default) or `webhook` (prod).                                                                                   |
| `DATABASE_URL`        | local + prod | Postgres connection string. On Railway, reference the Postgres service's variable.                                                |
| `WEBHOOK_SECRET`      | prod         | Random string (`A-Z a-z 0-9 _ -`). Requests without it get `401`.                                                                 |
| `PUBLIC_URL`          | prod         | Public base URL of the service, e.g. `https://weekends-production.up.railway.app`.                                                |
| `PORT`                | prod         | HTTP port. Railway sets it for you.                                                                                               |
| `TEST_DATABASE_URL`   | tests        | Database for `npm test`. **It is wiped between tests**, so never point it at real data.                                           |

## Run locally

You need Node 22+ and a Postgres. Either:

- **Docker:** `docker compose up -d` starts Postgres on `localhost:5432` (user/password `postgres`) with the databases `weekends` and `weekends_test`. The URLs in `.env.example` match it.
- **Homebrew:** `brew install postgresql@18 && brew services start postgresql@18`, then `createdb weekends && createdb weekends_test`, and use `postgres://<your-mac-user>@localhost:<port>/weekends` URLs.

Then:

```sh
npm install
npm run dev        # migrates the DB, then long-polls with the dev bot (restarts on file changes)
```

`npm run dev` also writes the conversation to `tmp/conversation.log`: every message and tap, every reply and edit with its buttons, the AI's tool calls and the Google Places searches. A shared location appears only as "📍 shared a location", never as coordinates. Watch it with `tail -f tmp/conversation.log`. Any other run writes it only when `CONVERSATION_LOG` names a file.

Send `/start` to `@weekends_planner_dev_bot` and it greets you (in Ukrainian if your Telegram app is set to Ukrainian, otherwise in English), then starts Onboarding: a chat with Claude that fills your Food Profile in 3 grouped questions (what you eat, what you love, drinks), with the choices written into the questions. Replies stream into a "💭 Thinking…" draft word by word. At the end it shows the whole Food Profile for review; after that you can change anything by just saying so ("I've gone vegetarian"). Then send a restaurant Menu: a link or a photo (or an album of photos, collected for 1.5s). For a link, the bot downloads the page and every tab of the same menu it can find (up to 25 pages, public web addresses only, checked again at connection time, at most 5 MB each) and reads the dishes from their embedded data, such as Next.js `__NEXT_DATA__` or schema.org JSON-LD, or else their visible text. A link to a PDF menu (up to 20 MB) is downloaded and given to Claude whole, which writes out the items like it does for photos, keeping every size's price ("80 Kč / 2 pcs 155 Kč"). Claude only describes the place, sorts the categories and judges every item against your Food Profile (suits you, great to try, house special, may contain your allergies). For photos, Claude writes out the items too, merging pages photographed twice. The bot answers with a short Menu Summary and two buttons: "Show full menu" and "What suits me". Right after the summary, Claude writes a description in your language for every item in the background (in parallel batches of 40), so the Full Menu and the Recommendation are usually ready when you tap; otherwise you see "Preparing…" for a few seconds. Long lists come in pages, each a new message, with the buttons only on the newest one. If your Food Profile changes after you send a Menu, the bot reads the Menu again before showing it, so the picks and allergy marks always match your current profile. You can also just type what you're in the mood for, ask about a dish, or follow up ("something lighter?"). The bot keeps one Conversation per User in the `conversation_entries` table, across Onboarding, Menus, Place Searches and profile changes, so it survives restarts. Besides what you and Claude say, it records what the bot showed you and what you tapped, in short tagged lines: Place lists with numbers and ids, Place Cards, Menu Summaries, which menu page you opened (never its text), profile summaries and outcomes such as "menu not found". Temporary status messages are left out. A new Menu becomes the current one (its Menu Session) without the bot forgetting what came before, and Claude can go back to an earlier Menu ("what was the soup at Luchano?"): within 24 hours it reopens that Menu Session as it was, and after that it reads the menu again from its saved link. Every chat turn sends Claude, in this order, a fixed system prompt and tool list, the current Menu, the Conversation, and a short state block (Food Profile, current Menu, current Place, last Place list and roughly where you are), with prompt caching on everything before the state block. `tmp/conversation.log` shows the tokens each request read from the cache. Once a request goes over about 10k tokens, the bot asks Claude for an on-demand compaction (beta `compact-2026-09-04`) of everything but the last 30 or so messages, with instructions that keep Places, Menus and likes but never coordinates or menu items. The next requests start with that summary. Food questions without a Menu get a short helpful answer too. Voice messages work anywhere text does: the bot downloads the voice note, transcribes it with OpenAI (`gpt-4o-mini-transcribe`) and handles the text exactly like a typed message. Without `OPENAI_API_KEY`, or when transcription fails, it politely asks you to type instead. A Menu sent before the Food Profile is complete is saved and answered as soon as Onboarding ends. Once Onboarding is done, a "📍 I'm here" button sits under the chat input. Tap it (or share a location by hand) and the bot looks for food and drink Places within 100 m of you with one Google Places request, and lists the 5 nearest as buttons, each with its distance. A "➕ N more places" button shows the rest, and "Up to 500 m" and "Up to 1 km" buttons look further. The list keeps its buttons, and every Place Card has an "Other places" button that shows the list again; the coordinates for these live only in the buttons. If the Place is closed now, the bot asks before looking for its menu. You can also pick one by saying it ("the second one", "the Copenhagen one"): Claude calls `pick_place`, which works only for a Place from a list shown in the last 3 hours, and you get the same Place Card as a tap. Tap yours: the bot sends a Place Card (with a Google Maps link), then searches the web with Claude for that Place's own menu (checked to really belong to it, never a delivery service; when a chain has a menu for this very branch, matched by its street or district, that one is used; a page with only section names and no dishes with prices doesn't count, while a current PDF of the main menu does, even on a file host the Place's site links to) and reads it like a link you sent. When that page turns out to have no readable menu, it searches once more without it before looking at the Maps photos. The status message turns into the Menu Summary, which leaves out the Place line the card already shows and ends with "📗 Fresh menu from <link>". Your coordinates are never stored or logged: the Conversation only says that you shared a location, and Claude gets the nearest street from memory for 3 hours. When you name a Place instead ("the sushi place near the LEGO store in Prague"), Claude's `find_place` tool searches Google Maps by name within the turn, sees the Places found (name, street, kind, rating), writes the line above the buttons, and can put the likeliest one first or say that none of them fits. `/profile` shows your Food Profile and `/reset` asks for confirmation (reset / keep / check my profile) before deleting it, the whole Conversation and your Menu Sessions, and starting Onboarding again.

The bot keeps only what it needs (ADR 0003). An hourly inactivity sweep, also run when the app starts, deletes Conversation entries older than 30 days and the content of closed Menu Sessions older than 24 hours (a Place's menu link stays). It warns a User who has been silent for 30 days that their data will be deleted in 7 days, and then deletes the User, their Food Profile, Conversation and Menu Sessions if they stay silent, even if the warning couldn't be delivered. Any message, voice message, command or tap counts as activity and starts the 30 days again.

When starting in polling mode, the app deletes any webhook set on that bot. Don't run polling with the prod token.

## Tests

```sh
npm test                           # unit + integration (integration needs TEST_DATABASE_URL)
npx vitest run --project unit      # unit tests only, no database needed
npx vitest run test/onboarding.test.ts   # a single file
```

There are two kinds of tests:

- **Unit** tests (`src/**/*.test.ts`) sit next to the code and cover small pieces such as config parsing and the webhook server's secret check. They need no database.
- **Integration** tests (`test/`) go through one seam (`test/harness.ts`): a Telegram update goes into the real bot, and every outgoing Bot API call is captured by a grammY API transformer instead of reaching Telegram. They use a real Postgres. The AI is replaced by a scripted fake (`test/fake-ai.ts`) passed to `createTestBot({ ai })`, so no test calls Claude. Voice messages are transcribed by a fake too (`test/fake-transcriber.ts`, passed as `createTestBot({ transcriber })`), so no test calls OpenAI. Google Places is a fake as well (`test/fake-places.ts`, passed as `createTestBot({ places })`), so no test calls Google. Migrations run once before the suite, and every table is truncated before each test. `test/inactivity-sweep.test.ts` calls the sweep directly through the test bot (`bot.sweep()`) and ages timestamps in the test database instead of faking the clock.

## Code quality

```sh
npm run typecheck
npm run lint            # oxlint
npm run format          # oxfmt (Prettier-compatible); format:check only checks
npm run check           # all three
```

A [husky](https://typicode.github.io/husky/) pre-commit hook runs `npm run check` and blocks the commit if anything fails. `npm install` sets the hook up.

Lint rules beyond oxlint's defaults (`.oxlintrc.json`):

- **No comments.** `lint/no-comments.js` rejects every comment, including lint-disable comments. Code and names should explain themselves.
- **No abbreviations.** `unicorn/name-replacements` from `eslint-plugin-unicorn` (loaded as an oxlint JS plugin) rejects names like `db`, `ctx`, `req`, `res`, `env`, `err` and `e`. Use `database`, `context`, `request` and so on.

## Database changes

1. Define tables in `src/database/schema.ts`.
2. `npm run database:generate -- --name <what-changed>` writes a SQL migration to `drizzle/`. Commit it. drizzle-kit only changes the shape of tables, so when existing rows need filling in (for example a new column copied from another), add that `UPDATE` by hand at the end of the generated migration, as in `drizzle/0013_conversation.sql`.
3. Migrations run automatically when the app starts, both locally and on every Railway deploy. `npm run database:migrate` runs them by hand.

## Deploy (Railway)

Pushing to `master` deploys automatically. `railway.json` sets the build (`npm run build`), the start command (`npm start`) and a `/health` check. On start, the app runs migrations, starts the HTTP server and registers the webhook `PUBLIC_URL/telegram/webhook` with `WEBHOOK_SECRET` as Telegram's `secret_token`.

One-time setup:

1. On [railway.com](https://railway.com), go to **New Project → Deploy from GitHub repo** and pick `weekends`. Under the service's **Settings → Source**, make sure the branch is `master`.
2. In the same project, go to **+ Create → Database → PostgreSQL**.
3. Under the service's **Settings → Networking**, click **Generate Domain**. That domain is your `PUBLIC_URL`.
4. In the service's **Variables**, set:
   - `BOT_TOKEN`: the **prod** bot token (`@weekends_planner_bot`)
   - `ANTHROPIC_API_KEY`: a Claude API key
   - `OPENAI_API_KEY` (optional): an OpenAI API key, for voice messages
   - `UPDATE_MODE` = `webhook`
   - `WEBHOOK_SECRET`: e.g. the output of `openssl rand -hex 32`
   - `PUBLIC_URL` = `https://<the generated domain>`
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`, a reference to the Postgres service
5. Deploy. The logs should show `Database connected, migrations applied` and `Webhook registered at …`.
