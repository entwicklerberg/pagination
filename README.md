# super-pagination

Пагинация для больших списков: клиент забирает **блок** записей (по умолчанию 1000), листает страницы внутри блока без запросов и подгружает следующий блок, только когда пользователь вышел за границу. Блоки кэшируются (LRU), общее число записей периодически пересчитывается дешёвым запросом.

| Пакет | Что внутри |
|---|---|
| [`@entwicklerberg/core`](packages/core) | чистый TypeScript без DOM и зависимостей: настройки, экранирование, окно страниц, блоки, `total`, контроллер |
| [`@entwicklerberg/react`](packages/react) | `usePagination`, `<Pagination />`, стили и иконки; подходит для Next.js App Router и SSR |

> Scope `@entwicklerberg` (npm-аккаунт владельца). В npm пакеты пока не опубликованы.

## Примеры

- [`examples/react-vite`](examples/react-vite): Vite + React, 20 000 пользователей, задержка ответа 300 мс, счётчик запросов на экране.
- [`examples/next`](examples/next): то же на Next.js (App Router).

```bash
pnpm install && pnpm build
pnpm --filter example-react-vite dev   # http://localhost:5173
pnpm --filter example-next dev         # http://localhost:3000
```

В обоих примерах запись №4 содержит `<img onerror=...>`: она показывается как текст и ничего не исполняет.

В dev-режиме StrictMode запускает эффект дважды, поэтому счётчик может показать на один запрос больше (первый отменяется); в production-сборке запрос один.

## Разработка

```bash
pnpm lint && pnpm test --coverage && pnpm build
pnpm changeset                          # описать изменение для версии
cd packages/react && pnpm pack          # собрать тарболл для проверки установки
```

Публикацию (`changeset publish`) делает владелец после создания npm-организации или проверки доступа к scope @entwicklerberg.

## Лицензия

MIT
