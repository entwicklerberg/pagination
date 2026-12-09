# @super-pagination/core

Ядро пагинации на TypeScript: без DOM, без зависимостей. Имя и scope рабочие, окончательные выберет владелец.


Для React используйте `@super-pagination/react`. Здесь собраны модули для любого фреймворка и для сервера.

## Подключение по модулям

```ts
import { toSafeString } from '@super-pagination/core/escape';
import { resolveSettings } from '@super-pagination/core/settings';
import { buildPageWindow } from '@super-pagination/core/window';
import { createPaginator } from '@super-pagination/core/controller'; // блоки, total, снимок состояния
```

## Значения по умолчанию

| Параметр | Значение | Правило |
|---|---|---|
| `pageSize` | 10 | целое 1..1000 |
| `chunkSize` | 1000 | кратен `pageSize`, не меньше него, до 100000 |
| `maxChunks` | 5 | 1..100 |
| `prefetchPages` | 2 | 0..1000 |
| `slots` / `minSlots` / `maxSlots` | 7 / 5 / 11 | нечётные 5..101, `minSlots <= slots <= maxSlots` |
| `refreshIntervalMs` | 300000 | `0` (выключено) или 15000..86400000 |
| `staleOnTotalChange` | `true` | boolean |
| `theme` | см. ниже | цвета только `#hex`, `rgb()`, `hsl()`, `var(--x)` |

Неизвестные ключи и значения вне правил дают `PaginationConfigError`. Строка вместо числа (`'10'`) тоже ошибка.

## Безопасность вывода

`toSafeString(value)` приводит любое значение к строке и заменяет `& < > " ' \``. Не бросает ошибок.

Выводите значение как текст (`textContent`, дети React). Для `innerHTML` и шаблонов строк с HTML оборачивайте каждое значение в `toSafeString`.

## Проверка ввода

Ответы загрузчика (`items`, `total`), число страниц и номер страницы приводятся к безопасным значениям: `total` только целое не меньше 0, номер страницы зажимается в `[1, pageCount]` (`NaN` и не число дают 1, `+Infinity` последнюю), массив записей страницы и снимок заморожены (поверхностно: объекты-записи принадлежат приложению).
