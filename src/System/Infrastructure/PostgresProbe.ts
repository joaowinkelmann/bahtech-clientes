import { Pool } from 'pg';

export interface DbNodeStatus {
  name: string;
  role: 'primary' | 'replica' | 'unknown';
  up: boolean;
  latencyMs: number | null;
  version?: string;
  connections?: number;
  maxConnections?: number;
  sizeBytes?: number;
  replicationLagSeconds?: number | null;
  replicas?: { client: string; state: string; lagBytes: number | null }[];
  error?: string;
}

const hostOf = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}`;
  } catch {
    return 'db';
  }
};

/** Sonda o primário e cada réplica (DATABASE_REPLICA_URLS). Nunca devolve credenciais. */
export class PostgresProbe {
  private pools: { name: string; pool: Pool }[];
  constructor(primaryUrl: string, replicaUrls: string[]) {
    this.pools = [primaryUrl, ...replicaUrls].map((url, i) => ({
      name: `${i === 0 ? 'primário' : `réplica ${i}`} (${hostOf(url)})`,
      pool: new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000 }),
    }));
  }

  async status(): Promise<DbNodeStatus[]> {
    return Promise.all(this.pools.map(({ name, pool }) => this.probe(name, pool)));
  }

  private async probe(name: string, pool: Pool): Promise<DbNodeStatus> {
    const t0 = performance.now();
    try {
      const { rows } = await pool.query(`
        SELECT current_setting('server_version') AS version,
               pg_is_in_recovery() AS in_recovery,
               (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())::int AS connections,
               current_setting('max_connections')::int AS max_connections,
               pg_database_size(current_database())::bigint AS size,
               CASE WHEN pg_is_in_recovery() THEN EXTRACT(EPOCH FROM now() - pg_last_xact_replay_timestamp()) END AS lag`);
      const r = rows[0];
      const latencyMs = Math.round((performance.now() - t0) * 10) / 10;
      const node: DbNodeStatus = {
        name,
        role: r.in_recovery ? 'replica' : 'primary',
        up: true,
        latencyMs,
        version: r.version,
        connections: r.connections,
        maxConnections: r.max_connections,
        sizeBytes: Number(r.size),
        replicationLagSeconds: r.lag === null ? null : Number(r.lag),
      };
      if (!r.in_recovery) {
        const rep = await pool.query(
          `SELECT client_addr::text AS client, state, pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn)::bigint AS lag FROM pg_stat_replication`,
        );
        node.replicas = rep.rows.map((x) => ({ client: x.client ?? 'local', state: x.state, lagBytes: x.lag === null ? null : Number(x.lag) }));
      }
      return node;
    } catch (e) {
      return { name, role: 'unknown', up: false, latencyMs: null, error: (e as Error).message.slice(0, 120) };
    }
  }

  async close() {
    await Promise.all(this.pools.map((p) => p.pool.end()));
  }
}
