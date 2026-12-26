# Use Node.js 26 as the base image
FROM node:26-alpine

# Set working directory
WORKDIR /app

# Copy package files first for better caching
COPY package*.json ./

# Install dependencies
RUN npm i

# Copy source code
COPY . .

# Install tsx globally for running TypeScript
RUN npm install -g tsx

# Match the UID (1001) of the non-root `typeberry` user in the target images
# so picofuzz can connect to the Unix socket created inside the shared volume.
RUN addgroup -g 1001 picofuzz && adduser -D -u 1001 -G picofuzz picofuzz \
    && chown -R picofuzz:picofuzz /app

USER picofuzz

# Set the entry point
ENTRYPOINT ["tsx", "./index.ts"]

# Default command (can be overridden)
CMD ["--help"]
