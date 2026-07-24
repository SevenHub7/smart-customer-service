FROM node:18-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# Data directory for JSON storage (mount volume here)
RUN mkdir -p /data

EXPOSE 3200

ENV NODE_ENV=production
ENV PORT=3200
ENV DATA_DIR=/data

CMD ["node", "server.js"]
