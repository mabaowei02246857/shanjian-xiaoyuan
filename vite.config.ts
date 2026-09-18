import { defineConfig } from 'vitest/config';

export default defineConfig({
  // 相对基路径：产物可部署在任意路径下（Vercel 根路径、子路径均适用）
  base: './',
  server: {
    // 监听全部网卡，便于可用性测试时被试通过局域网地址访问（见《技术栈》§5 部署策略）
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
    // 产物体积预算来自立项文档：不超过 15 MB。此处单位为 KB。
    chunkSizeWarningLimit: 15000,
  },
  test: {
    // 系统层与数据层均为纯 TS，在 Node 环境下即可验证，无需浏览器
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
