import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { readdirSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import type { PoolConfig } from 'pg';
import { dbNames, verifyCampus } from './campusDatabases.ts';

const keys = new Map(
  [...dbNames].map(([code, name]) => [
    code,
    name.replace('slotmatch_', '').toUpperCase() + '_DATABASE_URL',
  ]),
);

export function campusUrls(env: NodeJS.ProcessEnv) {
  if (![...keys.values()].some((key) => env[key] !== undefined)) return null;
  if (env.DATABASE_URL || env.DATABASE_URL_UNPOOLED) {
    throw Error('Do not mix campus URLs with single-database or admin credentials.');
  }
  const urls = new Map<string, URL>();
  for (const [code, key] of keys) {
    const input = env[key];
    const name = dbNames.get(code);
    if (!input || !URL.canParse(input)) throw Error('Missing or invalid ' + key + '.');
    const url = new URL(input);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.username !== name ||
      url.pathname !== '/' + name ||
      !url.password ||
      [...url.searchParams.keys()].some((k) => !['sslmode', 'channel_binding'].includes(k))
    ) {
      throw Error('Expected the dedicated database and role for ' + key + '.');
    }
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      url.searchParams.set('sslmode', 'verify-full');
    }
    urls.set(code, url);
  }
  return urls;
}

// Only the explicitly requested local workaround uses a public resolver. Keep
// the original hostname for SNI and certificate checks. Never send credentials.
async function connection(url: URL, publicDns: boolean): Promise<PoolConfig> {
  if (!publicDns) return { connectionString: url.href };
  if (!url.hostname.endsWith('.neon.tech')) throw Error('Expected a Neon host.');
  const query = new URLSearchParams({ name: url.hostname, type: 'A' });
  const response = await fetch('https://cloudflare-dns.com/dns-query?' + query, {
    headers: { accept: 'application/dns-json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error('DNS lookup failed.');
  const result = (await response.json()) as { Answer?: { type: number; data: string }[] };
  const host = result.Answer?.find((r) => r.type === 1 && isIPv4(r.data))?.data;
  if (!host) throw Error('No database address found.');
  return {
    host,
    port: Number(url.port || 5432),
    database: url.pathname.slice(1),
    user: url.username,
    password: decodeURIComponent(url.password),
    ssl: { servername: url.hostname, rejectUnauthorized: true },
  };
}

// The hosted app has data access only. An administrator applies migrations
// separately, through a direct connection, before deploying a new version.
export async function hostedCampuses(urls: Map<string, URL>, publicDns = false) {
  const prisma = new Map<string, PrismaClient>();
  const close = async () => {
    await Promise.all([...prisma.values()].map((client) => client.$disconnect()));
  };
  const required = readdirSync(new URL('../prisma/migrations/', import.meta.url), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  try {
    for (const [code, name] of dbNames) {
      const url = urls.get(code);
      if (!url) throw Error('Missing connection for ' + code + '.');
      const client = new PrismaClient({
        adapter: new PrismaPg({
          ...(await connection(url, publicDns)),
          max: 8,
          connectionTimeoutMillis: 15000,
          enableChannelBinding: true,
        }),
      });
      prisma.set(code, client);
      const [identity] = await client.$queryRaw<{ db: string; role: string; other: boolean }[]>`
        SELECT current_database() AS db, current_user AS role, EXISTS (
          SELECT FROM pg_database WHERE datname IN ('slotmatch_noida','slotmatch_solan','slotmatch_guna')
          AND datname <> current_database() AND has_database_privilege(current_user, oid, 'CONNECT')
        ) AS other`;
      if (identity.db !== name || identity.role !== name || identity.other)
        throw Error('Invalid campus database permissions for ' + code + '.');
      const applied = await client.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      if (!required.every((m) => applied.some((r) => r.migration_name === m)))
        throw Error('Pending migrations for ' + code + '.');
      await verifyCampus(client, code);
    }
    return { prisma, close };
  } catch (error) {
    await close();
    // Driver errors can include connection details. Limit logs to the campus and error code.
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';
    const detail =
      error instanceof Error &&
      /^(Invalid campus database permissions|Unexpected owner or college|Pending migrations|Missing connection)/.test(
        error.message,
      )
        ? error.message
        : 'Check connectivity, permissions and migrations.';
    throw Error(
      'Hosted campus startup failed (' + [...prisma.keys()].at(-1) + ' ' + code + '). ' + detail,
    );
  }
}
