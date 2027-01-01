ARG BUILD_FROM=ghcr.io/home-assistant/base:latest
FROM ${BUILD_FROM}

ARG BUILD_ARCH=amd64
ARG HA_CLI_VERSION="6.0.0"
# python for the app; samba, ssh, ttyd, nginx and shell tools for the Files part (old Mobile Files & Samba add-on)
RUN apk add --no-cache python3 py3-aiohttp py3-yaml py3-paho-mqtt py3-flask py3-gunicorn \
    samba samba-common-tools bash procps shadow openssh openssh-sftp-server ttyd nginx zsh tmux git nano mc curl wget jq \
    rsync nmap bind-tools iputils sudo pwgen htop tzdata \
    && curl -fsSL -o /usr/bin/ha "https://github.com/home-assistant/cli/releases/download/${HA_CLI_VERSION}/ha_${BUILD_ARCH}" \
    && chmod a+x /usr/bin/ha \
    && sed -i -r 's#^(root:.*)/bin/(ash|sh|bash)$#\1/bin/zsh#' /etc/passwd

# the old Local Hub part (lh/): Tuya devices, Cloud Intelligence plugs, Bluetooth lights, Party Lights, Sleep Tracker, Calendar Plus, Daily Facts
RUN apk add --no-cache py3-pip py3-cryptography py3-requests py3-pillow mitmproxy \
 && pip install --no-cache-dir --break-system-packages tinytuya tuya-device-sharing-sdk segno bleak \
 && mitmdump --version && python3 -c 'import bleak, tinytuya, segno, paho.mqtt.client, PIL, requests'

WORKDIR /app
COPY main.py alerts.py alert_sources.py people.py lh_part.py files_hub.py dashboards.py card_sync.py card_design.py knowledge.py editables.py verify.py speech_time.py hub.py /app/
COPY hm /app/hm
COPY mf /app/mf
COPY lh /app/lh
COPY www /app/www
COPY run.sh /run.sh
RUN chmod a+x /run.sh

CMD [ "/run.sh" ]
