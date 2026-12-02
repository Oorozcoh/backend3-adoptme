# Imagen base ligera de Node.js
FROM node:24-alpine

# Valores por defecto del entorno (se pueden sobrescribir con -e o en docker-compose)
ENV NODE_ENV=production \
    PORT=8080 \
    MODE=prod

WORKDIR /app

# Primero solo los package*.json: aprovecha la caché de capas si no cambian las dependencias
COPY package*.json ./

# Instalación reproducible (respeta package-lock.json) y solo dependencias de producción
RUN npm ci --omit=dev && npm cache clean --force

# Código de la aplicación (.dockerignore deja afuera tests, .env, logs, etc.)
# Con permisos para el usuario "node": la app escribe logs (src/errors) y guarda imágenes (src/public/img)
COPY --chown=node:node src ./src

# No ejecutar como root
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health > /dev/null || exit 1

# MONGO_URI se debe pasar al ejecutar el contenedor (-e MONGO_URI=...)
CMD ["node", "src/app.js", "--env", "prod"]
