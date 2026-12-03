# Node serves both the static files and the JSON API.
FROM node:26-alpine

WORKDIR /app

# Dependencies first: this layer is reused until package*.json changes.
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

EXPOSE 3000
CMD ["node", "server.js"]
