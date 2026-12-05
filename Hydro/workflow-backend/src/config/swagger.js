import swaggerJsdoc from 'swagger-jsdoc';
import { env } from './env.js';

const options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: `${env.APP_NAME} Enterprise Work Management API`,
      version: '1.0.0',
      description: 'Multi-tenant Enterprise Work Management SaaS API (v1)',
    },
    servers: [
      {
        url: `${env.API_URL}/api/v1`,
        description: 'Local API Server',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
        organizationHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Organization-Id',
        },
      },
    },
  },
  apis: ['./src/routes.js', './src/modules/**/*.routes.js'],
};

export const swaggerSpec = swaggerJsdoc(options);
