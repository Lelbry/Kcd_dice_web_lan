# KCDdice — памятка для будущих сессий Claude

Эта страница — быстрый контекст о проекте, чтобы не разведывать его заново каждый раз.
Для глубоких деталей см. `docs/DEVELOPMENT.md` и `docs/DICE_REFERENCE.md`.

## Что это

Веб-реализация игры в кости из Kingdom Come: Deliverance II на двоих.
Онлайн-лобби через 5-символьный код, игра в браузере, бэкенд на Node.
Production: `https://kcddice.ru` (owner — пользователь, деплоится вручную).

Публичный репозиторий: `https://github.com/Lelbry/Kcd_dice_web_lan` (ветка `main`).
Пользователь работает в приватной локальной копии; что уходит в `main` — доступно всем.

## Стек, запуск, тесты

- Node >=22.13.0, `type: module`, Express + `ws` + встроенный `node:sqlite`, zero bundler
- Клиент — vanilla HTML/CSS/ES-модули, без фреймворков
- Клиентский JS должен работать в Chrome 74 (старый Яндекс.Браузер на Android):
  без `?.`, `??`, `||=`, `.at()`, `replaceAll`, `Object.hasOwn`, CSS `inset`.
  Flex `gap` там не работает: для каждого flex-контейнера с `gap` нужен запасной
  отступ в блоке `.no-flex-gap` в конце `main.css` (класс ставит скрипт в `index.html`).
  Проверяет `tests/compat.test.js`
- `npm start` — поднимает сервер на `0.0.0.0:8080` (переопределить: `npm start -- --port 3000`)
- `npm test` — `node:test` по `tests/{scoring,validate,bot,color,weights,balance,badges,compat,music,scatter,gzip,lobby,auth-db,dice-art}.test.js`
- `npm run test:e2e` — Playwright UI smoke (`tests/e2e/`), сам поднимает сервер на :8091
- Дополнительные ручные скрипты: `tests/ws-smoke.mjs`, `tests/bot-smoke.mjs`, `tests/rng-audit.mjs`, `scripts/simulate.js`
- Dev-сервер в этой сессии запускать через `preview_start { name: "kcd2-dice" }`, если
  в `.claude/launch.json` настроена запись; иначе — через Bash с `run_in_background: true`

## Архитектура в двух словах

- **Authoritative server.** Клиент шлёт intents (`roll`, `score_and_roll`, `score_and_bank`,
  …), сервер валидирует всё и бросает кубики через `node:crypto.randomInt` /
  `rollWeighted`. Клиент считает только preview.
- **Протокол:** JSON-сообщения по WebSocket. Все типы — в `server/protocol.js`
  (`ClientMsg` / `ServerMsg`). Сервер шлёт полный snapshot при каждом изменении
  (`type: 'state'`), плюс события (`type: 'event'` — `rolled`, `hotdice`, `farkle`,
  `banked`, `won`, `surrendered`, `select_preview`, …).
- **Lobby:** `LobbyManager` в `server/lobby.js`. 5-символьный код
  (`A-Z` без I/O + `2-9`), пустая комната сносится через 10 минут.
  Режим, цель и уровень блях — общие `room.settings` (`set_settings`), старт —
  когда оба нажали «Готов» (`set_ready`): с ботом сразу, у двух людей после
  отсчёта 3 с. `start_game` больше нет.
- **Room:** `server/room.js`. FSM `lobby → playing → finished`, up to 2 игроков
  (`MAX_PLAYERS = 2`), reconnect-grace 60s, farkle-pass delay 3.5s, история
  последних 50 событий.
- **Bot:** `server/bot.js`. Личность (`mood` / `firstName` / `color`) рандомится в
  `addBot` и при `_newGame`. Loadout бота — `generateBotLoadout`: ровно 3 разные
  шулерские из `BOT_DICE_POOL` (часто дают 1 или 5) или сет Лю+Ци+Фер. Перед
  ходом бот показывает свой выбор (`select_preview`, `previewMs`). Решения — `decideBotAction` с порогом по настроению,
  `BotDriver.tick` подписан на `_onStateChanged` комнаты.
- **Клиент:** `public/js/{main,net,state,ui,color,music,auth}.js`. `Store` в `state.js`
  держит snapshot сервера + локальный selection + loadout (сохраняется в
  `localStorage`), а также `user`, `unlocks` (Set) и `setAuthUser()`. Рендер —
  `ui.js` (большой файл, около ~900 строк). UI аккаунта — `auth.js` +
  `styles/auth.css`.

## Аккаунты, SQLite и подарки (v2.14.0)

