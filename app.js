import 'dotenv/config'
import http from 'http'
import express from 'express'
import { db } from "./startup/db.js";
import { _config } from "./startup/config.js";
import { routers } from "./startup/routers.js";
import { attachRelay } from "./relay.js";

const app = express()

app.set('trust proxy', 1)

routers(app)
db()
_config()

const port = process.env.PORT || 5000
const server = http.createServer(app)
attachRelay(server)
server.listen(port, () => console.log(`listening on port ${port}...`))

export default app