'use client';

import { useSyncExternalStore } from 'react';
import { Pagination, Preloader, usePagination } from '@entwicklerberg/react';
import '@entwicklerberg/react/styles.css';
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
      <Preloader
        active={snapshot.status === 'loading'}
        size={44}
        light={{ background: '#808080', color: '#b40e0e', opacity: 0.5 }}
        dark={{ background: '#000000', color: '#41ff35', opacity: 0.6 }}
        animation="spin"
      >
        <ul data-testid="list">
          {snapshot.items.map((u) => (
            <li key={u.id}>
              {u.id}. {u.name} ({u.email})
            </li>
          ))}
        </ul>
      </Preloader>
      <Pagination paginator={paginator} ariaLabel="Пользователи" />
    </main>
  );
}
