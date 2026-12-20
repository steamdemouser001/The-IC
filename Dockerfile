# syntax=docker/dockerfile:1
# THE IC · 10×10 元器件仓位库
# 多阶段构建：build 阶段编译前端，runtime 阶段仅保留生产依赖、后端代码与前端产物。

# ---------- 构建阶段 ----------
FROM node:22-bookworm-slim AS build

WORKDIR /app

# 先拷贝依赖清单，充分利用 Docker 层缓存（源码改动不会重新 npm ci）
COPY package*.json ./
RUN npm ci --no-audit --no-fund

# 仅拷贝前端构建所需源码，不拷贝 docs、工作记录、合并表.xlsx、server/data 等
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
COPY wiki ./wiki

RUN npm run build

# ---------- 运行阶段 ----------
FROM node:22-bookworm-slim AS runtime

# 让 Node 作为 PID 1 时能直接收到 docker stop 的 SIGTERM
STOPSIGNAL SIGTERM

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3001 \
    HOST=0.0.0.0 \
    IC_DATA_DIR=/data

# 只安装生产依赖，并清理 npm 缓存，避免把缓存带入运行镜像
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force

# 前端构建产物与后端代码
COPY --from=build /app/dist ./dist
COPY server ./server

# /data 存放 SQLite 数据库（inventory.db）与 backups/，需对 node 用户可写
RUN mkdir -p /data \
    && chown -R node:node /app /data

USER node

EXPOSE 3001

VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

CMD ["node", "server/index.mjs"]
