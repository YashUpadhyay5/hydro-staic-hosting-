import { Sequelize } from 'sequelize';
import { env } from './env.js';
import { logger } from './logger.js';

export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  host: env.DB_HOST,
  port: env.DB_PORT,
  dialect: 'postgres',
  logging: env.NODE_ENV === 'development' ? (msg) => logger.debug({ sql: msg }, 'sequelize') : false,
  pool: {
    max: 15,
    min: 2,
    acquire: 30000,
    idle: 10000,
  },
  define: {
    schema: 'workflow',
    underscored: true,
    timestamps: true,
  },
  dialectOptions: {
    options: '-c search_path=workflow,public',
    ...(env.DB_SSL ? { ssl: { require: true, rejectUnauthorized: false } } : {}),
  },
});

export async function testDbConnection() {
  await sequelize.authenticate();
  await sequelize.query('SELECT 1');
}

export default sequelize;
