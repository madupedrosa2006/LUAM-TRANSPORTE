FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production BANCO=/dados/luam.db PASTA_BACKUP=/dados/backup PROXIES=1
VOLUME /dados
EXPOSE 3000
CMD ["node", "servidor.js"]
