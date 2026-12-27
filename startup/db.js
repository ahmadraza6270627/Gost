import mongoose from "mongoose"
import logger from "./logging.js"   // same startup/ folder — correct

// The password can be part of MONGO_URI, or set on its own in MONGO_PASSWORD
// (with MONGO_USER). On its own it needs no URL encoding.
export function connectionOptions(env = process.env) {
    const password = env.MONGO_PASSWORD?.trim()
    if (!password) return {}
    if (!env.MONGO_USER) throw new Error("MONGO_USER must be set when MONGO_PASSWORD is used")

    return { user: env.MONGO_USER.trim(), pass: password, authSource: "admin" }
}

export function db() {
    const mongoURI = process.env.MONGO_URI
    if (!mongoURI) throw new Error("MONGO_URI environment variable is not set")

    mongoose.connect(mongoURI, connectionOptions())
        .then(() => console.log("Connected to MongoDB"))
        .catch((err) => logger.error(err.message, err))
}
