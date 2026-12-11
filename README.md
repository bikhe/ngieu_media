# Media Events — Комплексная система управления медиацентром

[![Backend: Django REST Framework](https://img.shields.io/badge/Backend-Django_REST_Framework-green?style=flat-square&logo=django)](https://www.djangoproject.com/)
[![Frontend: Vite + React + TS](https://img.shields.io/badge/Frontend-React_+_Vite_+_TS-646CFF?style=flat-square&logo=react)](https://react.dev/)
[![Update Broker: FastAPI](https://img.shields.io/badge/Update_Broker-FastAPI-009688?style=flat-square&logo=fastapi)](https://fastapi.tiangolo.com/)
[![Database: PostgreSQL 15](https://img.shields.io/badge/Database-PostgreSQL_15-336791?style=flat-square&logo=postgresql)](https://www.postgresql.org/)
[![Tasks: Celery](https://img.shields.io/badge/Tasks-Celery-37814A?style=flat-square&logo=celery)](https://docs.celeryq.dev/)
[![Cache/Broker: Redis](https://img.shields.io/badge/Broker-Redis-DC382D?style=flat-square&logo=redis)](https://redis.io/)
[![Proxy: Nginx](https://img.shields.io/badge/Proxy-Nginx-009639?style=flat-square&logo=nginx)](https://nginx.org/)
[![Bot: Telegram API](https://img.shields.io/badge/Bot-Telegram_API-26A5E4?style=flat-square&logo=telegram)](https://core.telegram.org/bots)
[![Docker: Supported](https://img.shields.io/badge/Docker-Supported-2496ED?style=flat-square&logo=docker)](https://www.docker.com/)

**Media Events** — это комплексная экосистема для автоматизации работы медиацентра (фотографов, видеографов, монтажеров, операторов дронов). Проект позволяет организаторам оперативно создавать заявки на съемку и бронировать необходимое оборудование из единого склада, а исполнителям (СМИ) — отслеживать, находить, бронировать и брать задачи в работу через удобное кроссплатформенное веб-приложение.

---

## Архитектура системы

Система построена на базе микросервисной архитектуры с единой точкой входа через Nginx (в production) и REST API для коммуникации между компонентами. В качестве брокера сообщений и кэша используется Redis, а фоновые задачи выполняются воркерами Celery.

### Схема взаимодействия компонентов

```mermaid
graph TD
    Client[Пользователь / Браузер] -->|Запросы 80/443| Nginx{Nginx Reverse Proxy}
    
    %% Nginx Routing
    Nginx -->|Frontend SPA| Frontend[React + Vite + TS]
    Nginx -->|/static/ & /media/| Static[Статика & Медиа]
    Nginx -->|/api/| Backend[Django REST API]
    Nginx -->|/stream/| UpdateBroker[Update Broker <br> FastAPI SSE]
    
    %% Internal Connections
    Backend -->|Чтение/Запись| DB[(PostgreSQL 15)]
    Backend -.->|Фоновые задачи| Redis[(Redis)]
    Backend -.->|Pub/Sub обновления| Redis
    
    Celery[Celery Worker] -.->|Читает задачи| Redis
    Celery -->|Запись результатов| DB
    Celery -.->|Отправка уведомлений| TG[Telegram API]
    
    UpdateBroker -.->|Обновления по правам пользователя| Backend
    
    Bot[Telegram Bot <br> Aiogram] -.->|Открытие приложения| TG
```

---

## Ключевые возможности

*   **Ролевая модель и допуски:** 
    *   *Администраторы* имеют полный контроль над системой, складом техники, метриками и пользователями. При входе попадают в подробный дашборд.
    *   *Организаторы* могут создавать мероприятия, описывать требования к съемке, бронировать технику и координировать команду (с доступом на чтение и общение в чате).
    *   *Исполнители (СМИ)* видят доступные задачи в соответствии со своим профессиональным грейдом (например, PRO, VIDEO, DRONE) и принимают их в работу.
*   **Статусная модель заявок:** Заявки проходят через жизненный цикл: Ожидание (PENDING) -> Открыто (OPEN) -> В работе (IN_PROGRESS) -> На проверке / Выполнено (COMPLETED).
*   **Интегрированный склад оборудования:** При назначении исполнителя на съемку за ним автоматически или вручную закрепляется необходимый комплект техники.
*   **Event-чаты с Live Updates:** Каждая заявка снабжена локальным изолированным чатом для обсуждения технических деталей. Все новые сообщения доставляются в реальном времени через Server-Sent Events (SSE).
*   **Фоновые задачи:** Celery выполняет отправку уведомлений и плановую очистку технических данных.
*   **Telegram-бот:** При включённой интеграции отправляет нейтральное уведомление без содержимого заявки или чата.
*   **Динамические Feature Toggles:** Гибкое отключение/подключение модулей системы без пересборки.

---

## Технологический стек

### Frontend
*   **React 19 + TypeScript** — основа пользовательского интерфейса.
*   **Vite 8** — сверхбыстрый сборщик проектов.
*   **Material UI (MUI v9)** — библиотека готовых компонентов с поддержкой тем (включая `@emotion`).
*   **React Router v7** — клиентская маршрутизация.
*   **Axios** — HTTP-клиент для взаимодействия с API.

### Backend
*   **Python 3.x**
*   **Django 4.2+ & Django REST Framework (DRF)** — основное API.
*   **FastAPI** — выделенный высокопроизводительный сервис (Update Broker) для раздачи Server-Sent Events (SSE) клиентам.
*   **Celery** — обработчик фоновых задач.
*   **Aiogram** — асинхронный фреймворк для Telegram-бота.
*   **Gunicorn** — WSGI HTTP сервер.

### Инфраструктура и Хранение данных
*   **PostgreSQL 15 (PostGIS)** — основное реляционное хранилище.
*   **Redis 7** — брокер сообщений для Celery, кэш и публикация технических событий.
*   **Nginx** — веб-сервер и обратный прокси.
*   **Docker & Docker Compose** — контейнеризация всех компонентов.

---

## Структура репозитория

```bash
├── frontend/           # Единое кроссплатформенное SPA (React, Vite, TS, MUI)
├── backend/            # Серверная часть (микросервисы)
│   ├── api/            # Основной REST API, Celery-воркер и Telegram-бот (Django, DRF)
│   └── update-broker/  # Микросервис для Real-Time обновлений по SSE (FastAPI)
├── nginx/              # Конфигурационные файлы Nginx для production-сборки
├── docker-compose.yml  # Локальный Docker-compose (Development) со всеми сервисами
└── docker-compose.prod.yml # Боевой Docker-compose (Production)
```

---

## Быстрый старт (Локальная разработка)

Все компоненты полностью контейнеризированы, что позволяет запустить весь стек (включая БД и кэш) одной командой.

### Шаг 1. Переменные окружения (`.env`)

Скопируйте `backend/api/.env.example` в `backend/api/.env`. Сгенерируйте собственные `SECRET_KEY` и `DB_PASSWORD`.

*   Для локального HTTP укажите `JWT_COOKIE_SECURE=False`, `COOKIE_DOMAIN=none` и `CORS_ALLOWED_ORIGINS=http://localhost:5173`. Telegram по умолчанию выключен.
*   В папке `frontend/` проверьте файл `.env` (по умолчанию `VITE_API_URL=http://localhost:8000/api`).

### Шаг 2. Запуск контейнеров

В корневой директории проекта выполните команду сборки и запуска:
```bash
docker compose --env-file backend/api/.env up -d --build
```

Будут запущены следующие сервисы: `db` (Postgres), `redis`, `backend`, `frontend`, `update-broker` и `celery_worker`. Бот вынесен в дополнительный профиль `telegram`.

### Запуск без Docker

Для локальной разработки можно использовать интерактивный лаунчер. Он не запускает Telegram-бота:

```bash
./scripts/dev.sh
```

В меню доступны запуск основного набора (`backend`, `update-broker`, `frontend`), Celery, остановка и просмотр логов. Настройки сохраняются в `.dev.env`, а логи и PID-файлы — в `.dev/`; оба пути добавлены в `.gitignore`.

Перед первым запуском должны быть установлены локальные PostgreSQL/PostGIS и Redis. Для запуска без меню доступны:

```bash
./scripts/dev.sh all     # зависимости, миграции и основной набор
./scripts/dev.sh status
./scripts/dev.sh stop
```

### Шаг 3. Миграции и создание Администратора

Миграции базы данных применяются автоматически при старте основного контейнера `backend`. Чтобы войти в панель управления, создайте суперпользователя:
```bash
docker compose --env-file backend/api/.env exec backend python manage.py createsuperuser
```
Введите имя пользователя, email и пароль.

### Локальные адреса сервисов:

*   **Frontend (React/Vite):** [http://localhost:5173/](http://localhost:5173/)
*   **Django Admin (Бэкенд панель):** [http://localhost:8000/admin/](http://localhost:8000/admin/)
*   **Интерактивная REST API документация:** [http://localhost:8000/api/](http://localhost:8000/api/)
*   **FastAPI Update Broker:** [http://localhost:8001/stream](http://localhost:8001/stream)

---

## Развертывание в Production

Для боевого сервера используется файл конфигурации `docker-compose.prod.yml`, обеспечивающий сборку фронтенд-приложения в статические файлы и их раздачу через оптимизированный Nginx с поддержкой SSL-сертификатов.

### Инструкция по деплою:

1.  **Настройка доменов и DNS:** 
    Направьте ваши поддомены (например, `admin.yourdomain.com`, `mobile.yourdomain.com`, `api.yourdomain.com`) на IP-адрес вашего сервера.
2.  **Генерация SSL-сертификатов:**
    Установите `certbot` на сервере и получите сертификаты. Nginx ожидает пути `/etc/letsencrypt/live/...`.
3.  **Переменные окружения для Production:**
    В `backend/api/.env` задайте `DEBUG=False`, `JWT_COOKIE_SECURE=True`, уникальный `SECRET_KEY` и реквизиты PostgreSQL. Добавьте API-домен и внутреннее имя `backend` в `ALLOWED_HOSTS`. Согласуйте с доменами Nginx значения `VITE_API_URL`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` и `COOKIE_DOMAIN` (только для CSRF). Заполните публичные сведения о данных согласно разделу ниже.
4.  **Запуск production-окружения:**
    ```bash
    docker compose --env-file backend/api/.env -f docker-compose.prod.yml up -d --build
    ```
5.  **Сбор статики Django:**
    Выполните сборку статических файлов бэкенда для их корректной раздачи через Nginx:
    ```bash
    docker compose --env-file backend/api/.env -f docker-compose.prod.yml exec backend python manage.py collectstatic --noinput
    ```

### Персональные данные и переход на новую версию

[Аудит и вопросы для оператора](PRIVACY_AUDIT.md). Адрес `/privacy` доступен без авторизации. Публичные значения `PRIVACY_OPERATOR`, `PRIVACY_CONTACT` и `PRIVACY_POLICY_URL` (HTTPS) возвращает `/api/public-config/`. Заполните их данными оператора и ссылкой на утверждённую политику. До этого страница содержит только описание работы сервиса и предупреждение.

- Обновляйте клиент, API, брокер, Celery и Nginx согласованно. Требуется повторный вход. Ранее выпущенные JWT без серверного сеанса больше не принимаются. Срок access-токена составляет 15 минут, серверный сеанс действует до 30 дней. Выход отзывает текущий сеанс, смена пароля делает предыдущие сеансы недействительными.
- До отключения входа через Telegram обеспечьте пользователям рабочие пароли. В существующих окружениях явно задайте `ENABLE_TELEGRAM_BOT=False`, уберите токен, остановите старый бот и проверьте старую очередь перед запуском обработчиков. При необходимости остановите прежний контейнер командой `docker compose --env-file backend/api/.env -f docker-compose.prod.yml --profile telegram stop bot`. Один профиль Compose управляет только процессом бота. Для разрешённой интеграции нужны флаг, токен, HTTPS-адрес WebApp и запуск Compose с `--profile telegram`.
- Поток обновлений использует краткоживущую HttpOnly-cookie `stream_ticket`. Nginx передаёт брокеру только эту cookie, брокер передаёт её значение Django в заголовке `X-Stream-Ticket`. Не включайте cookie и заголовки авторизации в логи. Не копируйте приватные материалы в каталог статики. Nginx закрывает прямую выдачу `/media/`.
- Аудит API пишет JSON в stderr без тел, URL-параметров и содержимого сообщений. Опрос ленты и OPTIONS пропускаются. Ограничьте доступ к журналам и настройте их защищённое хранение и ротацию отдельно от базы приложения.
- Отдельный Celery Beat в production ежечасно очищает истёкшие сеансы. Для удаления старых уведомлений из UpdateLog задайте утверждённый срок в днях через `UPDATE_LOG_RETENTION_DAYS`. При значении 0 удаление по возрасту выключено. Эта настройка не распространяется на сами сообщения, заявки, журналы аудита и резервные копии.

Предварительный подсчёт старых записей с лишними полями не меняет БД.

```bash
docker compose --env-file backend/api/.env -f docker-compose.prod.yml exec backend python manage.py minimize_updates
```

После проверки требований к сохранению доказательств и истории добавьте `--apply` для необратимого удаления лишних полей уведомлений. Исходные сообщения и события остаются в своих таблицах.

---

## Полезные команды при администрировании

*   **Просмотр логов всех контейнеров в реальном времени:**
    ```bash
    docker compose logs -f
    ```
*   **Просмотр логов конкретного сервиса (например, Telegram-бота или Celery-воркера):**
    ```bash
    docker compose logs -f bot
    docker compose logs -f celery_worker
    ```
*   **Принудительная остановка системы и очистка всех данных БД и кэшей:**
    ```bash
    docker compose down -v
    ```
*   **Вход внутрь контейнера бэкенда для отладки (Django shell):**
    ```bash
    docker compose exec backend python manage.py shell
    ```

## Проверки качества

Перед отправкой изменений выполните из корня репозитория:

```bash
npm ci --prefix frontend
npm run lint
npm run build
```

Установите пакеты из `backend/api/requirements.txt` в активное Python-окружение
или в `.venv` в корне репозитория. Тесты Django запускаются из `backend/api`
командой `python manage.py test --settings=core.test_settings`.

Для браузерных тестов выполните из корня:

```bash
npm ci
npx playwright install chromium
npm run test:e2e
```

Playwright запускает Django на порту 8199 и Vite на порту 5199. Для каждого
прогона создаются отдельная база SQLite и тестовые аккаунты. Отчёт сохраняется
в `playwright-report/`. GitHub Actions запускает тесты Django, линтер, сборку
фронтенда и браузерные тесты на каждый pull request.

---

## Лицензия

Проект распространяется под лицензией **MIT**. Подробности в файле [LICENSE](LICENSE).
