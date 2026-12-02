FROM ghcr.io/hostinger/hvps-hermes-agent:latest AS builder
USER root
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM ghcr.io/hostinger/hvps-hermes-agent:latest
USER root
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/build ./build
COPY --from=builder /app/bin ./bin
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /opt/data /opt/ruang && chown -R hermes:hermes /opt/data /opt/ruang
COPY deploy /app/deploy
RUN chmod +x /app/deploy/preview.py
COPY deploy/start.sh /app/start.sh
USER hermes
ENV RUANG_HOST=0.0.0.0 RUANG_PORT=3001 RUANG_CONFIG_DIR=/opt/ruang RUANG_WORKSPACE_DIR=/opt/data/workspace/projects RUANG_PROJECTS_DIR=/opt/ruang/projects HERMES_HOME=/opt/data HOME=/opt/data
EXPOSE 3001
ENTRYPOINT ["bash", "/app/start.sh"]
