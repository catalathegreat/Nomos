# Zorby Map sunucu imaji (docs/YAYIN.md). Tek surec, tek ornek: veri /data birimine (volume) yazilir.
# Derleme: docker build -t zorby-map .   (deploy/compose.yaml bunu kendisi yapar)
# Bu dosya Docker kurulu olmayan bir makinede yazildi; ilk kurulumda "docker compose up -d --build" ciktisini kontrol edin.
FROM node:24-bookworm-slim

WORKDIR /app

# Yayin ayarlari: kurulum anahtari ve alan adi compose/fly tarafinda verilir (ZORBY_SETUP_KEY, ZORBY_PUBLIC_URL)
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    ZORBY_DATA_DIR=/data \
    ZORBY_NO_LAN=1 \
    ZORBY_CSP=1 \
    NODE_OPTIONS=--max-old-space-size=768

# Once yalniz paket listesi: kod degisince bagimliliklar yeniden kurulmaz
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY public ./public

RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000

# Saglik ucu kilit kaybinda, ust uste kayit hatasinda ve bir komitenin yazimi art arda uc kez dustugunde 503 doner
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"

# Dogrudan node: SIGTERM Node'a ulassin (npm start sinyali iletmeyebilir); kapanis veriyi yazar ve kilidi kaldirir.
# Ana is parcacigi bellek tavani NODE_OPTIONS ile (2 GB'lik makinede 768 MB; Fly 1 GB'de 512);
# savas iscisinin tavani ayri: ZORBY_WAR_HEAP_MB (varsayilan 1024, compose 512).
CMD ["node", "server/index.js"]
