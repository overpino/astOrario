# 1. Debian Slim (stabile per Puppeteer)
FROM node:20-slim

# 2. Installa le dipendenze di sistema necessarie per Chromium
RUN apt-get update && apt-get install -y \
    wget \
    gnupg \
    ca-certificates \
    procps \
    libxss1 \
    --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

# 3. Configura la cartella di lavoro
WORKDIR /usr/src/app

# 4. Copia i file dei pacchetti
COPY package*.json ./

# 5. Installa TUTTE le dipendenze (incluse quelle di sviluppo come tailwindcss)
RUN npm ci

# 6. Copia tutto il codice del progetto
COPY . .

# 7. COMPILAZIONE DI TAILWIND (Esegue lo script nel package.json)
RUN npm run build

# 8. Pulisce le dipendenze di sviluppo per alleggerire il container finale su Render
RUN npm prune --production

# 9. Variabili d'ambiente per dire a Puppeteer di usare il Chrome del sistema
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome-stable

# 10. Esponi la porta
EXPOSE 3000

# 11. Avvia il server
CMD ["node", "server.js"]