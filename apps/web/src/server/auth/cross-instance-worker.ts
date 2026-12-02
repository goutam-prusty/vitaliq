import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '../db/schema';
import { rotateAndroidRefreshToken } from './android-token';

async function main() {
  const pool = new pg.Pool({
    connectionString: process.env.TEST_DATABASE_URL!,
    max: 5,
  });

  try {
    const db = drizzle(pool, { schema });
    const res = await rotateAndroidRefreshToken({
      refreshToken: process.env.TARGET_REFRESH_TOKEN!,
      dbInstance: db,
    });
    console.log(
      JSON.stringify(
        res
          ? { success: true, accessToken: res.accessToken, refreshToken: res.refreshToken }
          : { success: false },
      ),
    );
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
