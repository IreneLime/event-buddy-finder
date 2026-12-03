import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import express from 'express'

const port = Number(process.env.PORT ?? 10000)
const databaseUrl = process.env.DATABASE_URL
const webOrigin = process.env.RENDER_EXTERNAL_URL ?? process.env.WEB_ORIGIN
if (!databaseUrl || !webOrigin || !process.env.FIREBASE_PROJECT_ID) {
  throw new Error('DATABASE_URL, a public web origin, and FIREBASE_PROJECT_ID are required.')
}

const authOrigin = `http://127.0.0.1:${port}`
Object.assign(process.env, {
  NODE_ENV: 'production',
  WEB_ORIGIN: webOrigin,
  AUTH_API_URL: authOrigin,
})

const { createApp: createAuthApp } = await import('../../services/auth-api/dist/app.js')
const { createApp: createEventsApp } = await import('../../services/events-api/dist/app.js')
const { createApp: createUsersApp } = await import('../../services/user-api/dist/app.js')
const { createApp: createImagesApp } = await import('../../services/image-api/dist/app.js')
const { createChatServer } = await import('../../services/chat-api/dist/app.js')
const { authApiIdentity } = await import('../../services/chat-api/dist/auth.js')
const { PostgresNotifications } = await import('../../services/chat-api/dist/notifications.js')
const { PostgresEventMembership } = await import('../../services/chat-api/dist/event-membership.js')
const { PostgresChats } = await import('../../services/chat-api/dist/postgres-chats.js')

const app = express()
app.disable('x-powered-by')
const httpServer = createServer(app)
const chat = createChatServer({
  httpServer,
  webOrigin,
  verifyIdentity: authApiIdentity(authOrigin),
  notifications: new PostgresNotifications(databaseUrl, false),
  eventMembership: new PostgresEventMembership(databaseUrl, false),
  chats: new PostgresChats(databaseUrl, false),
})

app.get('/health', (_request, response) => response.json({ status: 'ok' }))
app.get(['/api/auth/session', '/api/auth/verified'], createAuthApp())
app.use('/api/events', createEventsApp())
app.use('/api/users', createUsersApp())
app.use('/api/images', createImagesApp())
app.use('/api/chat', chat.app)
app.use('/api', (_request, response) => response.status(404).json({ message: 'API route not found.' }))

const webDirectory = fileURLToPath(new URL('../../apps/web/dist/', import.meta.url))
app.use(express.static(webDirectory))
app.get(/.*/, (_request, response) => response.sendFile('index.html', { root: webDirectory }))

httpServer.listen(port, '0.0.0.0', () => console.info(`Event Buddy Finder listening on port ${port}`))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void chat.close() })
}
