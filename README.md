<h1 align="center">
  <img src="docs/cover.svg" alt="Mini Blog / Notes — личный блокнот с разметкой Markdown" width="100%">
</h1>

<p align="center">
  <a href="#быстрый-старт">Быстрый старт</a> ·
  <a href="#первая-заметка">Первая заметка</a> ·
  <a href="#api">API</a> ·
  <a href="#разработка">Разработка</a>
</p>

В **Mini Blog / Notes** можно начать писать без регистрации. Редактор показывает результат под текстом и восстанавливает недописанную заметку после перезагрузки. Войдите в аккаунт, чтобы сохранять записи на сервере, закреплять важное и собирать избранное.

<details>
<summary><strong>Посмотреть редактор и список заметок</strong></summary>

![Заметка «Маршрут на субботу» в редакторе, предпросмотр Markdown и две записи демо-пользователя](docs/editor.png)

</details>

## Быстрый старт

Для локальной разработки подойдут **Node.js 24 и npm 11**. SQLite хранит данные в одном файле, отдельный сервер базы данных не нужен.

### 1. Установите зависимости

`npm ci` установит зависимости обоих пакетов по общему `package-lock.json`. Все команды после клонирования выполняйте из корня проекта.

```bash
git clone https://github.com/Mil1n/Mini-Blog-Notes.git
cd Mini-Blog-Notes
npm ci
```

### 2. Подготовьте базу

Создайте файл **`backend/.env`**. Для локального запуска достаточно двух строк.

```dotenv
DATABASE_URL="file:./dev.db"
PORT=4000
```

Примените [схему Prisma](backend/prisma/schema.prisma). Команда создаст файл `backend/prisma/dev.db`, таблицы и клиент Prisma.

```bash
npm exec --workspace backend -- prisma db push
```

Демо-данные необязательны. Чтобы сразу войти и увидеть две заметки, выполните команду один раз на новой базе.

```bash
npm run seed --workspace backend
```

> [!WARNING]
> Повторный запуск `seed` удаляет все заметки пользователя `demo@example.com` и создаёт заново **Welcome note** и **Draft idea**.

### 3. Запустите приложение

Откройте два терминала в корне проекта. Корневая команда `npm run dev` только выводит подсказку.

| Терминал | Команда | Что открыть |
| --- | --- | --- |
| 1 · API | `npm run dev --workspace backend` | [Проверка API](http://localhost:4000/health) → `{"status":"ok"}` |
| 2 · Веб-приложение | `npm run dev --workspace frontend` | [Страница входа](http://localhost:5173/auth) |

После `seed` на странице входа достаточно нажать **Login**. В форме уже указаны `demo@example.com` и `password`. Если вы пропустили `seed`, выберите **Register** и создайте свой аккаунт.

## Первая заметка

1. Введите заголовок «Маршрут на субботу», теги `велосипед, выходные` и категорию `Поездки`.
2. В поле **Markdown content** напишите `Встречаемся у **старого моста** в 10:00.` Под редактором появится текст с выделенным местом встречи.
3. Нажмите **Save draft**, откройте фильтр **draft** и введите в поиске `велосипед`. Поиск работает по заголовку, тексту, категории и тегам загруженных заметок.
4. Нажмите **Pin**, чтобы закрепить запись, или **☆**, чтобы добавить её в избранное.

| Действие | Где останется текст |
| --- | --- |
| Просто закрыть вкладку | В `localStorage` этого браузера. Незавершённый текст общий для аккаунтов в одном профиле браузера. |
| **Save draft** | В базе данных как личный черновик с меткой **Draft**. |
| **Publish** | В личном списке без метки **Draft**. Другие пользователи запись не увидят. |

## API

Базовый адрес — `http://localhost:4000/api`. Регистрация и вход возвращают `{ token, user }`. Для `GET /auth/me` и всех операций с заметками передавайте заголовок `Authorization: Bearer <token>`.

| Метод и путь | Результат |
| --- | --- |
| `POST /auth/register` | Создаёт аккаунт по `email`, `username` и `password`. |
| `POST /auth/login` | Принимает `email` и `password`. Срок действия JWT — 7 дней. |
| `GET /auth/me` | Возвращает данные текущего пользователя. |
| `POST /auth/logout` | Отвечает `204`. Клиент удаляет токен локально, сервер его не отзывает. |
| `GET /notes` | Возвращает `{ items, nextCursor }`. Сначала идут закреплённые записи, внутри групп — недавно изменённые. |
| `POST /notes` | Создаёт запись. Обязательны `title` (до 120 символов) и `content`. |
| `PATCH /notes/:id` | Меняет переданные поля. Например, `{"draft": false}` снимает метку черновика. |
| `DELETE /notes/:id` | Удаляет запись и возвращает `204`. |

<details>
<summary><strong>Пример запроса и фильтры списка</strong></summary>

```http
POST /api/notes HTTP/1.1
Host: localhost:4000
Authorization: Bearer <token>
Content-Type: application/json

{
  "title": "Маршрут на субботу",
  "content": "Встречаемся у **старого моста** в 10:00.",
  "tags": ["велосипед", "выходные"],
  "category": "Поездки",
  "draft": true
}
```

Запрос `GET /api/notes?draft=true&limit=10` вернёт до десяти черновиков. Также доступны `category`, `pinned=true`, `favorite=true`, `q` и `cursor`. По умолчанию `limit` равен 50, максимум — 100. Сервер применяет текстовый поиск `q` после выборки из базы, поэтому совпадения за пределами выборки могут не попасть в ответ.

</details>

## Разработка

| Часть проекта | Где искать |
| --- | --- |
| React 18 · TypeScript · Tailwind CSS | [Редактор и список заметок](frontend/src/modules/notes/NotesPage.tsx), [маршруты](frontend/src/app/router), [хранилища Zustand](frontend/src/app/store) |
| HTTP-клиент | [Запросы к API и обработка сессии](frontend/src/shared/api/client.ts) |
| Express · TypeScript · Zod | [Регистрация и JWT](backend/src/modules/auth), [проверка данных и операции с заметками](backend/src/modules/notes) |
| Prisma · SQLite | [Модели User и Note](backend/prisma/schema.prisma), [демо-данные](backend/prisma/seed.ts) |
| Vitest | [Поиск по заметкам](tests/filterNotes.test.ts), [нормализация тегов](backend/src/modules/notes/tags.test.ts) |

```bash
npm run lint   # проверка типов TypeScript в обоих пакетах
npm test       # запуск тестов Vitest
npm run build  # сборка frontend/dist и backend/dist
```

<details>
<summary><strong>Настройки и частые ошибки</strong></summary>

- **Изменили порт API.** Укажите полный адрес с суффиксом `/api` в `frontend/.env`, например `VITE_API_URL=http://localhost:4100/api`. Перезапустите Vite.
- **Ошибка 403 при загрузке движка Prisma.** Разрешите HTTPS-доступ к `binaries.prisma.sh` и повторите подготовку базы, не отключая проверку контрольных сумм.
- **Клиент Prisma не инициализирован.** После установки зависимостей или изменения схемы выполните `npm run prisma:generate --workspace backend`.
- **Настраиваете сервер вне локальной разработки.** Задайте случайный `JWT_SECRET` в окружении бэкенда. В режиме `NODE_ENV=production` он обязателен. Демо-аккаунт с известным паролем предназначен только для локальной базы.

</details>
