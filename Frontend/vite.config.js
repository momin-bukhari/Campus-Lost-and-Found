import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'

// Preserve the browser Host for the API's same-origin cookie checks.
const proxy = { '/api': { target: 'http://127.0.0.1:3000' } }

// https://vite.dev/config/
export default defineConfig({
  server: { proxy },
  preview: { proxy },
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
})
