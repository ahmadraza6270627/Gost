import "express-async-errors"
import winston from "winston"

const transports = [
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        })
]

// Vercel's disk is read-only, so log to a file only elsewhere.
if (!process.env.VERCEL) {
    transports.push(new winston.transports.File({
            filename: 'logs/error.log',
            level: 'error'
    }))
}

const logger = winston.createLogger({ transports })

process.on('uncaughtException', (ex) => {
    logger.error('Uncaught Exception: ' + ex.message, { meta: ex });
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection: ' + reason, { meta: reason });
});

export default logger
