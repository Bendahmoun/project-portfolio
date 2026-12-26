import {defineConfig} from 'vite';
export default defineConfig({build:{outDir:'dist-stock',rollupOptions:{input:'stock.html'}},base:'/admin/'});
