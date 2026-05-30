# Telegram Clone — Backend

## Локальный запуск

```bash
npm install
npm start
# сервер на http://localhost:3001
```

## Деплой на Railway

1. Зайди на https://railway.app и войди через GitHub
2. Нажми **New Project → Deploy from GitHub repo**
3. Залей эту папку в GitHub репозиторий (или используй Railway CLI)
4. Railway автоматически найдёт `package.json` и запустит `npm start`
5. После деплоя Railway даст тебе URL вида `https://ЧТО-ТО.up.railway.app`
6. Скопируй этот URL в фронтенд: `src/services/api.ts` → строка `const API_URL = 'https://ЧТО-ТО.up.railway.app'`
7. Там же поставь `USE_MOCK = false`

## Переменные окружения (опционально)

В Railway можно задать:
- `JWT_SECRET` — секретный ключ для токенов (любая случайная строка)
- `PORT` — Railway ставит сам, не трогай
