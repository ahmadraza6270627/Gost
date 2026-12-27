import 'dotenv/config'
import http from 'http'
import express from 'express'
import { db } from "./startup/db.js";
import { _config } from "./startup/config.js";
import { routers } from "./startup/routers.js";
import { createRelayBus } from "./startup/relayBus.js";
import { attachRelay } from "./relay.js";

const app = express()

app.set('trust proxy', 1)

routers(app)
db()
_config()

const server = http.createServer(app)
attachRelay(server, createRelayBus())

// Vercel runs the exported server itself (see api/app.js).
if (!process.env.VERCEL) {
  const port = process.env.PORT || 5000
  server.listen(port, () => console.log(`listening on port ${port}...`))
}

export default server
