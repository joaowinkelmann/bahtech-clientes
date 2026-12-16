import { createApp } from './app';
import { buildContainer } from './container';
import { loadConfig } from './Shared/Infrastructure/Config';
import { migrate } from './Shared/Infrastructure/Migrate';

const config = loadConfig();
if (config.persistence === 'postgres' && process.env.MIGRATE_ON_BOOT !== 'false') await migrate(config.databaseUrl);
const container = await buildContainer(config);
const app = createApp(container).listen({ port: config.port, hostname: process.env.HOST ?? '0.0.0.0' });

console.log(`Bahtech Clientes ${config.version.version} (${config.version.commit}) em http://${app.server?.hostname}:${app.server?.port}`);

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, async () => {
    await app.stop();
    await container.close();
    process.exit(0);
  });
}
