import pino from 'pino';
import pinoHttp from 'pino-http';

const isProd = process.env.NODE_ENV === 'production';

export const logger = pino({
    level: process.env.LOG_LEVEL || (isProd ? 'info' : 'debug'),
    redact: {
        paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            '*.password',
            '*.token',
            '*.refreshToken',
        ],
        censor: '[REDACTED]',
    },
    ...(isProd
        ? {}
        : {
              transport: {
                  target: 'pino-pretty',
                  options: {
                      colorize: true,
                      translateTime: 'HH:MM:ss',
                      ignore: 'pid,hostname',
                  },
              },
          }),
});

export const httpLogger = pinoHttp({
    logger,
    autoLogging: {
        ignore: (req) =>
            req.url.startsWith('/audio') || req.url.startsWith('/images'),
    },
    customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return 'info';
        // Keep routine 2xx/3xx GET requests silent to prevent log bloat
        return 'silent';
    },
    customSuccessMessage: (req, res) =>
        `${req.method} ${req.url} -> ${res.statusCode}`,
    customErrorMessage: (req, res, err) =>
        `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`,
    serializers: {
        req: (req) => ({
            method: req.method,
            url: req.url,
            userId: req.raw?.user?.id,
        }),
        res: (res) => ({
            statusCode: res.statusCode,
        }),
    },
});