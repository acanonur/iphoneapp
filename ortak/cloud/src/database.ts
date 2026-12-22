/** The database inside a Durable Object, behind the interface the sync code is written against. */

import type { Db, SqlValue, Statement } from '../../server/src/database.js';

export class ProjectDatabase implements Db {
  private inTransaction = false;
  private rowsWritten = 0;

  constructor(private readonly storage: DurableObjectStorage) {}

  prepare(sql: string): Statement {
    // Statements are cached by their text, so there is nothing to hold on to.
    const query = (params: SqlValue[]) => {
      const cursor = this.storage.sql.exec(sql, ...params);
      const rows = cursor.toArray();
      this.rowsWritten += cursor.rowsWritten;
      return rows;
    };
    return {
      run: (...params) => query(params),
      get: (...params) => query(params)[0],
      all: (...params) => query(params),
    };
  }

  /** How many rows have been written since this was last asked, as Cloudflare counts them. */
  countWritten(): number {
    const { rowsWritten } = this;
    this.rowsWritten = 0;
    return rowsWritten;
  }

  exec(sql: string): void {
    this.storage.sql.exec(sql);
  }

  transaction<T>(work: () => T): T {
    if (this.inTransaction) return work();

    this.inTransaction = true;
    try {
      return this.storage.transactionSync(work);
    } finally {
      this.inTransaction = false;
    }
  }
}
