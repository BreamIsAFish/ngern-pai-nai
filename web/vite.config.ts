import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const aiResponseLogPath = resolve(dirname(fileURLToPath(import.meta.url)), '../logs/ai-responses.jsonl')
let aiResponseLogWrites = Promise.resolve()

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    {
      name: 'development-ai-response-log',
      configureServer(server) {
        server.middlewares.use('/__dev/ai-response-log', (request, response, next) => {
          if (request.method !== 'POST') {
            next()
            return
          }
          let body = ''
          request.setEncoding('utf8')
          request.on('data', (chunk) => {
            body += chunk
            if (body.length > 1_000_000) request.destroy()
          })
          request.on('end', () => {
            aiResponseLogWrites = aiResponseLogWrites.catch(() => undefined).then(async () => {
              const entry = JSON.parse(body) as Record<string, unknown>
              const previous = await readFile(aiResponseLogPath, 'utf8').catch(() => '')
              const lines = previous.split('\n').filter(Boolean)
              lines.push(JSON.stringify(entry))
              await mkdir(dirname(aiResponseLogPath), { recursive: true })
              await writeFile(aiResponseLogPath, `${lines.slice(-10).join('\n')}\n`)
            })
            aiResponseLogWrites.then(
              () => {
                response.statusCode = 204
                response.end()
              },
              () => {
                response.statusCode = 400
                response.end()
              },
            )
          })
        })
      },
    },
  ],
  // The iPhone test build loads the preview by the Mac's Bonjour name (<name>.local), which survives IP changes.
  preview: { allowedHosts: ['.local'] },
  build: {
    rollupOptions: {
      output: {
        entryFileNames: (chunk) => {
          const moduleIds = chunk.moduleIds.join('\n')
          const version = moduleIds.includes('/src/v1/') && !moduleIds.includes('/src/v2/') ? 'v1-' : moduleIds.includes('/src/v2/') && !moduleIds.includes('/src/v1/') ? 'v2-' : ''
          return `assets/${version}[name]-[hash].js`
        },
        chunkFileNames: (chunk) => {
          const moduleIds = chunk.moduleIds.join('\n')
          const version = moduleIds.includes('/src/v1/') && !moduleIds.includes('/src/v2/') ? 'v1-' : moduleIds.includes('/src/v2/') && !moduleIds.includes('/src/v1/') ? 'v2-' : ''
          return `assets/${version}[name]-[hash].js`
        },
      },
    },
  },
  test: {
    include: ['src/v1/**/*.test.ts', 'src/v2/**/*.test.ts'],
  },
})
