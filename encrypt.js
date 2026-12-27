import crypto from 'crypto'
import 'dotenv/config'

const ALGORITHM = 'aes-256-cbc'
if (!process.env.ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY is not set!')

// AES-256 needs exactly 32 bytes. Use a 32-byte key as is, hash any other length.
const RAW_KEY = Buffer.from(process.env.ENCRYPTION_KEY, 'utf8')
const KEY = RAW_KEY.length === 32
    ? RAW_KEY
    : crypto.createHash('sha256').update(RAW_KEY).digest()
const IV_LENGTH = 16

export function encrypt(text) {
    const iv = crypto.randomBytes(IV_LENGTH)
    const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv)
    const encrypted = Buffer.concat([cipher.update(text), cipher.final()])
    return iv.toString('hex') + ':' + encrypted.toString('hex')
}

export function decrypt(text) {
    try {
        const [ivHex, encryptedHex] = text.split(':')
        if (!encryptedHex) return text
        const iv = Buffer.from(ivHex, 'hex')
        const encrypted = Buffer.from(encryptedHex, 'hex')
        const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv)
        return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString()
    } catch {
        return text
    }
}