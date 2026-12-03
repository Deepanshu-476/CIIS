import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath, URL } from 'node:url'


export default defineConfig({
  base: '/',

  resolve: {
    alias: [
      {
        find: /^@mui\/utils\/(.+)$/,
        replacement: fileURLToPath(new URL('./node_modules/@mui/utils/esm/$1/index.js', import.meta.url)),
      },
    ],
  },

  plugins: [
    react(),
    tailwindcss(),
  ],

  
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 800,
    commonjsOptions: {
      include: [/node_modules/]
    },
    rollupOptions: {
      output: {
        // Only the libraries every page needs get shared vendor chunks. Heavy page-specific
        // libraries (charts, jspdf, xlsx, html2canvas) are left to Rollup so they load with the
        // pages that import them instead of on the login page.
        manualChunks(id) {
          // Vite's dynamic-import helper (__vitePreload) and Rollup's CommonJS helpers are used by
          // every lazy route. Left alone, Rollup put them inside vendor-export, so the 1 MB
          // jspdf/xlsx/html2canvas chunk was preloaded on every page. Keep them in a tiny chunk.
          if (id.includes('vite/preload-helper') || id.includes('commonjsHelpers')) {
            return 'vendor-runtime';
          }
          if (!id.includes('node_modules')) return undefined;
          // One chunk for all lucide icons instead of ~75 separate 1–3 KB requests per page.
          if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) {
            return 'vendor-icons';
          }
          // Large standalone export tools that don't depend on React
          if (id.includes('jspdf') || id.includes('xlsx') || id.includes('html2canvas')) {
            return 'vendor-export';
          }
          // Three.js 3D Voice Orb lazy chunk (loaded only when My AI opens)
          if (id.includes('three') || id.includes('@react-three')) {
            return 'vendor-three';
          }
          if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) {
            return 'vendor-react';
          }
          if (/[\\/]node_modules[\\/](@mui|@emotion|@date-io|@popperjs)[\\/]/.test(id)) {
            return 'vendor-mui';
          }
          return undefined;
        },
      },
    },
  },

  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    hmr: {
      protocol: 'ws',
      host: '127.0.0.1',
      port: 5173, 
      clientPort: 5173,
      timeout: 5000
    },
    watch: {
      usePolling: true,
      interval: 1000
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      
       
      },
      '/socket.io': { 
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        secure: false,
        ws: true, 
      }
    },
    cors: true,
    force: true
  },

  preview: {
    port: 5173,
    strictPort: true
  },

  optimizeDeps: {
    entries: ['index.html'],
    force: true,
    include: ['react', 'react-dom', 'socket.io-client'] 
  },

  define: {
    'process.env': {} 
  }
})