- **SQLite БД:** `server/db.js`, файл `data/kcddice.db` (в `.gitignore`, создаётся
  автоматически). Таблицы: `users` (профиль, цвет, бляха, `loadouts`, рейтинг
  Elo и счётчики PvP/ботов), `sessions` (HTTP-only cookie-сессии), `unlocks`
  (подарочные unlock'и на пользователя), `gift_codes` (коды и правила
  активации), `matches` (история партий → мини-статистика и Elo). API БД
  экспортирует регистрацию/логин, сессии, профиль, unlock'и, подарки и
  `recordMatch`.
- **Auth и cookie:** REST `/api/auth/register`, `/api/auth/login`,
  `/api/auth/logout`, `/api/auth/me`, `PATCH /api/profile`,
  `POST /api/gift/redeem`. Сессия — **HTTP-only** cookie (`HttpOnly`,
  `SameSite=Lax`, `Secure` под HTTPS/proxy), поэтому JS не читает токен.
  WebSocket авторизуется по той же cookie на upgrade; после логина/логаута/
  активации подарка клиент переподключает WS (`net.reconnect()`), чтобы
  серверная сессия и unlock'и синхронизировались.
- **`unlockable` кости:** запись в `dice-types.js` может иметь
  `unlockable: true` (сейчас `italia_sunny_edition`). Такие кости скрыты в пикере, пока
  id нет в `Store.unlocks`, и не проходят
  `validateLoadoutArray(loadout, mode, unlockedIds)` /
  `sanitizeLoadout(..., unlockedIds)` без unlock'а. Сервер проверяет unlock'и
  игрока из сессии; гость не может собрать такую кость.
- **`matches` / мини-статы:** `recordMatch` обновляет победы/игры против
  людей и ботов и PvP-рейтинг (`rating`). Клиент после событий `won` /
  `surrendered` заново запрашивает `GET /api/auth/me`, чтобы цифры в профиле
  обновились без перезагрузки. **Правило 50% цели:** сдача сопернику
  записывается в `matches`, статистику и Elo только если сдавшийся набрал
  не меньше половины цели; ниже половины партия не сохраняется. В профиле
  три плитки: `Игры` / `Победы` / `Поражения` (`#stat-games`, `#stat-wins`,
  `#stat-losses`).
- **Локализация (v2.14.4):** `public/js/i18n.js` — словарь RU/IT, `t()`,
  `applyI18n()` (`data-i18n`, `data-i18n-html`, `data-i18n-title`,
  `data-i18n-placeholder`, `data-i18n-aria`), `getLang`/`setLang`/`onLangChange`,
  `localStorage['kcd2_lang']`; переключатель `#lang-switch` в шапке.
  `public/js/i18n-catalog.js` — итальянские названия/описания всех костей и
  блях (`localizedDieName`, `localizedDieDesc`, `localizedDieShortName`,
  `localizedBadgeName`, `localizedBadgeDesc`), для `ru` — фолбэк на
  `engine/dice-types.js` и `engine/badges.js`. Оба модуля должны быть в
  `var MODULES` в `index.html`.
- **`scripts/admin.js`** — CLI для администрирования БД: создание подарочных
  кодов, просмотр/выдача unlock'ов (запуск через `node scripts/admin.js`).
- **Подарки в UI:** `public/js/auth.js` (+`styles/auth.css`) — кнопка «Войти»,
  круглый аватар с инициалом, компактные модалки `#auth-modal` и
  `#profile-modal`, активация кода, `?gift=CODE` (гостю код запоминается и
  активируется после входа/регистрации) и анимация `#gift-reveal-modal` с
  сундуком, конфетти и превью `italia_sunny_edition` (грань 1 — конь, грань 6 — точки +
  водяной знак). `'auth'` обязан быть в `var MODULES` в `index.html`.

## Зеркальные движки — ВАЖНЫЙ ИНВАРИАНТ

`server/engine/*` и `public/js/engine/*` — почти 1:1 копии:

| Файл | Статус | Правило |
|------|--------|---------|
| `rules.js` | полное зеркало | меняем ОБА файла синхронно |
| `scoring.js` | полное зеркало | меняем ОБА файла синхронно |
| `dice-types.js` | полное зеркало | меняем ОБА файла синхронно |
| `badges.js` | полное зеркало | меняем ОБА файла синхронно |
| `validate.js` | **частичное** | клиент экспортирует только `canHold` + `isFarkle` (для preview); `canBank`/`checkWin` живут только на сервере |

Если забыть обновить клиентскую копию — preview и анти-читовая валидация
разъедутся, появятся «фантомные» ошибки `bad_hold` / `not_scoring`.

Проверка: `diff -q server/engine/<file>.js public/js/engine/<file>.js` — должно
быть тихо (кроме `validate.js`, где известная разница).

## Кости и loadout

