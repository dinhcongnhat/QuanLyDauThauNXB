FROM node:24-alpine
RUN apk add --no-cache openssl libreoffice-writer font-noto font-noto-cjk
RUN apk upgrade --no-cache
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx prisma generate
RUN npm run build
EXPOSE 4000
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh
ENV NODE_ENV=production
USER node
ENTRYPOINT ["/docker-entrypoint.sh"]
