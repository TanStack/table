import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'

export default defineConfig({
  server: { port: 5173 },
  plugins: [tanstackStart(), viteReact()],
  // The QuickJS-WASM Code Mode isolate (/agent route) must not be pre-bundled.
  optimizeDeps: {
    exclude: ['quickjs-emscripten', '@tanstack/ai-isolate-quickjs'],
  },
})
