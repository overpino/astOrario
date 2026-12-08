# 1. Immagine Node.js leggera
FROM node:22-slim

# 2. Configura la cartella di lavoro
WORKDIR /usr/src/app

# 3. Copia i file dei pacchetti
COPY package*.json ./

# 4. Installa tutte le dipendenze
RUN npm ci

# 5. Copia tutto il codice del progetto
COPY . .

# 6. Compila il CSS di Tailwind v4
RUN npm run build

# 7. Pulisce le dipendenze di sviluppo per alleggerire il container
RUN npm prune --production

# 8. Esponi la porta
EXPOSE 3000

# 9. Avvia il server
CMD ["node", "server.js"]