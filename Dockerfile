FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY test ./test
USER node
CMD ["npm", "start"]
