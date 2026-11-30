FROM node:20-alpine

WORKDIR /app

# No dependencies to install: the server uses only Node's standard library
# and the front end is plain HTML, CSS and JavaScript. Nothing to fetch,
# so the image builds on a clean machine without network access.
COPY package.json ./
COPY server.js ./
COPY src ./src
COPY test ./test

ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=3s --start-period=3s --retries=3 \
  CMD wget -q -O- http://127.0.0.1:3000/health || exit 1

CMD ["node", "server.js"]
