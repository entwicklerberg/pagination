# @super-pagination/react

React-адаптер пагинации: хук `usePagination`, компонент `<Pagination />`, стили и встроенные SVG-иконки.
Совместим с SSR и Next.js App Router (сборка начинается с `"use client"`). Пагинатор создаётся в эффекте, поэтому на сервере запросов нет.

## Установка

```bash
pnpm add @super-pagination/react react
```

## Пример

```tsx
import { Pagination, usePagination } from '@super-pagination/react';
import '@super-pagination/react/styles.css';

export function Users({ filter }: { filter: string }) {
  const paginator = usePagination<User>({
    load: ({ offset, limit, signal }) => fetchUsers({ offset, limit, filter, signal }), // { items, total? }
    fetchTotal: () => fetchUsersCount(filter),
    settings: { pageSize: 20, theme: { color: '#0a58ca' } },
    resetKey: filter, // смена ключа сбрасывает на страницу 1
  });

  return (
    <>
      <ul>{paginator.snapshot.items.map((u) => <li key={u.id}>{u.name}</li>)}</ul>
      <Pagination paginator={paginator} ariaLabel="Пользователи" />
    </>
  );
}
```

## Возможности

- Число кнопок подбирается по ширине контейнера (`ResizeObserver`).
- Скрытая вкладка не опрашивает `fetchTotal`.
- `load` и `fetchTotal` можно передавать новыми функциями на каждый рендер: пагинатор не пересоздаётся.
  Пересоздание происходит только при смене содержимого `settings`.
- `<Pagination icons classNames ariaLabel />`: свои иконки (узел или функция), классы `root/button/active/dots/icon`.
- Тема (`settings.theme`) становится CSS-переменными `--sp-color`, `--sp-border`, `--sp-active-bg`, `--sp-active-color`, `--sp-radius`.

## styles.css

`import '@super-pagination/react/styles.css'` подключает базовые стили (классы `sp-root`, `sp-list`, `sp-button`, `sp-active`, `sp-dots`, `sp-icon`). Кнопки не меньше 40x40 px, виден `:focus-visible`.
