import { NexusService } from './server.js';

const port = process.env.NEXUS_SERVICE_PORT ? Number(process.env.NEXUS_SERVICE_PORT) : 47821;
const host = process.env.NEXUS_SERVICE_HOST ?? '127.0.0.1';
const desktopBootstrapToken = process.env.NEXUS_DESKTOP_TOKEN;
// Never pass desktop authentication or Electron launch flags to CLI agents.
delete process.env.NEXUS_DESKTOP_TOKEN;
delete process.env.ELECTRON_RUN_AS_NODE;

const service = new NexusService({
  port,
  host,
  desktopBootstrapToken,
  autoDiscoverLocalAccounts: process.env.NEXUS_AUTO_DISCOVER_LOCAL !== '0',
});

const info = await service.start();
console.log(
  JSON.stringify({
    event: 'nexus_service_ready',
    host: info.host,
    port: info.port,
    instance_id: service.instanceId,
  }),
);

const shutdown = async () => {
  await service.stop();
  process.exit(0);
};

if (process.send) process.once('disconnect', () => void shutdown());
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
