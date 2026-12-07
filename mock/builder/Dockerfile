# Same toolchain as openshift/console@8d4545bba8 Dockerfile.builder (Go 1.21, Node 18.18.1, Yarn 1.22.x)
FROM docker.io/library/golang:1.21.13-bookworm
ENV NODE_VERSION=v18.18.1 YARN_VERSION=v1.22.19
RUN apt-get update && apt-get install -y --no-install-recommends git python3 make g++ && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-x64.tar.gz | tar -xz -C /usr/local --strip-components=1 \
 && npm install -g yarn@${YARN_VERSION#v} && node -v && yarn -v
RUN git config --global --add safe.directory '*'
