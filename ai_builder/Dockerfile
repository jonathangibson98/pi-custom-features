ARG BUILD_FROM=ghcr.io/home-assistant/base:latest
FROM ${BUILD_FROM}

RUN apk add --no-cache python3 py3-aiohttp py3-yaml py3-paho-mqtt

WORKDIR /app
COPY main.py files_hub.py dashboards.py card_sync.py card_design.py knowledge.py editables.py verify.py speech_time.py hub.py /app/
COPY hm /app/hm
COPY www /app/www
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]
