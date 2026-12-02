# Container-Abbild.
#
# BEWUSST KEIN BUILD AUS QUELLE: unter QEMU liefe je Architektur ein kompletter Rust-Build für
# dasselbe Binary, das der Matrix-Job in .github/workflows/artefakte.yml nativ erzeugt. Nur dort
# wird gebaut; der Kontext muss so aussehen:
#
#   dist/linux-amd64/lifeline-hub
#   dist/linux-arm64/lifeline-hub
#   LICENSE
#
# Basis-Abbilder mit Tag UND Index-Digest (CI-08, LLH-2214): der Digest legt die Bytes fest, der
# Tag sagt, was gemeint ist, und ist das, was Dependabot (`docker` in .github/dependabot.yml)
# liest; es hebt beide zusammen. Von Hand: `docker buildx imagetools inspect <abbild>:<tag>`
# nennt den Digest des Multi-Arch-Index (nicht den einer Plattform). Wächter:
# scripts/ci-stufen.test.sh.

# Legt /data mit den Rechten des nonroot-Nutzers an (distroless kann weder `mkdir` noch
# `chown`). Docker übernimmt diese Rechte beim ersten Mount eines frischen Volumes; sonst gehörte
# es root und die Datenbank ließe sich nicht anlegen.
FROM busybox:1.38.0-uclibc@sha256:b2e35951f72501f6a99f1bf45bcfe6d4795be08c518c2f97d0ed2fe776958a3b AS vorbereitung
RUN mkdir -p /data

# cc-debian13: glibc + libgcc, keine Shell. Reicht, weil SQLite und OpenSSL statisch eingebacken
# sind.
#
# debian13, NICHT debian12: die Binary kommt von ubuntu-24.04 und verlangt GLIBC_2.38/2.39,
# cc-debian12 hat nur 2.36. Der Runner steht in artefakte.yml fest auf 24.04, weil ubuntu-latest
# inzwischen 26.04 ist (glibc 2.43, mehr als die 2.41 von debian13). Wer ihn hebt, prüft hier die
# glibc mit; der Starttest dort fängt einen Rückfall ab.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:29ee70762214fe8190cea04ef1c0a84a8365879e047ce8f911ae5a5ab2355fa2

ARG TARGETARCH
COPY --from=vorbereitung --chown=nonroot:nonroot /data /data
COPY --chmod=755 dist/linux-${TARGETARCH}/lifeline-hub /usr/local/bin/lifeline-hub
# Dieselbe Datei, die das Binary einbettet (LLH-1446); `docker run … lizenz` gibt sie aus.
COPY LICENSE /LICENSE

ENV LIFELINE_DB_PATH=/data/lifeline.db \
    LIFELINE_BIND=0.0.0.0:8080

# Trägt die SQLite-Datei UND das daraus abgeleitete karten/-Verzeichnis — beide müssen denselben
# Mount teilen.
VOLUME ["/data"]
EXPOSE 8080
USER nonroot

ENTRYPOINT ["/usr/local/bin/lifeline-hub"]
