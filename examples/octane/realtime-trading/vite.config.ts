import { octane } from 'octane/compiler/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    port: 7777,
    allowedHosts: true,
  },
  plugins: [octane()],
})
