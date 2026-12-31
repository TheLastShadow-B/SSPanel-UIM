# The container every check of the new panel runs in.
FROM node:26-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git mariadb-client redis-tools && rm -rf /var/lib/apt/lists/*
RUN npm install --global pnpm@12.31.0 && git config --system --add safe.directory '*'
# Chromium for the checks that open the web apps. The version is the one of "playwright" in v2/pnpm-workspace.yaml:
# change both together, or the browser checks stop with "Executable doesn't exist".
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
RUN npx --yes playwright@1.66.1 install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/* /root/.npm
