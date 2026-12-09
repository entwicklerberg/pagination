'use client';

import { useSyncExternalStore } from 'react';
import { Pagination, usePagination } from '@super-pagination/react';
import '@super-pagination/react/styles.css';
import { fetchUsersCount, loadUsers, statsStore, type User } from './fake-db';

export function Users() {
  const stats = useSyncExternalStore(statsStore.subscribe, statsStore.getSnapshot, statsStore.getServerSnapshot);
  const paginator = usePagination<User>({
    load: loadUsers,
    fetchTotal: fetchUsersCount,
    settings: { pageSize: 20, chunkSize: 1000 },
  });
  const { snapshot } = paginator;

  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 720, margin: '24px auto', padding: '0 16px' }}>
      <h1>Пользователи</h1>
      <p data-testid="stats">
        Запросов блока: <b data-testid="load-count">{stats.load}</b>, запросов количества:{' '}
        <b data-testid="count-count">{stats.count}</b>
      </p>
      <p data-testid="status">
        Страница {snapshot.page} из {snapshot.pageCount}, статус: {snapshot.status}
      </p>
      <ul data-testid="list">
        {snapshot.items.map((u) => (
          <li key={u.id}>
            {u.id}. {u.name} ({u.email})
          </li>
        ))}
      </ul>
      <Pagination paginator={paginator} ariaLabel="Пользователи" />
    </main>
  );
}
