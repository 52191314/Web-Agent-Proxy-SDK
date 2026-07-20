FROM node:20-alpine

WORKDIR /app

# Copy root + workspace manifests
COPY package.json package-lock.json tsconfig.json ./
COPY packages/bridge-server/package.json packages/bridge-server/
COPY packages/dashboard/package.json packages/dashboard/
COPY packages/sdk-js/package.json packages/sdk-js/
COPY packages/simulator/package.json packages/simulator/
COPY packages/mcp-server/package.json packages/mcp-server/

# Install all deps + build
RUN npm ci
COPY . .
RUN npm run build

EXPOSE 8080
CMD ["node", "packages/bridge-server/dist/index.js"]
