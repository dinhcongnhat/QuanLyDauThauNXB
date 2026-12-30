FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
RUN apk upgrade --no-cache \
    && apk add --no-cache perl perl-http-daemon perl-archive-zip poppler-utils \
    && adduser -D -u 1000 opendlp
WORKDIR /app
COPY engine.pl patterns.conf LICENSE README.md ./
USER opendlp
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8090/health"]
CMD ["perl", "/app/engine.pl"]
