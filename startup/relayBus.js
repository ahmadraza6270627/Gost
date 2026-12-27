import { randomUUID } from 'crypto'
import mongoose from 'mongoose'
import { encrypt, decrypt } from '../encrypt.js'

// Shares chat events between server instances through MongoDB. People in the same
// topic can be connected to different instances, and hosts such as Vercel close
// each connection every few minutes. Events are encrypted and deleted after ~2 minutes.

const POLL_MS = 1000
const LOOKBACK_MS = 10_000
const MAX_REPLAY_MS = 60_000

const relayEventSchema = new mongoose.Schema({
  topic: { type: String, required: true, index: true },
  origin: { type: String, required: true },
  clientId: { type: String, required: true },
  payload: { type: String, required: true },
  createdAt: { type: Date, default: Date.now, expires: 120 }
})

const RelayEvent = mongoose.model('RelayEvent', relayEventSchema)

const mongoStore = {
  ready: () => mongoose.connection.readyState === 1,
  add: event => RelayEvent.create(event),
  find: query => RelayEvent.find(query).sort({ createdAt: 1 }).lean()
}

export function createRelayBus({ store = mongoStore, onError = console.error } = {}) {
  const origin = randomUUID()
  const delivered = new Map()
  let polling = false

  return {
    // Every instance also saves its own events, so they can be replayed after a reconnect.
    async publish(topic, clientId, payload) {
      try {
        await store.add({ topic, origin, clientId, payload: encrypt(JSON.stringify(payload)) })
      } catch (err) {
        onError('relay publish failed:', err.message)
      }
    },

    // Events a client missed while it was disconnected.
    async missed(topic, clientId, missedMs) {
      const age = Math.min(Math.max(Number(missedMs) || 0, 0) + 3000, MAX_REPLAY_MS)

      try {
        const events = await store.find({
          topic,
          clientId: { $ne: clientId },
          createdAt: { $gt: new Date(Date.now() - age) }
        })
        return events.map(event => JSON.parse(decrypt(event.payload)))
      } catch (err) {
        onError('relay replay failed:', err.message)
        return []
      }
    },

    // Calls deliver(topic, payload) for events published by other instances.
    start(getTopics, deliver) {
      return setInterval(async () => {
        const topics = getTopics()
        if (polling || topics.length === 0 || !store.ready()) return
        polling = true

        try {
          const now = Date.now()
          for (const [id, at] of delivered) {
            if (now - at > LOOKBACK_MS * 2) delivered.delete(id)
          }

          const events = await store.find({
            topic: { $in: topics },
            origin: { $ne: origin },
            _id: { $nin: [...delivered.keys()] },
            createdAt: { $gt: new Date(now - LOOKBACK_MS) }
          })

          for (const event of events) {
            delivered.set(String(event._id), now)
            deliver(event.topic, JSON.parse(decrypt(event.payload)))
          }
        } catch (err) {
          onError('relay poll failed:', err.message)
        } finally {
          polling = false
        }
      }, POLL_MS)
    }
  }
}
