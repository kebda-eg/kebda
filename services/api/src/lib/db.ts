import sql from 'mssql';

let poolPromise: Promise<sql.ConnectionPool> | undefined;

export function getPool(): Promise<sql.ConnectionPool> {
  const server = process.env.SQL_SERVER;
  const database = process.env.SQL_DATABASE;
  const user = process.env.SQL_USER;
  const password = process.env.SQL_PASSWORD;

  if (!server || !database || !user || !password) {
    throw new Error('Azure SQL is not configured. Set SQL_SERVER, SQL_DATABASE, SQL_USER, and SQL_PASSWORD.');
  }

  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool({
      server,
      database,
      user,
      password,
      options: {
        encrypt: true,
        trustServerCertificate: process.env.SQL_TRUST_SERVER_CERTIFICATE === 'true'
      },
      pool: { min: 0, max: 10, idleTimeoutMillis: 30000 },
      connectionTimeout: 15000,
      requestTimeout: 15000
    }).connect().catch((error: unknown) => {
      poolPromise = undefined;
      throw error;
    });
  }

  return poolPromise;
}

export function isDatabaseError(error: unknown): boolean {
  return error instanceof Error;
}

export { sql };
