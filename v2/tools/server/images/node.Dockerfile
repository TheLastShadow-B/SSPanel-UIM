# The container every check of the new panel runs in.
FROM node:26-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git mariadb-client redis-tools && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.31.0 && git config --system --add safe.directory '*'
ENV npm_config_store_dir=/pnpm/store
