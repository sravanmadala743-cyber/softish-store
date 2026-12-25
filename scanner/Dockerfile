FROM python:3.12-slim-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends clamav clamav-daemon clamav-freshclam ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /run/clamav /var/lib/clamav \
  && chown -R clamav:clamav /run/clamav /var/lib/clamav

WORKDIR /app
COPY clamd.conf /etc/clamav/clamd.conf
COPY entrypoint.sh service.py ./
RUN printf '\nNotifyClamd /etc/clamav/clamd.conf\n' >> /etc/clamav/freshclam.conf \
  && chmod 0555 /app/entrypoint.sh /app/service.py

ENV PORT=8080 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
EXPOSE 8080
ENTRYPOINT ["/app/entrypoint.sh"]
