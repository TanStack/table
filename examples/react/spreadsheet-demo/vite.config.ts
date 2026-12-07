import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

export default defineConfig({
  server: { port: 5173 },
  plugins: [
    tanstackStart(),
    viteReact(),
    // React Compiler - comment out the next line to disable
    babel({
      presets: [reactCompilerPreset()],
      include: [/\/src\/.*\.[jt]sx?$/],
    }),
  ],
  // The QuickJS-WASM Code Mode isolate (/agent route) must not be pre-bundled.
  optimizeDeps: {
    exclude: ['quickjs-emscripten', '@tanstack/ai-isolate-quickjs'],
  },
})
