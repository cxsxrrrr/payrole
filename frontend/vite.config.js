import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // CSS propio (sin PostCSS ni Tailwind); evita cargar configs de directorios superiores
  css: { postcss: { plugins: [] } },
  build: {
    // Separa vendors estables en chunks propios para maximizar el cache entre despliegues
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom)[\\/]/ },
            { name: 'vendor-clerk', test: /node_modules[\\/]@clerk[\\/]/ },
            { name: 'vendor-http', test: /node_modules[\\/](axios|follow-redirects|form-data)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
