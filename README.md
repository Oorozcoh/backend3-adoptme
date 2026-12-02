# Adopt Me — Entrega final: Dockerización, Swagger y tests

API de adopción de mascotas (Node.js + Express + MongoDB/Mongoose), con documentación Swagger del módulo **Users**, tests funcionales del router de **adopciones** y una imagen de Docker.

## Imagen en Docker Hub

**https://hub.docker.com/r/TU_USUARIO_DOCKERHUB/adoptme**

```bash
docker pull TU_USUARIO_DOCKERHUB/adoptme:1.0.0
```

## Contenido

| Funcionalidad | Dónde |
|---|---|
| Documentación Swagger del módulo Users | `src/docs/users.yaml`, `src/config/swagger.js` — en `http://localhost:8080/api/docs` |
| Tests funcionales de `adoption.router.js` | `test/adoption.test.js` |
| Dockerfile / docker-compose | `Dockerfile`, `docker-compose.yml`, `.dockerignore` |
| Mocking de usuarios y mascotas | `src/routes/mocks.router.js`, `src/mocks/mocking.module.js` |

## Variables de entorno

| Variable | Descripción | Ejemplo |
|---|---|---|
| `PORT` | Puerto de la app | `8080` |
| `MODE` | `dev` o `prod` (define el logger; obligatorio) | `prod` |
| `MONGO_URI` | URI de MongoDB, incluyendo el nombre de la base | `mongodb://localhost:27017/adoptme` |

Los archivos `dev.env`, `prod.env` y `test.env` están en el `.gitignore` y no se suben al repositorio.

## Ejecución con Docker

### Opción A — Docker Compose (app + MongoDB)

```bash
docker compose up --build
```

Levanta la app en `http://localhost:8080` y un MongoDB propio (accesible desde el host en el puerto `27018`, datos persistidos en el volumen `mongo-data`). Para detenerlo: `docker compose down`.

### Opción B — Imagen desde Docker Hub

La app necesita un MongoDB; se crea una red para que ambos contenedores se vean:

```bash
docker network create adoptme-net
docker run -d --name mongo --network adoptme-net mongo:latest
docker run -d --name adoptme --network adoptme-net -p 8080:8080 \
  -e MONGO_URI=mongodb://mongo:27017/adoptme \
  TU_USUARIO_DOCKERHUB/adoptme:1.0.0
```

Limpiar: `docker rm -f adoptme mongo && docker network rm adoptme-net`.

### Construir la imagen y subirla a Docker Hub

```bash
docker build -t TU_USUARIO_DOCKERHUB/adoptme:1.0.0 -t TU_USUARIO_DOCKERHUB/adoptme:latest .
docker login
docker push TU_USUARIO_DOCKERHUB/adoptme:1.0.0
docker push TU_USUARIO_DOCKERHUB/adoptme:latest
```

### Qué hace el Dockerfile

- Parte de `node:24-alpine` y define `PORT=8080` y `MODE=prod` por defecto.
- Copia primero `package*.json` e instala con `npm ci --omit=dev` (instalación reproducible, solo dependencias de producción).
- Copia solo `src/` (el `.dockerignore` deja afuera tests, `.env`, logs y documentación).
- Corre como usuario `node` (sin privilegios de root), expone el puerto `8080` y define un `HEALTHCHECK` sobre `/health`.
- Arranca con `node src/app.js --env prod`.

### Verificar el contenedor

```bash
curl http://localhost:8080/health          # {"health":"server up"}
docker ps                                  # el estado debe pasar a "healthy"
```

Swagger: `http://localhost:8080/api/docs`.

## Ejecución local (sin Docker)

Requisitos: Node.js 20 o superior y MongoDB en ejecución.

```bash
npm install
```

Creá `dev.env` en la raíz:

```env
PORT=8080
MODE=dev
MONGO_URI=mongodb://localhost:27017/adoptme
```

```bash
npm run dev
```

## Documentación Swagger (módulo Users)

Disponible en **`/api/docs`**. Documenta:

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/users` | Lista de usuarios |
| GET | `/api/users/{uid}` | Usuario por id (404 si no existe) |
| PUT | `/api/users/{uid}` | Actualiza campos del usuario (404 si no existe) |
| DELETE | `/api/users/{uid}` | Eliminación de usuario |

La definición está en `src/docs/users.yaml` (esquemas `User`, `UserUpdate` y `UserNotFound`) y se carga con `swagger-jsdoc` y `swagger-ui-express`.

## Tests funcionales (adoption.router.js)

```bash
npm test
```

El test levanta la app como proceso hijo contra una base de pruebas (`adoptme-test`, que se borra al terminar), por lo que solo necesita MongoDB disponible. Variables opcionales: `TEST_MONGO_URI`, `TEST_PORT` y `TEST_BASE_URL` (para testear un servidor ya corriendo, por ejemplo el contenedor: `TEST_BASE_URL=http://localhost:8080 npm test`).

Cubre los 3 endpoints del router (12 tests):

| Endpoint | Casos |
|---|---|
| `GET /api/adoptions` | 200 con arreglo en `payload`; incluye la adopción creada con `_id`, `owner` y `pet` |
| `GET /api/adoptions/:aid` | 200 con la adopción pedida; 404 `Adoption not found` |
| `POST /api/adoptions/:uid/:pid` | 200 `Pet adopted`; la mascota queda `adopted` con su `owner`; el usuario la suma a `pets`; se registra la adopción; 400 si ya estaba adoptada (sin duplicar adopción); 404 usuario inexistente; 404 mascota inexistente; prioridad del error de usuario |

## Mocking de usuarios y mascotas

| Endpoint | Descripción |
|---|---|
| `GET /api/mocks/mockingpets?quantity=` | Mascotas mock (50 por defecto, sin guardar) |
| `GET /api/mocks/mockingusers?quantity=` | Usuarios mock con contraseña `coder123` hasheada, `role` `user`/`admin` y `pets: []` (50 por defecto, sin guardar) |
| `POST /api/mocks/generateData` | Body `{ "users": 10, "pets": 15 }`: genera e inserta en MongoDB. Responde `201` con los conteos |

`quantity`, `users` y `pets` deben ser enteros entre 0 y 10000; si no, responde `400`.

## Limitaciones conocidas

- Pasar a un endpoint un id que no sea un ObjectId válido (por ejemplo `/api/adoptions/abc`) hace fallar la petición sin pasar por el manejador de errores: los controllers existentes no capturan esa excepción.
- `DELETE /api/users/{uid}` conserva el comportamiento original del proyecto: responde `User deleted` pero no elimina el documento.
- La inserción de `generateData` no es transaccional.
