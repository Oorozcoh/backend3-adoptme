import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'chai';
import mongoose from 'mongoose';
import supertest from 'supertest';

/**
 * Tests funcionales de adoption.router.js (/api/adoptions):
 *   GET  /api/adoptions
 *   GET  /api/adoptions/:aid
 *   POST /api/adoptions/:uid/:pid
 *
 * Por defecto el test levanta la app como proceso hijo (node src/app.js --env test)
 * contra una base de datos de prueba y la apaga al terminar, por lo que alcanza con `npm test`
 * (requiere MongoDB accesible). Variables opcionales:
 *   TEST_MONGO_URI  base de pruebas   (default: mongodb://127.0.0.1:27017/adoptme-test)
 *   TEST_PORT       puerto de la app  (default: 8081)
 *   TEST_BASE_URL   si se define, NO se levanta la app: se testea un servidor ya corriendo
 *                   (por ejemplo el contenedor Docker: http://localhost:8080)
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXTERNAL_URL = process.env.TEST_BASE_URL;
const PORT = process.env.TEST_PORT || '8081';
const MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/adoptme-test';

const requester = supertest(EXTERNAL_URL || `http://127.0.0.1:${PORT}`);
let serverProcess = null;

// --- Infraestructura del test -------------------------------------------------------------

const startServer = () =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['src/app.js', '--env', 'test'], {
      cwd: ROOT,
      // MODE=dev: el logger de la app depende de MODE (dev | prod)
      env: { ...process.env, PORT, MONGO_URI, MODE: 'dev' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const keep = (chunk) => {
      output = (output + chunk).slice(-4000);
    };
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`La app no arrancó a tiempo.\n${output}`));
    }, 30000);

    child.stdout.on('data', (chunk) => {
      keep(chunk);
      if (output.includes('conectado a DB')) {
        clearTimeout(timer);
        resolve(child);
      }
    });
    child.stderr.on('data', keep);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`La app terminó antes de tiempo (código ${code}). ¿Está MongoDB corriendo?\n${output}`));
    });
  });

const stopServer = () =>
  new Promise((resolve) => {
    if (!serverProcess) return resolve();
    const child = serverProcess;
    serverProcess = null;
    child.removeAllListeners('exit');
    child.once('exit', () => resolve());
    child.kill();
  });

// Solo se borra la base cuando el test levantó la app y el nombre de la base contiene "test".
const databaseName = () => {
  try {
    return new URL(MONGO_URI).pathname.replace(/^\//, '');
  } catch {
    return '';
  }
};
const dropTestDatabase = async () => {
  if (EXTERNAL_URL || !/test/i.test(databaseName())) return;
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
};

// --- Helpers de datos (usan la propia API) ------------------------------------------------

const uniqueEmail = () => `adopter.${Date.now()}.${randomBytes(3).toString('hex')}@test.com`;
// 24 caracteres hexadecimales: ObjectId válido que no existe en la base
const randomObjectId = () => randomBytes(12).toString('hex');

const createUser = async () => {
  const res = await requester
    .post('/api/sessions/register')
    .send({ first_name: 'Test', last_name: 'Adopter', email: uniqueEmail(), password: 'coder123' });
  expect(res.status, JSON.stringify(res.body)).to.equal(200);
  return res.body.payload;
};

const createPet = async () => {
  const res = await requester
    .post('/api/pets')
    .send({ name: 'Firulais', specie: 'dog', birthDate: '2022-05-10' });
  expect(res.status, JSON.stringify(res.body)).to.equal(200);
  return res.body.payload._id;
};

const adopt = (uid, pid) => requester.post(`/api/adoptions/${uid}/${pid}`);
const findPet = async (pid) => (await requester.get('/api/pets')).body.payload.find((pet) => pet._id === pid);
const listAdoptions = async () => (await requester.get('/api/adoptions')).body.payload;

// --- Tests --------------------------------------------------------------------------------

describe('Adoption router - /api/adoptions', function () {
  before(async function () {
    this.timeout(60000);
    if (!EXTERNAL_URL) {
      await dropTestDatabase();
      serverProcess = await startServer();
    }
  });

  after(async function () {
    this.timeout(30000);
    await stopServer();
    await dropTestDatabase();
  });

  describe('POST /api/adoptions/:uid/:pid', () => {
    it('adopta una mascota libre: 200 y mensaje "Pet adopted"', async () => {
      const uid = await createUser();
      const pid = await createPet();

      const res = await adopt(uid, pid);

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('status', 'success');
      expect(res.body).to.have.property('message', 'Pet adopted');
    });

    it('marca la mascota como adoptada y le asigna el dueño', async () => {
      const uid = await createUser();
      const pid = await createPet();
      expect((await findPet(pid)).adopted).to.equal(false);

      await adopt(uid, pid);

      const pet = await findPet(pid);
      expect(pet.adopted).to.equal(true);
      expect(pet.owner).to.equal(uid);
    });

    it('agrega la mascota a la lista de pets del usuario', async () => {
      const uid = await createUser();
      const pid = await createPet();

      await adopt(uid, pid);

      const res = await requester.get(`/api/users/${uid}`);
      expect(res.status).to.equal(200);
      const petIds = res.body.payload.pets.map((pet) => pet._id ?? pet);
      expect(petIds).to.include(pid);
    });

    it('registra la adopción (visible en GET /api/adoptions)', async () => {
      const uid = await createUser();
      const pid = await createPet();

      await adopt(uid, pid);

      const adoption = (await listAdoptions()).find((a) => a.owner === uid && a.pet === pid);
      expect(adoption).to.exist;
    });

    it('400 si la mascota ya fue adoptada, aunque la pida otro usuario', async () => {
      const firstUid = await createUser();
      const secondUid = await createUser();
      const pid = await createPet();
      await adopt(firstUid, pid);

      const res = await adopt(secondUid, pid);

      expect(res.status).to.equal(400);
      expect(res.body).to.have.property('status', 'error');
      expect(res.body).to.have.property('error', 'Pet is already adopted');
      expect((await findPet(pid)).owner).to.equal(firstUid);
      expect((await listAdoptions()).filter((a) => a.pet === pid)).to.have.lengthOf(1);
    });

    it('404 si el usuario no existe y no modifica la mascota', async () => {
      const pid = await createPet();

      const res = await adopt(randomObjectId(), pid);

      expect(res.status).to.equal(404);
      expect(res.body).to.have.property('status', 'error');
      expect(res.body).to.have.property('error', 'user Not found');
      expect((await findPet(pid)).adopted).to.equal(false);
    });

    it('404 si la mascota no existe y no registra la adopción', async () => {
      const uid = await createUser();

      const res = await adopt(uid, randomObjectId());

      expect(res.status).to.equal(404);
      expect(res.body).to.have.property('status', 'error');
      expect(res.body).to.have.property('error', 'Pet not found');
      expect((await listAdoptions()).filter((a) => a.owner === uid)).to.have.lengthOf(0);
    });

    it('si no existen ni usuario ni mascota, informa primero el usuario', async () => {
      const res = await adopt(randomObjectId(), randomObjectId());

      expect(res.status).to.equal(404);
      expect(res.body).to.have.property('error', 'user Not found');
    });
  });

  describe('GET /api/adoptions', () => {
    let uid;
    let pid;

    before(async () => {
      uid = await createUser();
      pid = await createPet();
      const res = await adopt(uid, pid);
      expect(res.status).to.equal(200);
    });

    it('200 con status success y un arreglo en payload', async () => {
      const res = await requester.get('/api/adoptions');

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('status', 'success');
      expect(res.body.payload).to.be.an('array');
    });

    it('incluye la adopción creada con _id, owner y pet', async () => {
      const adoption = (await listAdoptions()).find((a) => a.owner === uid && a.pet === pid);

      expect(adoption).to.exist;
      expect(adoption).to.have.property('_id');
      expect(adoption.owner).to.equal(uid);
      expect(adoption.pet).to.equal(pid);
    });
  });

  describe('GET /api/adoptions/:aid', () => {
    let uid;
    let pid;
    let adoptionId;

    before(async () => {
      uid = await createUser();
      pid = await createPet();
      await adopt(uid, pid);
      adoptionId = (await listAdoptions()).find((a) => a.owner === uid && a.pet === pid)._id;
    });

    it('200 y devuelve la adopción solicitada', async () => {
      const res = await requester.get(`/api/adoptions/${adoptionId}`);

      expect(res.status).to.equal(200);
      expect(res.body).to.have.property('status', 'success');
      expect(res.body.payload._id).to.equal(adoptionId);
      expect(res.body.payload.owner).to.equal(uid);
      expect(res.body.payload.pet).to.equal(pid);
    });

    it('404 "Adoption not found" si el id no existe', async () => {
      const res = await requester.get(`/api/adoptions/${randomObjectId()}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.have.property('status', 'error');
      expect(res.body).to.have.property('error', 'Adoption not found');
    });
  });
});
