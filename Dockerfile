FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY test ./test
RUN mkdir -p /home/node/.data && chown node:node /home/node/.data
USER node
CMD ["npm", "start"]
