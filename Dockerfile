FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /app/data && chown node:node /app/data
COPY *.mjs ./
COPY web ./web
COPY fonts ./fonts
ENV HOST=0.0.0.0 PORT=3100 DATA_DIR=/app/data
VOLUME ["/app/data"]
USER node
EXPOSE 3100
CMD ["node", "server.mjs"]
