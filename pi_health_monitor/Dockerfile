ARG BUILD_FROM=ghcr.io/home-assistant/base:latest
FROM ${BUILD_FROM}
RUN apk add --no-cache python3 py3-aiohttp
COPY app.py checks.py launcher_card.py recorder_cfg.py manager.py zones.py recorder_ui.html manager_ui.html addon-launcher-card.js run.sh /
RUN chmod +x /run.sh
CMD ["/run.sh"]
