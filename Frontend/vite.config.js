import { cwd } from 'node:process'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { FOUNDRY_API_TARGET } = loadEnv(mode, cwd(), 'FOUNDRY_')
  // Preserve the browser Host for the API's same-origin cookie checks.
  const proxy = { '/api': { target: FOUNDRY_API_TARGET || 'http://127.0.0.1:3000' } }

  return {
    server: { proxy },
    preview: { proxy },
    plugins: [
      react(),
      babel({ presets: [reactCompilerPreset()] })
    ],
  }
})
