FROM python:3.15-alpine
RUN pip install --no-cache-dir aiohttp tzdata paho-mqtt
WORKDIR /app
COPY server.py index.html /app/
COPY integration /app/integration
CMD ["python3", "-u", "/app/server.py"]
