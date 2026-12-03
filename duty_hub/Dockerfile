ARG BUILD_FROM=ghcr.io/home-assistant/base:latest
FROM ${BUILD_FROM}

RUN apk add --no-cache python3 py3-flask py3-requests py3-paho-mqtt py3-aiohttp tzdata

WORKDIR /app
COPY main.py engine.py index.html duty-hub-card.js run.sh addon_backup.py /app/
RUN chmod a+x /app/run.sh

CMD ["/app/run.sh"]
