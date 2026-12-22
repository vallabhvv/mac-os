import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: vi.fn() } }));

import { SqliteTable } from '../sqlite-adapter';

describe('SqliteTable', () => {
  it('waits for schema setup before the first query', async () => {
    let tableExists = false;
    const db = {
      select: async () => {
        if (!tableExists) throw new Error('no such table: sourcesMeta');
        return [];
      },
    } as any;

    const opened = Promise.resolve(db);
    const table = new SqliteTable<any, string>('sourcesMeta', 'source_id', opened);
    table.updateDbPromise(
      opened.then(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        tableExists = true;
        return db;
      }),
    );

    await opened;
    await Promise.resolve();
    await expect(table.get('ci')).resolves.toBeUndefined();
  });
});