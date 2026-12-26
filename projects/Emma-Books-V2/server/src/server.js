import { loadConfig } from "./config.js";
import { openDatabase } from "./database.js";
import { createHttpServer } from "./http.js";
import { createRepository } from "./repository.js";

const config = loadConfig();
const database = openDatabase(config.dataDir);
const repository = createRepository(database);
const server = createHttpServer({ repository, config });

server.listen(config.port, config.host, () => {
  console.log(`Ayoub OS is running at http://${config.host}:${config.port}`);
  if (config.host !== "127.0.0.1" && config.host !== "localhost") {
    console.log(
      "Local-network mode is enabled. Use a strong MOBILE_API_TOKEN and a trusted network.",
    );
  }
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
