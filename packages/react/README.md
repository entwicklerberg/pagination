# @super-pagination/react

React-адаптер пагинации: хук `usePagination`, компонент `<Pagination />`, стили и встроенные SVG-иконки.
Работает с SSR и Next.js App Router (сборка начинается с `"use client"`). Пагинатор создаётся в эффекте, поэтому на сервере запросов нет.

## Установка

```bash
pnpm add @super-pagination/react react
```

`@super-pagination/core` ставится автоматически; `toSafeString` и `PaginationConfigError` реэкспортируются из react-пакета. Другие модули ядра (`/controller`, `/window` и т. д.) требуют `pnpm add @super-pagination/core`. `react >= 18` это peer-зависимость.

## Быстрый старт

```tsx
import { Pagination, usePagination } from '@super-pagination/react';
import '@super-pagination/react/styles.css';

export function Users({ filter }: { filter: string }) {
  const paginator = usePagination<User>({
    // Один запрос за блок (по умолчанию 1000 записей). Верните { items, total? }.
    load: ({ offset, limit, signal }) => fetchUsers({ offset, limit, filter, signal }),
    // Дешёвый запрос количества, например SELECT count(*) или значение из кэша.
    fetchTotal: () => fetchUsersCount(filter),
    settings: { pageSize: 20 },
    resetKey: filter, // смена ключа сбрасывает кэш и возвращает на страницу 1
  });

  return (
    <>
      <ul>{paginator.snapshot.items.map((u) => <li key={u.id}>{u.name}</li>)}</ul>
      <Pagination paginator={paginator} ariaLabel="Пользователи" />
    </>
  );
}
```

Передавайте `signal` в `fetch`: устаревшие запросы отменяются, когда пользователь ушёл дальше.

## Стартовые параметры (`settings`)

| Параметр | По умолчанию | Допустимо | Смысл |
|---|---|---|---|
| `pageSize` | `10` | целое 1..1000 | записей на странице |
| `chunkSize` | `1000` | кратен `pageSize`, до 100000 | записей в одном запросе |
| `maxChunks` | `5` | 1..100 | блоков в кэше (LRU) |
| `prefetchPages` | `2` | 0..1000 | за сколько страниц до конца блока грузить следующий |
| `slots` | `7` | нечётное 5..101 | число элементов панели до измерения ширины |
| `minSlots` / `maxSlots` | `5` / `11` | нечётные 5..101 | границы автоподбора по ширине |
| `refreshIntervalMs` | `300000` | `0` или 15000..86400000 | период пересчёта `total`, мс |
| `staleOnTotalChange` | `true` | boolean | при смене `total` перезагружать остальные блоки при заходе |
| `theme` | см. «Стили» | цвета и радиус | значения для CSS-переменных |

Неизвестный ключ, строка вместо числа (`'10'`) или значение вне границ дают `PaginationConfigError` сразу при создании, а не тихую подмену.

### Интервал пересчёта `total`

| Список | `refreshIntervalMs` |
|---|---|
| быстро меняется (заказы, события) | `60000` (60 с) |
| обычный (пользователи, каталог) | `300000` (5 мин, по умолчанию) |
| архив, редко меняется | `900000` (15 мин) |
| неизменяемый | `0` (выключить; `refreshTotal()` вручную) |

Минимум 15 с: чаще опрашивать базу вредно. Скрытая вкладка не опрашивает вовсе, при ошибках интервал растёт экспоненциально, к периоду добавляется джиттер ±10 %.

## Стили и иконки

`import '@super-pagination/react/styles.css'` подключает базовые стили (необязательно: можно писать свои на классах `sp-root`, `sp-list`, `sp-button`, `sp-active`, `sp-dots`, `sp-icon` или передать `classNames`). Кнопки не меньше 40x40 px, виден `:focus-visible`.

Внешний вид задаётся CSS-переменными. `settings.theme` проверяется (только `#hex`, `rgb()`, `hsl()`, `var(--x)`; радиус `0`, `px|rem|em|%` или `var(--x)`) и превращается в переменные:

| Параметр темы | Переменная | По умолчанию |
|---|---|---|
| `color` | `--sp-color` | `#b40e0e` |
| `borderColor` | `--sp-border` | `#000000` |
| `activeColor` | `--sp-active-color` | `#41ff35` |
| `activeBackground` | `--sp-active-bg` | `#ffffff` |
| `radius` | `--sp-radius` | `0` |

Иконки: `<Pagination icons={{ first, last, prev, next, prevStep, nextStep, dots }} />`, каждая это `ReactNode` или функция. Подписи кнопок (`aria-label`): проп `labels`.

## Next.js (App Router)

Ничего дополнительного: файл уже начинается с `"use client"`, импорт `styles.css` работает из клиентского компонента (проверено на Next 16, CSS попадает в сборку). `useSyncExternalStore` с серверным снимком даёт ту же разметку при гидратации; запросы стартуют только в браузере. Рабочий пример: [`examples/next`](../../examples/next).

## Безопасность

- Текст записей выводите как обычные дети React (`{u.name}`): React экранирует их сам.
- Для `dangerouslySetInnerHTML`, `v-html` и серверной генерации HTML оборачивайте каждое значение в `toSafeString` (экспортируется из `@super-pagination/react`, тот же самый из `@super-pagination/core/escape`). Не оборачивайте значения, которые идут как дети React: будет двойное экранирование (`&amp;lt;`).
- `ariaLabel`, `labels` и номера страниц компонент выводит сам.
- Настройки и тема проверяются по белому списку до попадания в CSS.
- Ответы `load` и `fetchTotal` проверяются: `items` должен быть массивом, `total` целым числом не меньше 0.

## Известные ограничения

- Ширина кнопки страницы в расчёте слотов оценочная (`max(40, 20 + 9 * цифры)` px), не измеренная; резерв на шесть навигационных кнопок берётся всегда.
- `goTo(+Infinity)` ведёт на последнюю страницу, `NaN` и не число на первую.
