#!/usr/bin/with-contenv bashio
bashio::log.info "Starting Duty Hub..."
exec python3 /app/main.py
