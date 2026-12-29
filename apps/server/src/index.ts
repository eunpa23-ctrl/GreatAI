import { buildServer } from './app.js';

const PORT = Number(process.env.PORT || 4170);
const HOST = process.env.HOST || '127.0.0.1';

async function main() {
  const app = await buildServer();
  await app.listen({ port: PORT, host: HOST });
  console.log(`GreatAI server listening at http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error('Failed to start GreatAI server:', err);
  process.exit(1);
});
