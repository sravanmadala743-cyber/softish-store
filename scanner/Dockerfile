FROM debian:bookworm-slim

RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    clamav clamav-daemon clamav-freshclam ca-certificates python3 \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /run/clamav /app \
  && chown clamav:clamav /run/clamav /var/lib/clamav \
  && sed -i '/^Example$/d' /etc/clamav/freshclam.conf \
  && printf '\nNotifyClamd /etc/clamav/clamd.conf\n' >> /etc/clamav/freshclam.conf

COPY clamd.conf /etc/clamav/clamd.conf
COPY service.py /app/service.py
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod 755 /app/entrypoint.sh

ENV PORT=8080
EXPOSE 8080
CMD ["/app/entrypoint.sh"]
