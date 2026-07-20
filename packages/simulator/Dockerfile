FROM mcr.microsoft.com/playwright:v1.52.0-noble

WORKDIR /app

# Copy root + workspace manifests
COPY package.json package-lock.json tsconfig.json ./
COPY packages/simulator/package.json packages/simulator/
COPY packages/sdk-js/package.json packages/sdk-js/
COPY packages/bridge-server/package.json packages/bridge-server/
COPY packages/mcp-server/package.json packages/mcp-server/

# Install all deps
RUN npm ci

# Copy source
COPY . .

# Build
RUN npm run build

ENV NODE_ENV=production
ENV HEADLESS=true
ENV SIMULATOR_ID=wap-simulator

CMD ["node", "packages/simulator/dist/index.js"]
