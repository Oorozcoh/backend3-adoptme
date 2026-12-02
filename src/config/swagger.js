import swaggerJSDoc from 'swagger-jsdoc';

const swaggerOptions = {
  definition: {
    openapi: '3.0.1',
    info: {
      title: 'Adopt Me API',
      version: '1.0.0',
      description: 'Documentación de la API de adopción de mascotas. Módulo documentado: Users.',
    },
  },
  // Ruta relativa al directorio desde el que se ejecuta la app (raíz del proyecto; /app en Docker).
  apis: ['./src/docs/**/*.yaml'],
};

export const swaggerSpecs = swaggerJSDoc(swaggerOptions);
