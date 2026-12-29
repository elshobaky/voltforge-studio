FROM node:22-slim

# Install arduino-cli and the official arduino:avr core (ATmega328P / Uno / Nano / Mega)
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && \
    curl -fsSL https://raw.githubusercontent.com/arduino/arduino-cli/master/install.sh | BINDIR=/usr/local/bin sh && \
    arduino-cli core update-index && \
    arduino-cli core install arduino:avr && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
EXPOSE 4100
CMD ["node", "--experimental-strip-types", "services/compiler-api/src/server.ts"]
