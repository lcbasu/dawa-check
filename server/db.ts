import pg from 'pg'
import { createDatabaseConnector } from '@aws-amplifygen3/db-js'

// One pool per server process. db-js finds the backend: the local stack under
// `local run`, the deployment's branch when deployed. No connection string is
// ever stored in the repo or the environment.
let poolPromise: Promise<pg.Pool> | null = null

export function pool(): Promise<pg.Pool> {
  poolPromise ??= (async () => {
    const db = createDatabaseConnector()
    const p = new pg.Pool({ ...(await db.pgConfig()), max: 4, idleTimeoutMillis: 30_000 })
    p.on('error', (err) => console.error('pg pool error', err.message))
    return p
  })().catch((err) => {
    poolPromise = null
    throw err
  })
  return poolPromise
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<pg.QueryResult<T>> {
  return (await pool()).query<T>(text, params)
}
