// «База данных» примера: 20 000 пользователей, задержка ответа и счётчик запросов.
export interface User {
  id: number;
  name: string;
  email: string;
}

export const TOTAL_USERS = 20_000;
const DELAY_MS = 300;
/** Запись-ловушка для проверки XSS: если разметка исполнится, на странице появится window.__xss. */
export const XSS_INDEX = 3;
const XSS_NAME = '<img src=x onerror="window.__xss = (window.__xss || 0) + 1">';

export interface Stats {
  load: number;
  count: number;
}

const SERVER_STATS: Stats = Object.freeze({ load: 0, count: 0 });
let stats: Stats = SERVER_STATS;
const listeners = new Set<() => void>();

function bump(key: keyof Stats): void {
  stats = { ...stats, [key]: stats[key] + 1 };
  for (const fn of [...listeners]) fn();
}

export const statsStore = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  getSnapshot: (): Stats => stats,
  getServerSnapshot: (): Stats => SERVER_STATS, // ссылка должна быть стабильной
};

function makeUser(index: number): User {
  const id = index + 1;
  return { id, name: index === XSS_INDEX ? XSS_NAME : `Пользователь ${id}`, email: `user${id}@example.com` };
}

function delay(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, DELAY_MS);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });
}

/** Загрузчик блока: считает запросы «к базе». */
export async function loadUsers({ offset, limit, signal }: { offset: number; limit: number; signal: AbortSignal }) {
  bump('load');
  await delay(signal);
  const end = Math.min(offset + limit, TOTAL_USERS);
  const items: User[] = [];
  for (let i = offset; i < end; i += 1) items.push(makeUser(i));
  return { items, total: TOTAL_USERS };
}

/** Дешёвый запрос количества. */
export async function fetchUsersCount(): Promise<number> {
  bump('count');
  await new Promise((resolve) => setTimeout(resolve, 50));
  return TOTAL_USERS;
}
