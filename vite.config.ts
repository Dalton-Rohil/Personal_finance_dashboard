import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>({base:mode==='pages'?'/Personal_finance_dashboard/':'/',plugins:[react()],server:{port:5173,proxy:{'/api':'http://localhost:3001'}},build:{chunkSizeWarningLimit:700}}));
