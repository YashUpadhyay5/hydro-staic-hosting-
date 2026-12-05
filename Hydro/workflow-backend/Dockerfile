FROM node:22-alpine

WORKDIR /app

# Build dependencies required if native modules like argon2 build from source
RUN apk add --no-cache python3 make g++

COPY package*.json ./
RUN npm ci

COPY . .

EXPOSE 4000

CMD ["npm", "run", "start"]
