# Инструкция по развёртыванию

## Локальный запуск

Приложение можно открыть напрямую через `index.html`, но для проверки деплоя лучше запускать локальный сервер:

```bash
python -m http.server 8000
```

После этого откройте `http://localhost:8000`.

## GitHub Pages

Текущая версия уже использует относительные пути, поэтому перед деплоем не нужно добавлять `<base href>` и не нужно вручную править `index.html`.

### Шаг 1. Подготовить репозиторий

```bash
git init
git add .
git commit -m "Prepare project for GitHub Pages"
```

### Шаг 2. Создать репозиторий на GitHub

1. Создайте публичный репозиторий.
2. Если это project site, используйте имя вроде `dedliner`.
3. Если это user site, используйте имя `<username>.github.io`.

### Шаг 3. Запушить код

```bash
git remote add origin https://github.com/<username>/<repo>.git
git branch -M main
git push -u origin main
```

### Шаг 4. Включить GitHub Pages

1. Откройте `Settings -> Pages`.
2. В блоке `Build and deployment` выберите `Source: GitHub Actions`.
3. Workflow из `.github/workflows/deploy.yml` выполнит публикацию автоматически.

### Шаг 5. Проверить результат

1. Откройте вкладку `Actions`.
2. Дождитесь успешного выполнения `Deploy to GitHub Pages`.
3. Адрес сайта будет таким:
   - `https://<username>.github.io/<repo>/` для project site
   - `https://<username>.github.io/` для user site

## Что важно

- `index.html`, `style.css`, `script.js`, `manifest.json` и `404.html` должны лежать в корне репозитория.
- Все пути в проекте уже относительные и совместимы с GitHub Pages.
- Если после деплоя старые файлы продолжают отображаться, очистите кэш браузера и перезагрузите GitHub Pages deployment.