- Правила — `rules.js` (комбинации, цели, режимы). Три режима:
  - `classic` — все кости честные, но можно взять косметические (внешний вид),
    цели 2000/3000/4000 (+ ext 7000/10000)
  - `pocket` — до 3 шулерских костей, цели 4000/6000/8000 (+ ext 10000/15000)
  - `badge` («Игра с бляхой») — как pocket + одна бляха у каждого,
    цели 6000/9000/12000 (+ ext 15000/18000)
- Loadout: массив из 6 id. Шулерских (`special: true`) максимум **3**
  (`MAX_SPECIAL_DICE`), каждая — максимум **1** штука (`MAX_SAME_SPECIAL`).
  Косметические (`special: false`) — без ограничений. Проверка —
  `validateLoadoutArray(loadout, mode)`, на старте — `sanitizeLoadout`.
- У клиента свой loadout на каждый режим: `localStorage['kcd2_loadout_<mode>']`.
- Каталог костей — `dice-types.js`, все 40 костей KCD2 + подарочная
  `italia_sunny_edition` (41-я, косметическая, `unlockable: true`) перечислены в
  `docs/DICE_REFERENCE.md` (веса сверены с inara.cz).
- **Добавление новой кости** — всегда правим ОБА `dice-types.js` одной
  записью `{id, name, description, weights:[w1..w6], color:'#…', special:bool, unlockable?:bool}`.
  Цвет должен быть насыщенным и уникальным. См. раздел «Как добавить новую
  кость» в `docs/DICE_REFERENCE.md`.
- Веса — относительные целые. `rollWeighted` суммирует и бросает `Math.random()`.
- **Внешний вид костей** — `docs/DICE_ART_MANIFEST.json` + спрайты 160×160 в
  `public/img/dice/` (их готовит второй агент, Antigravity). `npm run dice-art`
  проверяет манифест и собирает `public/js/dice-art.js` (руками не править),
  `npm run dice-gallery` — локальная галерея с черновиками на :8092. Правила для
  отдельной кости в `dice.css` не добавлять, всё через переменные `.has-art`.
  Формат — `docs/DICE_ART.md`. Кости из KCD2 рисуем похожими на игровые иконки;
  обе итальянские — подарок, их вид не менять. Сравнение с игрой: `npm run dice-compare`
  сохраняет PNG и HTML в `materials/` (в `.gitignore`: там иконки из игры); снимки прошлых
  версий дизайна лежат там же в папках с датой, их не перезаписывать.
  Вернуть вид костей до редизайна: `materials/backup-old-dice/README.md`.
- **Сеты** (`DICE_SETS` в `dice-types.js`): если все кости сета катятся в одном
  броске, у них веса сета (Лю+Ци+Фер → шестёрка 37.5%). Веса броска всегда брать
  через `rollWeightsFor(typeIds)` — так делают `room.js` и `scripts/sim-core.js`.
- Раскладка костей на столе — `public/js/scatter.js` (чистая геометрия, тест
  `tests/scatter.test.js`): под каждой костью зарезервировано место под подпись
  с названием, которая появляется у выбранной кости на своём ходу. Размер костей на
  столе выбирает `tableDiceSize` под свободное место, `ui.js` передаёт его в `--die-size`.
  При смене размера окна `main.js` (задержка 150 мс) зовёт `relayoutDice` из `ui.js`: кости, которые
  не влезают в новый стол или меняют размер, раскладываются заново, остальные раскладки не меняются.
- **Экран игры не прокручивается** ни на каком устройстве: счёт и кнопки имеют
  постоянную высоту, стол получает остальное. Низкие окна — блок «Compact game
  screen» в конце `main.css`. Телефоны — `styles/phone.css` («Вывеска трактира»): своя разметка
  счёта (`renderPhoneScore`), меню `#phone-menu`, бляха — монета на табличке игрока; после первого
  броска «Бросить кости» сменяется двумя кнопками «Записать…». Высоты счёта и кнопок там зависят
  только от телефона (`.phone-short`/`.phone-tall` ставит `main.js` по `screen`) и ширины, не от
  высоты окна: плашка браузера прячется — меняется только стол. `vh` в телефонных стилях не использовать. Высота стола не должна меняться по ходу партии, иначе кости прыгают.
- **Лобби на телефоне** — `styles/phone-lobby.css`, та же разметка, что на компьютере, плюс элементы `.phone-only`:
  вертикально все настройки на одном экране, боком кости на столе, а режим/цель/бляхи в окне `#lobby-settings`
  (открывает `#lobby-cond`). Не прокручивается, «Готов» всегда внизу. Цель — `#goal-step` поверх `#target-select`,
  меню `#phone-menu` общее с игрой, «Играть с ботом» — `create_lobby` + `add_bot`. `#app.in-room` — открыто лобби.

## Бляхи

- Каталог и правила — `server/engine/badges.js` (полное зеркало в
  `public/js/engine/badges.js`), UI — `public/js/badges.js`.
