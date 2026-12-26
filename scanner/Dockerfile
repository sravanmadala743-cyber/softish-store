FROM clamav/clamav-debian:1.4

USER root
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && sed -i '/^NotifyClamd[[:space:]]/d' /etc/clamav/freshclam.conf

WORKDIR /app
COPY clamd.conf /etc/clamav/clamd.conf
COPY entrypoint.sh service.py ./
RUN chmod 0555 /app/entrypoint.sh /app/service.py

ENV PORT=8080 PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
EXPOSE 8080
ENTRYPOINT ["/app/entrypoint.sh"]
