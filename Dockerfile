
FROM node:22-bookworm-slim

ENV NODE_ENV=production PORT=3000

WORKDIR /app

COPY --chown=node:node package*.json ./

RUN chown node:node /app

USER node

RUN npm ci --omit=dev

COPY --chown=node:node . .

EXPOSE 3000

CMD ["npm", "start"]