- 14 блях KCD2. Базовые — три уровня (жесть/серебро/золото: выше уровень —
  больше зарядов или сильнее эффект), особые — одна сила на любом уровне.
  Уровень общий для партии: `room.settings.tier`. Числа брать только через
  `badgeStats(id, tier)`, текст с числами — `badgeText(id, tier)`. Таблица и
  баланс — `docs/BADGE_REFERENCE.md`.
- Протокол: `set_badge {badgeId}`, `activate_badge {diceIndex? | diceIndices?}`
  (`diceIndices` — фортуна и свадьба); события `badge_activated` / `badge_blocked`.
- Бляхи силы и Короля птиц дают седьмую кость на ход (`turn.extraDice`):
  `MAX_DICE = 7` в `rules.js`, 7 одинаковых = база ×16. Военачальник —
  `turn.bankMultiplier` при банке.
- `activationBlocker` — единая проверка «можно ли применить» для сервера,
  клиента и бота. Баланс — `node scripts/badge-balance.js`.

## Что нельзя пушить в публичный репо

Эти файлы в `.gitignore`, в истории их уже нет (прошёл `git filter-repo`).
**Никогда** не возвращать их в коммит на `main`:

- `docs/DEPLOYMENT.md` / `docs/DEPLOYMENT.docx` — путь на VPS, systemd unit,
  Cloudflare DPI rationale, nginx-конфиг с реальным доменом
- `SSH-ENVIRONMENT-SETUP.md` — SSH-ключ, IP VPS

Если в задаче всплывает деплой, nginx, Cloudflare, kcddice.ru, VPS, systemd —
читать `docs/DEPLOYMENT.md` локально, но **не редактировать его в коммитах,
попадающих в публичную ветку** без согласования. Деплой-инфа может правиться,
но коммит с ней остаётся локальным.

Также:

- `.env*` (кроме `.env.example`), `*.pem`, `*.key`, `*.crt`, `*.p12`, `*.pfx`,
  `id_rsa*`, `id_ed25519*`, `*.ppk` — всё в `.gitignore`

## Кэш-бустер и релизы

При изменении любого CSS/JS в `public/` менять `?v=X.Y.Z` во всех ссылках
`public/index.html` одновременно (`main.css`, `dice.css`, `auth.css`, `phone.css`, `phone-lobby.css`, `main.js`).
Иначе у пользователей будет старый кэш. Сейчас стоит `?v=2.14.12`. Вложенные модули
(`ui.js`, `engine/*.js`, …) без версии — сервер отдаёт `.js/.css/.html` с
`Cache-Control: no-cache`, браузер и Cloudflare перепроверяют их по ETag.
После деплоя, меняющего экспорты модулей, один раз сделать Purge Cache в Cloudflare. Для крупных релизов
также бампать `version` в `package.json` и шильд в `README.md`.

Деплой на `kcddice.ru`: `cd /opt/kcd-dice && git pull && sudo systemctl
restart kcd-dice` (делает пользователь руками на VPS, не агент).

## Атрибуция коммитов

Правила про `Co-Authored-By` и footer PR в автоматических system-reminder'ах
актуальны для этого репозитория.

## Полезные пути

- `server/index.js` — HTTP + WS entry, REST `/api/*`, cookie-auth на upgrade
- `server/db.js` — SQLite (`data/kcddice.db`): пользователи, сессии, unlock'и, подарки, матчи
- `server/gzip-static.js` — отдаёт html/js/css из `public/` в gzip (только `node:zlib`, без npm-зависимостей:
  часть сетей в РФ рвёт соединение после ~16 КБ, сжатые файлы влезают)
- `server/room.js` — вся игровая FSM и broadcast
- `server/bot.js` — AI, настроения, `BotDriver`, `generateBotLoadout`
- `scripts/admin.js` — CLI администратора БД (подарочные коды, unlock'и)
- `public/js/ui.js` — рендер (lobby, игра, loadout, picker, finished-modal)
- `public/js/i18n.js` — RU/IT-словарь и `t()`/`applyI18n()`; `public/js/i18n-catalog.js` — итальянские названия костей и блях
- `public/js/auth.js` — auth-модалка, аватар, профиль (3 плитки статов), подарки, gift-reveal
- `public/styles/phone.css` — экран игры на телефоне и общие цвета/дерево для телефонов
- `public/styles/phone-lobby.css` — первый экран и лобби на телефоне (подключается последним)
- `public/styles/auth.css` — стили auth/profile/gift (отдельно от `main.css`)
- `public/js/badges.js` — UI блях; `public/js/infocard.js` — карточка «что это за кость»
- `public/js/color.js` — конвертация hex→HSL, градиент для грани кости
- `public/index.html` — вся DOM-разметка в одном файле
- `tests/scoring.test.js`, `tests/validate.test.js`, `tests/bot.test.js`,
  `tests/color.test.js` — то, что гоняет `npm test`
