FROM python:3.15-alpine
RUN pip install --no-cache-dir aiohttp tzdata
WORKDIR /app
COPY server.py index.html /app/
CMD ["python3", "-u", "/app/server.py"]
