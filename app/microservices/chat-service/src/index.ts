import "dotenv/config";
import Fastify from "fastify";
import { fastifyOptions, registerObservability } from "./shared/fastifyObservability.js";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import { assertRequiredConfig } from "./shared/config.js";
import { pool } from "./shared/db.js";
import { jwksCheck, postgresCheck, runReadiness } from "./shared/readiness.js";
import { chatRoutes } from "./routes/chatRoutes.js";
import { chatSocket } from "./websocket/chatSocket.js";

assertRequiredConfig("chat-service", ["DATABASE_URL", "IDENTITY_JWKS_URL", "IDENTITY_ISSUER", "EVENT_SERVICE_URL", "SQUAD_SERVICE_URL"]);

const app = Fastify(fastifyOptions("chat-service"));
registerObservability(app);
const port = Number(process.env.PORT) || 4103;

await app.register(cookie);
await app.register(websocket);

app.get("/health", async () => ({ ok: true, service: "chat" }));
const readinessChecks = {
  database: postgresCheck(pool),
  identityKeys: jwksCheck(process.env.IDENTITY_JWKS_URL),
};
app.get("/ready", async (request, reply) => {
  const result = await runReadiness(readinessChecks);
  if (!result.ok) request.log.warn({ failures: result.failures }, "not ready");
  return reply.code(result.statusCode).send({ ok: result.ok, service: "chat", checks: result.checks });
});

await app.register(chatRoutes);
await app.register(chatSocket);

app.listen({ port, host: "0.0.0.0" }).catch((error) => {
  app.log.error(error);
  process.exit(1);
});