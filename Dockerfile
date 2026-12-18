FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
RUN npm install --omit=dev --ignore-scripts --no-package-lock --no-fund --no-audit \
    && mkdir -p /app/data && chown node:node /app/data

COPY server.js game.js ./
COPY public/ ./public/
USER node
EXPOSE 3210
CMD ["node", "server.js"]
